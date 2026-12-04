import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  BASE_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters for >=256-bit security'),
  JWT_EXPIRES_IN: z.string().default('24h'),
  BCRYPT_COST: z.coerce.number().int().min(10).max(14).default(12),
  PLAY_INTEGRITY_MODE: z.enum(['sandbox', 'enforce']).default('sandbox'),
  PLAY_INTEGRITY_PACKAGE_NAME: z.string().default('et.howlow.app'),
  GEO_FENCE_MODE: z.enum(['sandbox', 'enforce']).default('sandbox'),
  ALLOWED_COUNTRIES: z.string().default('ET'),
  ALLOW_SANDBOX_DEMO_CONTROLS: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMS_PROVIDER_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  PAYMENT_MODE: z.enum(['sandbox', 'live']).default('sandbox'),
  CHAPA_SECRET_KEY: z.string().default('sandbox-chapa-secret'),
  CHAPA_WEBHOOK_SECRET: z.string().default('sandbox-chapa-webhook-secret'),
  TELEBIRR_APP_ID: z.string().default('sandbox-telebirr-app-id'),
  TELEBIRR_WEBHOOK_SECRET: z.string().default('sandbox-telebirr-webhook-secret'),
  ARIFPAY_API_KEY: z.string().default('sandbox-arifpay-api-key'),
  ARIFPAY_WEBHOOK_SECRET: z.string().default('sandbox-arifpay-webhook-secret'),
  SANTIMPAY_MERCHANT_ID: z.string().default('sandbox-santimpay-merchant'),
  SANTIMPAY_WEBHOOK_SECRET: z.string().default('sandbox-santimpay-webhook-secret'),
});

export type AppEnv = z.infer<typeof EnvSchema>;

export function loadEnv(overrides?: Record<string, string | undefined>): AppEnv {
  const merged = { ...process.env, ...overrides };
  const parsed = EnvSchema.safeParse(merged);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const cfg = parsed.data;
  if (cfg.NODE_ENV === 'production') {
    if (cfg.JWT_SECRET.includes('replace-with') || cfg.JWT_SECRET.includes('demo-secret')) {
      throw new Error('Insecure JWT_SECRET forbidden in production');
    }
    if (cfg.ALLOW_SANDBOX_DEMO_CONTROLS) {
      throw new Error('ALLOW_SANDBOX_DEMO_CONTROLS must be false in production');
    }
    if (cfg.PLAY_INTEGRITY_MODE !== 'enforce' || cfg.GEO_FENCE_MODE !== 'enforce') {
      throw new Error('PLAY_INTEGRITY_MODE and GEO_FENCE_MODE must be enforce in production');
    }
    if (cfg.PAYMENT_MODE !== 'live') {
      throw new Error('PAYMENT_MODE must be live in production');
    }
  }
  return cfg;
}
