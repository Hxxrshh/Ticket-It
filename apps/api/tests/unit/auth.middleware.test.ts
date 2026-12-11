import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createAuthenticate } from '../../src/middleware/authenticate.js';
import { authorize } from '../../src/middleware/authorize.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';

describe('authenticate and authorize RBAC middleware', () => {
  const jwtSecret = 'unit-test-secret-key-at-least-32-chars';
  const tokenService = new JwtTokenService(jwtSecret, '1h');

  function buildTestApp() {
    const app = express();
    const authenticate = createAuthenticate(tokenService);

    app.get('/protected', authenticate, (req, res) => {
      res.status(200).json({ user: req.user });
    });

    app.get('/admin-only', authenticate, authorize('admin'), (req, res) => {
      res.status(200).json({ ok: true, user: req.user });
    });

    app.get('/missing-user-rbac', authorize('admin'), (_req, res) => {
      res.status(200).json({ ok: true });
    });

    app.use(errorHandler);
    return app;
  }

  it('rejects missing, non-Bearer, malformed, wrong-secret, and expired tokens with 401', async () => {
    const app = buildTestApp();

    const missing = await request(app).get('/protected');
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('UNAUTHORIZED');

    const nonBearer = await request(app).get('/protected').set('Authorization', 'Basic abc');
    expect(nonBearer.status).toBe(401);

    const emptyBearer = await request(app).get('/protected').set('Authorization', 'Bearer   ');
    expect(emptyBearer.status).toBe(401);

    const malformed = await request(app)
      .get('/protected')
      .set('Authorization', 'Bearer not.a.jwt');
    expect(malformed.status).toBe(401);
    expect(malformed.body.error.code).toBe('INVALID_TOKEN');

    const otherSigner = new JwtTokenService('different-secret-key-at-least-32-chars', '1h');
    const wrongSecretToken = otherSigner.sign({
      sub: 'user-1',
      email: 'u@example.com',
      role: 'customer',
    });
    const wrongSecret = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${wrongSecretToken}`);
    expect(wrongSecret.status).toBe(401);

    const expiredService = new JwtTokenService(jwtSecret, -10);
    const expiredToken = expiredService.sign({
      sub: 'user-1',
      email: 'u@example.com',
      role: 'customer',
    });
    const expiredRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${expiredToken}`);
    expect(expiredRes.status).toBe(401);
  });

  it('attaches req.user for valid token and enforces authorize("admin")', async () => {
    const app = buildTestApp();

    const customerToken = tokenService.sign({
      sub: 'cust-1',
      email: 'cust@example.com',
      role: 'customer',
    });
    const adminToken = tokenService.sign({
      sub: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });

    const protectedRes = await request(app)
      .get('/protected')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(protectedRes.status).toBe(200);
    expect(protectedRes.body.user).toEqual({
      id: 'cust-1',
      email: 'cust@example.com',
      role: 'customer',
    });

    const forbiddenRes = await request(app)
      .get('/admin-only')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');

    const adminRes = await request(app)
      .get('/admin-only')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRes.status).toBe(200);
    expect(adminRes.body.ok).toBe(true);

    const noUserRes = await request(app).get('/missing-user-rbac');
    expect(noUserRes.status).toBe(401);
  });
});
