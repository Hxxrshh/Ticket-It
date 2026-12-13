import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/event_booking',
  JWT_SECRET: 'super-secret-jwt-key-at-least-16',
};

describe('parseEnv', () => {
  it('applies defaults for optional configuration values', () => {
    const config = parseEnv(baseEnv);

    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.JWT_EXPIRES_IN).toBe('1d');
    expect(config.CORS_ORIGINS).toEqual(['http://localhost:5173']);
    expect(config.SEED_ADMIN_EMAIL).toBe('admin@example.com');
    expect(config.SEED_ADMIN_PASSWORD).toBe('AdminPass123!');
  });

  it('splits, trims, and filters empty entries in comma-separated CORS_ORIGIN', () => {
    const config = parseEnv({
      ...baseEnv,
      CORS_ORIGIN: ' http://localhost:5173 , , http://localhost:5174, http://127.0.0.1:4173 ',
    });

    expect(config.CORS_ORIGINS).toEqual([
      'http://localhost:5173',
      'http://localhost:5174',
      'http://127.0.0.1:4173',
    ]);
  });

  it('rejects missing or non-postgresql DATABASE_URL', () => {
    expect(() => parseEnv({ JWT_SECRET: baseEnv.JWT_SECRET })).toThrow();
    expect(() =>
      parseEnv({
        DATABASE_URL: 'mysql://localhost:3306/db',
        JWT_SECRET: baseEnv.JWT_SECRET,
      }),
    ).toThrow();
  });

  it('rejects JWT_SECRET shorter than 16 characters', () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: baseEnv.DATABASE_URL,
        JWT_SECRET: 'too-short',
      }),
    ).toThrow();
  });

  it('rejects invalid PORT values', () => {
    expect(() => parseEnv({ ...baseEnv, PORT: '0' })).toThrow();
    expect(() => parseEnv({ ...baseEnv, PORT: '70000' })).toThrow();
    expect(() => parseEnv({ ...baseEnv, PORT: 'abc' })).toThrow();
  });

  it('normalizes blank optional environment variables to undefined', () => {
    const config = parseEnv({
      ...baseEnv,
      GOOGLE_CLIENT_ID: '   ',
      SMTP_HOST: '',
      RAZORPAY_KEY_ID: '',
      QR_SECRET: '',
    });

    expect(config.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(config.SMTP_HOST).toBeUndefined();
    expect(config.RAZORPAY_KEY_ID).toBeUndefined();
    expect(config.QR_SECRET).toBeUndefined();
  });

  it('infers Vercel production/preview origin for APP_BASE_URL and CORS_ORIGINS when running on Vercel', () => {
    const config = parseEnv({
      ...baseEnv,
      VERCEL_PROJECT_PRODUCTION_URL: 'ticket-it.vercel.app',
    });

    expect(config.APP_BASE_URL).toBe('https://ticket-it.vercel.app');
    expect(config.CORS_ORIGINS).toContain('https://ticket-it.vercel.app');
  });
});
