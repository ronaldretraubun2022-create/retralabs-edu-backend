import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().url('DATABASE_URL wajib berupa PostgreSQL connection URL.'),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('RetraLabs Edu API'),
  API_PREFIX: z.string().startsWith('/').default('/api/v1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174'),
  CORS_CREDENTIALS: z.coerce.boolean().default(true),
  REFRESH_TOKEN_COOKIE_ENABLED: z.coerce.boolean().default(false),
  REFRESH_TOKEN_COOKIE_NAME: z.string().trim().min(1).default('retralabs_refresh_token'),
  REFRESH_TOKEN_COOKIE_SECURE: z.coerce.boolean().default(false),
  REFRESH_TOKEN_COOKIE_SAME_SITE: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.enum(['strict', 'lax', 'none']))
    .default('lax'),
  REFRESH_TOKEN_COOKIE_PATH: z.string().trim().startsWith('/').default('/api/v1/auth'),
  ACCESS_TOKEN_SECRET: z.string().default('dev-access-token-secret-change-before-production'),
  REFRESH_TOKEN_SECRET: z.string().default('dev-refresh-token-secret-change-before-production'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 24 * 60 * 60),
  PASSWORD_RESET_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(30 * 60),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCKOUT_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60),
  FILE_STORAGE_PROVIDER: z.enum(['local']).default('local'),
  FILE_STORAGE_PATH: z.string().min(1).default('./storage'),
  FILE_MAX_SIZE_MB: z.coerce.number().int().positive().default(10),
  FILE_ALLOWED_MIME_TYPES: z
    .string()
    .default(
      [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/msword',
        'image/jpeg',
        'image/png',
      ].join(','),
    ),
  AI_PROVIDER: z.enum(['mock', 'openai_compatible']).default('mock'),
  AI_MODEL: z.string().trim().min(1).default('mock-edu-v1'),
  AI_PROVIDER_BASE_URL: z.string().url().optional(),
  AI_PROVIDER_API_KEY: z.string().optional(),
  AI_PROVIDER_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  PAYMENT_PROVIDER: z.enum(['mock', 'manual']).default('mock'),
  PAYMENT_WEBHOOK_SECRET: z.string().default('dev-payment-webhook-secret-change-before-production'),
  LICENSE_KEY_PEPPER: z.string().default('dev-license-key-pepper-change-before-production'),
  LICENSE_TOKEN_SECRET: z.string().default('dev-license-token-secret-change-before-production'),
  LICENSE_TOKEN_ISSUER: z.string().trim().min(1).default('retralabs-edu'),
  LICENSE_TOKEN_AUDIENCE: z.string().trim().min(1).default('retralabs-edu-client'),
  LICENSE_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .default(24 * 60 * 60),
  LICENSE_VALIDATION_INTERVAL_HOURS: z.coerce.number().int().positive().default(24),
  LICENSE_OFFLINE_GRACE_DAYS: z.coerce.number().int().nonnegative().default(7),
  LICENSE_MAX_ACTIVATION_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LICENSE_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  LICENSE_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(30),
  LICENSE_DEFAULT_ACTIVATION_LIMIT: z.coerce.number().int().positive().default(3),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new Error(`Environment tidak valid:\n${details.join('\n')}`);
}

if (parsed.data.NODE_ENV === 'production') {
  const weakSecrets = [
    ['ACCESS_TOKEN_SECRET', parsed.data.ACCESS_TOKEN_SECRET],
    ['REFRESH_TOKEN_SECRET', parsed.data.REFRESH_TOKEN_SECRET],
    ['LICENSE_KEY_PEPPER', parsed.data.LICENSE_KEY_PEPPER],
    ['LICENSE_TOKEN_SECRET', parsed.data.LICENSE_TOKEN_SECRET],
  ].filter(
    ([, value]) => String(value).includes('change-before-production') || String(value).length < 32,
  );

  if (weakSecrets.length > 0) {
    throw new Error(
      `Environment tidak valid:\n${weakSecrets
        .map(([key]) => `${key}: wajib diisi secret production minimal 32 karakter.`)
        .join('\n')}`,
    );
  }
}

export const env = {
  ...parsed.data,
  CORS_ORIGINS: parsed.data.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  FILE_ALLOWED_MIME_TYPES: parsed.data.FILE_ALLOWED_MIME_TYPES.split(',')
    .map((mimeType) => mimeType.trim())
    .filter(Boolean),
};

export type Env = typeof env;
