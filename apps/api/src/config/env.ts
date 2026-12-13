import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let envFilesLoaded = false;

export function loadEnvFiles(): void {
  if (envFilesLoaded) {
    return;
  }
  const apiEnvPath = path.resolve(__dirname, '../../.env');
  const rootEnvPath = path.resolve(__dirname, '../../../../.env');
  dotenv.config({ path: apiEnvPath, override: false });
  dotenv.config({ path: rootEnvPath, override: false });
  envFilesLoaded = true;
}

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'Database URL is required')
  .refine(
    (val) => val.startsWith('postgres://') || val.startsWith('postgresql://'),
    'Database URL must start with postgres:// or postgresql://',
  );

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: postgresUrlSchema,
  TEST_DATABASE_URL: postgresUrlSchema.optional(),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().trim().min(1).default('1d'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  SEED_ADMIN_EMAIL: z
    .string()
    .trim()
    .email()
    .transform((v) => v.toLowerCase())
    .default('admin@example.com'),
  SEED_ADMIN_PASSWORD: z.string().min(8).default('AdminPass123!'),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10000).default(300),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  RAZORPAY_KEY_ID: z.string().trim().min(1).optional(),
  RAZORPAY_KEY_SECRET: z.string().trim().min(1).optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().trim().min(1).optional(),
  QR_SECRET: z.string().min(16).optional(),
  SMTP_HOST: z.string().trim().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true' || v === '1')),
  SMTP_USER: z.string().trim().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  SMTP_FROM: z.string().trim().min(1).optional(),
  EMAIL_FROM_NAME: z.string().trim().min(1).default('Ticket-It'),
  EMAIL_FROM_ADDRESS: z.string().trim().email().default('noreply@ticket-it.local'),
  APP_BASE_URL: z.string().trim().url().optional(),
  GOOGLE_CLIENT_ID: z.string().trim().min(1).optional(),
});

export interface EnvConfig {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  TEST_DATABASE_URL?: string;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  CORS_ORIGINS: string[];
  SEED_ADMIN_EMAIL: string;
  SEED_ADMIN_PASSWORD: string;
  AUTH_RATE_LIMIT_MAX: number;
  AUTH_RATE_LIMIT_WINDOW_MS: number;
  RAZORPAY_KEY_ID?: string;
  RAZORPAY_KEY_SECRET?: string;
  RAZORPAY_WEBHOOK_SECRET?: string;
  QR_SECRET?: string;
  SMTP_HOST?: string;
  SMTP_PORT: number;
  SMTP_SECURE: boolean;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM: string;
  EMAIL_FROM_NAME: string;
  EMAIL_FROM_ADDRESS: string;
  APP_BASE_URL: string;
  GOOGLE_CLIENT_ID?: string;
}

export function parseCorsOrigins(raw: string): string[] {
  const origins = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (origins.length === 0) {
    throw new Error('CORS_ORIGIN must contain at least one origin');
  }
  return origins;
}

export function parseEnv(raw: NodeJS.ProcessEnv): EnvConfig {
  const sanitizedRaw: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim() === '') {
      continue;
    }
    sanitizedRaw[key] = value;
  }
  const parsed = rawEnvSchema.parse(sanitizedRaw);
  const vercelHost =
    sanitizedRaw.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
    sanitizedRaw.VERCEL_BRANCH_URL?.trim() ||
    sanitizedRaw.VERCEL_URL?.trim();
  const vercelOrigin = vercelHost
    ? vercelHost.startsWith('http')
      ? vercelHost
      : `https://${vercelHost}`
    : undefined;

  const corsOrigins = parseCorsOrigins(parsed.CORS_ORIGIN);
  if (vercelOrigin && !corsOrigins.includes(vercelOrigin)) {
    corsOrigins.push(vercelOrigin);
  }
  const appBaseUrl = (parsed.APP_BASE_URL ?? vercelOrigin ?? 'http://localhost:5174').replace(
    /\/+$/,
    '',
  );

  return {
    NODE_ENV: parsed.NODE_ENV,
    PORT: parsed.PORT,
    DATABASE_URL: parsed.DATABASE_URL,
    TEST_DATABASE_URL: parsed.TEST_DATABASE_URL,
    JWT_SECRET: parsed.JWT_SECRET,
    JWT_EXPIRES_IN: parsed.JWT_EXPIRES_IN,
    CORS_ORIGINS: corsOrigins,
    SEED_ADMIN_EMAIL: parsed.SEED_ADMIN_EMAIL,
    SEED_ADMIN_PASSWORD: parsed.SEED_ADMIN_PASSWORD,
    AUTH_RATE_LIMIT_MAX: parsed.AUTH_RATE_LIMIT_MAX,
    AUTH_RATE_LIMIT_WINDOW_MS: parsed.AUTH_RATE_LIMIT_WINDOW_MS,
    RAZORPAY_KEY_ID: parsed.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: parsed.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: parsed.RAZORPAY_WEBHOOK_SECRET,
    QR_SECRET: parsed.QR_SECRET,
    SMTP_HOST: parsed.SMTP_HOST,
    SMTP_PORT: parsed.SMTP_PORT,
    SMTP_SECURE: parsed.SMTP_SECURE ?? parsed.SMTP_PORT === 465,
    SMTP_USER: parsed.SMTP_USER,
    SMTP_PASS: parsed.SMTP_PASS,
    SMTP_FROM:
      parsed.SMTP_FROM ?? `${parsed.EMAIL_FROM_NAME} <${parsed.EMAIL_FROM_ADDRESS}>`,
    EMAIL_FROM_NAME: parsed.EMAIL_FROM_NAME,
    EMAIL_FROM_ADDRESS: parsed.EMAIL_FROM_ADDRESS,
    APP_BASE_URL: appBaseUrl,
    GOOGLE_CLIENT_ID: parsed.GOOGLE_CLIENT_ID,
  };
}

let cachedEnv: EnvConfig | null = null;

export function getEnv(): EnvConfig {
  if (!cachedEnv) {
    loadEnvFiles();
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}
