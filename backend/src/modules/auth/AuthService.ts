import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Pool } from 'pg';
import Redis from 'ioredis';
import { AppEnv } from '../../config/env';
import { parseSignedDbDecimalToCents, centsToCanonical } from '../../utils/money';
import { maskPhone } from '../../utils/privacy';

export interface SmsTransport {
  sendOtp(phone: string, code: string, purpose: 'register' | 'reset'): Promise<void>;
}

export class SandboxSmsTransport implements SmsTransport {
  private readonly lastOtpByPhone = new Map<string, string>();

  async sendOtp(phone: string, code: string, purpose: 'register' | 'reset'): Promise<void> {
    this.lastOtpByPhone.set(`${purpose}:${phone}`, code);
  }

  getLastOtp(phone: string, purpose: 'register' | 'reset' = 'register'): string | undefined {
    return this.lastOtpByPhone.get(`${purpose}:${phone}`);
  }
}

export function normalizeEthiopianPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '').trim();
  if (/^\+251(9|7)\d{8}$/.test(cleaned)) {
    return `0${cleaned.slice(4)}`;
  }
  if (/^251(9|7)\d{8}$/.test(cleaned)) {
    return `0${cleaned.slice(3)}`;
  }
  if (/^0(9|7)\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  throw new AuthError('Invalid Ethiopian mobile number (expected 09xxxxxxxx or 07xxxxxxxx)', 400);
}

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string = 'AUTH_ERROR'
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

interface UserRow {
  id: string;
  phone_number: string;
  full_name: string;
  role: 'user' | 'operator' | 'admin';
  kyc_level: number;
  pin_hash: string;
  credit_balance: string;
  age_verified_18_plus: boolean;
  country_code: string;
  is_active: boolean;
  failed_pin_attempts: number;
  locked_until: Date | null;
}

export class AuthService {
  constructor(
    private readonly pool: Pool,
    private readonly redis: Redis,
    private readonly env: AppEnv,
    private readonly smsTransport: SmsTransport
  ) {}

  private hashOtp(phone: string, purpose: string, code: string): string {
    return crypto
      .createHmac('sha256', this.env.JWT_SECRET)
      .update(`${purpose}:${phone}:${code}`)
      .digest('hex');
  }

  private signToken(userId: string, role: 'user' | 'operator' | 'admin'): string {
    return jwt.sign({ sub: userId, role }, this.env.JWT_SECRET, {
      expiresIn: this.env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    });
  }

  private sanitizeUser(row: UserRow) {
    const balanceCents = parseSignedDbDecimalToCents(row.credit_balance);
    return {
      id: row.id,
      phone: row.phone_number,
      maskedPhone: maskPhone(row.phone_number),
      name: row.full_name,
      role: row.role,
      kycLevel: row.kyc_level,
      balance: centsToCanonical(balanceCents),
      ageVerified18Plus: row.age_verified_18_plus,
      countryCode: row.country_code,
    };
  }

  async requestOtp(rawPhone: string, purpose: 'register' | 'reset' = 'register'): Promise<{ sent: true }> {
    const phone = normalizeEthiopianPhone(rawPhone);
    const code = String(crypto.randomInt(100000, 1000000));
    const digest = this.hashOtp(phone, purpose, code);
    await this.redis.set(`otp:${purpose}:${phone}`, digest, 'EX', 300);
    await this.smsTransport.sendOtp(phone, code, purpose);
    return { sent: true };
  }

