import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { HowlowAppContext } from '../../backend/src/app';
import { createCleanTestApp } from '../helpers/testHarness';

const REPO_ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'build' || entry.name === '.gradle') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe('Static & Live Security, Schema & Play Store Compliance Audit', () => {
  let ctx: HowlowAppContext;
  let baseUrl: string;

  before(async () => {
    ctx = await createCleanTestApp();
    await new Promise<void>((resolve) => {
      ctx.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = ctx.server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => ctx.server.close(() => resolve()));
    await ctx.shutdown();
  });

  it('audits backend/migrations for zero FLOAT/DOUBLE/SERIAL, UUID PKs, and ON DELETE RESTRICT', () => {
    const migrationsDir = path.join(REPO_ROOT, 'backend/migrations');
    const upFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.up.sql'))
      .map((f) => fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
    const allSql = upFiles.join('\n');

    assert.ok(!/\b(FLOAT|REAL|DOUBLE PRECISION|SERIAL|BIGSERIAL)\b/i.test(allSql));
    assert.match(allSql, /CHECK\s*\(\s*credit_balance\s*>=\s*0\s*\)/i);
    assert.match(allSql, /UNIQUE\s*\(\s*auction_id\s*,\s*user_id\s*,\s*bid_amount\s*\)/i);
    assert.match(allSql, /ON DELETE RESTRICT/i);
    assert.ok(!/ON DELETE CASCADE/i.test(allSql));
    assert.match(allSql, /gen_random_uuid\(\)/i);
  });

  it('audits android/ for zero Google Play Billing, bundled fonts, studio photos, and BigDecimal money', () => {
    const androidDir = path.join(REPO_ROOT, 'android');
    const files = walkFiles(androidDir);
    const codeContent = files
      .filter((f) => /\.(kt|kts|toml|xml)$/i.test(f))
      .map((f) => fs.readFileSync(f, 'utf8'))
      .join('\n');

    const strippedComments = codeContent.replace(/\/\/.*$/gm, '');
    assert.ok(!strippedComments.includes('com.android.billingclient'));
    assert.ok(codeContent.includes('BigDecimal'));
    assert.ok(codeContent.includes('fontFeatureSettings = "tnum"'));

    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/font/inter.ttf')), true);
    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/font/plus_jakarta_sans.ttf')), true);
    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/font/noto_sans_ethiopic.ttf')), true);
    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/drawable-nodpi/galaxy_s24.jpg')), true);
    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/drawable-nodpi/macbook_air.jpg')), true);
    assert.equal(fs.existsSync(path.join(androidDir, 'app/src/main/res/drawable-nodpi/bajaj_re.jpg')), true);
  });

  it('enforces 18+ age gate, OTP validity, PIN hiding, brute-force lockout, and zero insider bidding', async () => {
    await ctx.authService.requestOtp('0951000001', 'register');
    const otp = ctx.smsTransport.getLastOtp('0951000001', 'register')!;

    const underageRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '0951000001',
        fullName: 'Young User',
        pin: '1234',
        otpCode: otp,
        ageConfirmed18Plus: false,
      }),
    });
    assert.equal(underageRes.status, 400);
    assert.equal(((await underageRes.json()) as { code: string }).code, 'AGE_GATE_REQUIRED');

    const badOtpRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '0951000001',
        fullName: 'Valid User',
        pin: '1234',
        otpCode: '000000',
        ageConfirmed18Plus: true,
      }),
    });
    assert.equal(badOtpRes.status, 401);
    assert.equal(((await badOtpRes.json()) as { code: string }).code, 'INVALID_OTP');

    const validRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: '0951000001',
        fullName: 'Valid User',
        pin: '1234',
        otpCode: otp,
        ageConfirmed18Plus: true,
      }),
    });
    assert.equal(validRes.status, 201);
    const validText = await validRes.text();
    assert.ok(!validText.includes('pinHash'));
    assert.ok(!validText.includes('pin_hash'));

    for (let i = 0; i < 5; i++) {
      const failLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '0951000001', pin: '9999' }),
      });
      assert.equal(failLogin.status, 401);
    }

    const lockedRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '0951000001', pin: '1234' }),
    });
    assert.equal(lockedRes.status, 423);
    assert.equal(((await lockedRes.json()) as { code: string }).code, 'ACCOUNT_LOCKED');

    const adminHash = await bcrypt.hash('4321', 10);
    const adminInsert = await ctx.pool.query<{ id: string }>(
      `INSERT INTO users (phone_number, full_name, role, pin_hash, credit_balance, age_verified_18_plus)
       VALUES ('0951999999', 'Admin Staff', 'admin', $1, 500.00, TRUE)
       RETURNING id`,
      [adminHash]
    );
    const adminToken = jwt.sign(
      { sub: adminInsert.rows[0].id, role: 'admin' },
      'howlow-test-only-secret-at-least-32-bytes-long-123456',
      { expiresIn: '1h' }
    );
    const auction = await ctx.auctionService.createAuction({
      title: 'Insider Check Prize',
      description: 'Admin block test',
      category: 'Phones',
      prizeImageUrl: '/images/galaxy-s24.jpg',
      prizeValue: '85000.00',
      bidFee: '5.00',
      minBid: '0.01',
      maxBid: '50.00',
      durationMinutes: 15,
    });

    const insiderBid = await fetch(`${baseUrl}/api/v1/bids`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ auctionId: auction.id, amount: '1.11' }),
    });
    assert.equal(insiderBid.status, 403);
    assert.equal(((await insiderBid.json()) as { code: string }).code, 'INSIDER_BID_FORBIDDEN');
  });
});
