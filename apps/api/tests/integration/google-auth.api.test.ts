import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { UnauthorizedError } from '../../src/domain/errors.js';
import type { IGoogleTokenVerifier } from '../../src/domain/ports.js';
import { GoogleOAuthTokenVerifier } from '../../src/services/google-auth.adapter.js';
import { ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

function createFakeGoogleVerifier(
  tokens: Record<
    string,
    { sub: string; email: string; emailVerified: boolean; name: string | null }
  >,
): IGoogleTokenVerifier {
  return {
    isConfigured: () => true,
    getClientId: () => 'fake-client-id.apps.googleusercontent.com',
    verifyIdToken: async (idToken: string) => {
      const entry = tokens[idToken];
      if (!entry) {
        throw new UnauthorizedError('Google ID token verification failed', 'INVALID_GOOGLE_TOKEN');
      }
      if (!entry.emailVerified) {
        throw new UnauthorizedError(
          'Google account email address is not verified',
          'GOOGLE_EMAIL_UNVERIFIED',
        );
      }
      return entry;
    },
  };
}

describe('Google OAuth Authentication API (real PostgreSQL)', () => {
  const pool = getTestPool();

  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  it('exposes /api/auth/config and returns 503 when Google Sign-In is unconfigured', async () => {
    const app = createApp({
      pool,
      googleTokenVerifier: new GoogleOAuthTokenVerifier(undefined),
    });

    const cfgRes = await request(app).get('/api/auth/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body).toEqual({
      googleEnabled: false,
      googleClientId: null,
    });

    const loginRes = await request(app).post('/api/auth/google').send({
      idToken: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.fake.payloadtoken12345',
    });
    expect(loginRes.status).toBe(503);
    expect(loginRes.body.error.code).toBe('GOOGLE_AUTH_NOT_CONFIGURED');
  });

  it('creates customer on verified Google ID token, enforces customer role, and rejects invalid/unverified tokens', async () => {
    const verifier = createFakeGoogleVerifier({
      'valid-google-token-header.payload.signature': {
        sub: 'google-sub-1001',
        email: 'GoogleUser@Example.COM',
        emailVerified: true,
        name: 'Google Buyer',
      },
      'unverified-google-token-header.payload.sig': {
        sub: 'google-sub-unverified',
        email: 'unverified@example.com',
        emailVerified: false,
        name: 'Unverified',
      },
    });
    const app = createApp({ pool, googleTokenVerifier: verifier });

    const cfgRes = await request(app).get('/api/auth/config');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.googleEnabled).toBe(true);

    // Unverified email rejected
    const unverifiedRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'unverified-google-token-header.payload.sig' });
    expect(unverifiedRes.status).toBe(401);
    expect(unverifiedRes.body.error.code).toBe('GOOGLE_EMAIL_UNVERIFIED');

    // Invalid token rejected
    const invalidRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'tampered-or-expired-token-payload-123456' });
    expect(invalidRes.status).toBe(401);

    // Valid token creates Google customer user and issues JWT
    const okRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'valid-google-token-header.payload.signature' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.user).toMatchObject({
      email: 'googleuser@example.com',
      name: 'Google Buyer',
      role: 'customer',
    });
    expect(typeof okRes.body.token).toBe('string');

    // Issued JWT works against protected endpoints
    const bookingsRes = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${okRes.body.token}`);
    expect(bookingsRes.status).toBe(200);

    // Google-only account cannot be logged into via empty/guessed local password
    const pwRes = await request(app).post('/api/auth/login').send({
      email: 'googleuser@example.com',
      password: 'AnyPassword123!',
    });
    expect(pwRes.status).toBe(401);
    expect(pwRes.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('links existing local email safely and prevents mismatched google_sub takeover', async () => {
    const verifier = createFakeGoogleVerifier({
      'valid-link-token-header.payload.signature': {
        sub: 'google-sub-link-1',
        email: 'existing@example.com',
        emailVerified: true,
        name: 'Existing User',
      },
      'hijack-sub-token-header.payload.signature': {
        sub: 'google-sub-attacker-2',
        email: 'existing@example.com',
        emailVerified: true,
        name: 'Attacker',
      },
    });
    const app = createApp({ pool, googleTokenVerifier: verifier });

    await request(app).post('/api/auth/register').send({
      email: 'existing@example.com',
      password: 'StrongPassword123!',
      name: 'Local Name',
    });

    const linkedRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'valid-link-token-header.payload.signature' });
    expect(linkedRes.status).toBe(200);
    expect(linkedRes.body.user.email).toBe('existing@example.com');

    // Verify DB reflects hybrid provider and preserved name
    const row = await pool.query<{ auth_provider: string; google_sub: string }>(
      'SELECT auth_provider, google_sub FROM users WHERE email = $1',
      ['existing@example.com'],
    );
    expect(row.rows[0].auth_provider).toBe('hybrid');
    expect(row.rows[0].google_sub).toBe('google-sub-link-1');

    // Different google_sub for same email must be rejected with 409
    const mismatchRes = await request(app)
      .post('/api/auth/google')
      .send({ idToken: 'hijack-sub-token-header.payload.signature' });
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.body.error.code).toBe('GOOGLE_ACCOUNT_MISMATCH');
  });
});