  async register(input: {
    phone: string;
    fullName: string;
    pin: string;
    otpCode: string;
    ageConfirmed18Plus: boolean;
    countryCode?: string;
  }) {
    if (input.ageConfirmed18Plus !== true) {
      throw new AuthError('You must confirm you are 18+ years old to register', 400, 'AGE_GATE_REQUIRED');
    }

    const phone = normalizeEthiopianPhone(input.phone);
    const fullName = input.fullName.trim();
    if (fullName.length < 2 || fullName.length > 120) {
      throw new AuthError('Full name must be between 2 and 120 characters', 400);
    }
    if (!/^\d{4,6}$/.test(input.pin)) {
      throw new AuthError('PIN must be 4 to 6 numeric digits', 400);
    }

    const otpKey = `otp:register:${phone}`;
    const storedHash = await this.redis.get(otpKey);
    const candidateHash = this.hashOtp(phone, 'register', input.otpCode.trim());
    if (
      !storedHash ||
      storedHash.length !== candidateHash.length ||
      !crypto.timingSafeEqual(Buffer.from(storedHash, 'hex'), Buffer.from(candidateHash, 'hex'))
    ) {
      throw new AuthError('Invalid or expired OTP code', 401, 'INVALID_OTP');
    }

    const existing = await this.pool.query('SELECT id FROM users WHERE phone_number = $1', [phone]);
    if (existing.rowCount && existing.rowCount > 0) {
      throw new AuthError('Phone number is already registered', 409, 'PHONE_EXISTS');
    }

    const pinHash = await bcrypt.hash(input.pin, this.env.BCRYPT_COST);
    const country = (input.countryCode || 'ET').trim().toUpperCase().slice(0, 2);

    const inserted = await this.pool.query<UserRow>(
      `INSERT INTO users (
        phone_number, full_name, role, pin_hash, credit_balance, age_verified_18_plus, country_code
      ) VALUES ($1, $2, 'user', $3, 0.00, TRUE, $4)
      RETURNING id, phone_number, full_name, role, kyc_level, pin_hash, credit_balance::text,
                age_verified_18_plus, country_code, is_active, failed_pin_attempts, locked_until`,
      [phone, fullName, pinHash, country]
    );

    await this.redis.del(otpKey);
    const user = inserted.rows[0];
    return {
      token: this.signToken(user.id, user.role),
      user: this.sanitizeUser(user),
    };
  }

  async login(rawPhone: string, pin: string) {
    const phone = normalizeEthiopianPhone(rawPhone);
    const res = await this.pool.query<UserRow>(
      `SELECT id, phone_number, full_name, role, kyc_level, pin_hash, credit_balance::text,
              age_verified_18_plus, country_code, is_active, failed_pin_attempts, locked_until
       FROM users WHERE phone_number = $1`,
      [phone]
    );

    const user = res.rows[0];
    if (!user) {
      throw new AuthError('Invalid phone number or PIN', 401, 'INVALID_CREDENTIALS');
    }
    if (!user.is_active) {
      throw new AuthError('Account is suspended', 403, 'ACCOUNT_INACTIVE');
    }
    if (user.locked_until && user.locked_until.getTime() > Date.now()) {
      throw new AuthError('Too many failed PIN attempts. Account temporarily locked.', 423, 'ACCOUNT_LOCKED');
    }

    const match = await bcrypt.compare(pin, user.pin_hash);
    if (!match) {
      const nextAttempts = user.failed_pin_attempts + 1;
      const lockClause = nextAttempts >= 5 ? "NOW() + INTERVAL '15 minutes'" : 'NULL';
      await this.pool.query(
        `UPDATE users SET failed_pin_attempts = $2, locked_until = ${lockClause} WHERE id = $1`,
        [user.id, nextAttempts]
      );
      throw new AuthError('Invalid phone number or PIN', 401, 'INVALID_CREDENTIALS');
    }

    if (user.failed_pin_attempts > 0 || user.locked_until) {
      await this.pool.query(
        'UPDATE users SET failed_pin_attempts = 0, locked_until = NULL WHERE id = $1',
        [user.id]
      );
    }

    return {
      token: this.signToken(user.id, user.role),
      user: this.sanitizeUser(user),
    };
  }

  async getProfile(userId: string) {
    const res = await this.pool.query<UserRow>(
      `SELECT id, phone_number, full_name, role, kyc_level, pin_hash, credit_balance::text,
              age_verified_18_plus, country_code, is_active, failed_pin_attempts, locked_until
       FROM users WHERE id = $1`,
      [userId]
    );
    const user = res.rows[0];
    if (!user) {
      throw new AuthError('User not found', 404);
    }
    return this.sanitizeUser(user);
  }
}
