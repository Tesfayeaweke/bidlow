import path from 'path';
import { loadEnv, AppEnv } from '../../backend/src/config/env';
import { runMigrationsDown, runMigrationsUp } from '../../backend/src/db/migrate';
import { createHowlowApp, HowlowAppContext } from '../../backend/src/app';

export function buildTestEnv(): AppEnv {
  return loadEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    BASE_URL: 'http://127.0.0.1:3000',
    DATABASE_URL:
      process.env.TEST_DATABASE_URL ||
      'postgres://howlow:howlow_dev_test@127.0.0.1:5432/howlow_test',
    REDIS_URL: process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6379/15',
    JWT_SECRET: 'howlow-test-only-secret-at-least-32-bytes-long-123456',
    BCRYPT_COST: '10',
    PLAY_INTEGRITY_MODE: 'sandbox',
    GEO_FENCE_MODE: 'sandbox',
    PAYMENT_MODE: 'sandbox',
    SMS_PROVIDER_MODE: 'sandbox',
    ALLOW_SANDBOX_DEMO_CONTROLS: 'false',
    CHAPA_WEBHOOK_SECRET: 'test-chapa-webhook-hmac-secret',
    TELEBIRR_WEBHOOK_SECRET: 'test-telebirr-webhook-hmac-secret',
    ARIFPAY_WEBHOOK_SECRET: 'test-arifpay-webhook-hmac-secret',
    SANTIMPAY_WEBHOOK_SECRET: 'test-santimpay-webhook-hmac-secret',
  });
}

export async function createCleanTestApp(): Promise<HowlowAppContext> {
  const env = buildTestEnv();
  const ctx = await createHowlowApp(env);
  await ctx.redis.flushdb();

  const migrationsDir = path.resolve(__dirname, '../../backend/migrations');
  await runMigrationsDown(ctx.pool, migrationsDir).catch(() => undefined);
  await runMigrationsUp(ctx.pool, migrationsDir);
  return ctx;
}

export async function registerVerifiedPlayer(
  ctx: HowlowAppContext,
  phone: string,
  fullName: string,
  pin: string = '1234'
) {
  await ctx.authService.requestOtp(phone, 'register');
  const otp = ctx.smsTransport.getLastOtp(phone, 'register');
  if (!otp) throw new Error(`Missing sandbox OTP for ${phone}`);
  return ctx.authService.register({
    phone,
    fullName,
    pin,
    otpCode: otp,
    ageConfirmed18Plus: true,
    countryCode: 'ET',
  });
}
