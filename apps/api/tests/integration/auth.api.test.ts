import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { createAuthenticate } from '../../src/middleware/authenticate.js';
import { authorize } from '../../src/middleware/authorize.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import { closeTestPool, ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

describe('Auth API integration (real PostgreSQL)', () => {
  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  it('POST /api/auth/register creates a customer with omitted name as null, normalizes email, hashes password, and forces customer role', async () => {
    const pool = getTestPool();
    const app = createApp({ pool });

    const omitNameRes = await request(app).post('/api/auth/register').send({
      email: 'nometa@example.com',
      password: 'Password123!',
    });
    expect(omitNameRes.status).toBe(201);
    expect(omitNameRes.body.user.name).toBeNull();

    const res = await request(app).post('/api/auth/register').send({
      email: '  Alice.Smith@Example.COM ',
      password: 'Password123!',
      name: '  Alice Smith ',
      role: 'admin',
    });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'alice.smith@example.com',
      name: 'Alice Smith',
      role: 'customer',
    });
    expect(typeof res.body.user.id).toBe('string');
    expect(typeof res.body.user.createdAt).toBe('string');
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.body.user.password).toBeUndefined();

    const dbRow = await pool.query<{ email: string; role: string; password_hash: string }>(
      'SELECT email, role, password_hash FROM users WHERE id = $1',
      [res.body.user.id],
    );
    expect(dbRow.rows).toHaveLength(1);
    expect(dbRow.rows[0].email).toBe('alice.smith@example.com');
    expect(dbRow.rows[0].role).toBe('customer');
    expect(dbRow.rows[0].password_hash).not.toBe('Password123!');
    expect(await bcrypt.compare('Password123!', dbRow.rows[0].password_hash)).toBe(true);
  });

  it('POST /api/auth/register rejects duplicate email (409) and invalid input (400)', async () => {
    const app = createApp({ pool: getTestPool() });

    const first = await request(app).post('/api/auth/register').send({
      email: 'dup@example.com',
      password: 'Password123!',
    });
    expect(first.status).toBe(201);

    const duplicate = await request(app).post('/api/auth/register').send({
      email: ' DUP@Example.COM ',
      password: 'AnotherPassword123!',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toEqual({
      error: {
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'An account with this email already exists',
      },
    });

    const badEmail = await request(app).post('/api/auth/register').send({
      email: 'not-an-email',
      password: 'Password123!',
    });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error.code).toBe('VALIDATION_ERROR');

    const shortPass = await request(app).post('/api/auth/register').send({
      email: 'valid@example.com',
      password: '123',
    });
    expect(shortPass.status).toBe(400);
    expect(shortPass.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/auth/login returns JWT + SafeUser and rejects invalid credentials with generic 401', async () => {
    const pool = getTestPool();
    const app = createApp({ pool });

    await request(app).post('/api/auth/register').send({
      email: 'login.user@example.com',
      password: 'Password123!',
      name: 'Login User',
    });

    const okRes = await request(app).post('/api/auth/login').send({
      email: ' LOGIN.USER@Example.COM ',
      password: 'Password123!',
    });

    expect(okRes.status).toBe(200);
    expect(typeof okRes.body.token).toBe('string');
    expect(okRes.body.user).toMatchObject({
      email: 'login.user@example.com',
      name: 'Login User',
      role: 'customer',
    });
    expect(okRes.body.user.passwordHash).toBeUndefined();

    const env = getEnv();
    const tokenService = new JwtTokenService(env.JWT_SECRET, '1d');
    const claims = tokenService.verify(okRes.body.token);
    expect(claims).toEqual({
      sub: okRes.body.user.id,
      email: 'login.user@example.com',
      role: 'customer',
    });

    const wrongPass = await request(app).post('/api/auth/login').send({
      email: 'login.user@example.com',
      password: 'WrongPassword123!',
    });
    const missingUser = await request(app).post('/api/auth/login').send({
      email: 'nobody@example.com',
      password: 'Password123!',
    });

    expect(wrongPass.status).toBe(401);
    expect(missingUser.status).toBe(401);
    expect(wrongPass.body).toEqual(missingUser.body);
    expect(wrongPass.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('enforces authenticate and authorize("admin") with real DB users and JWTs', async () => {
    const pool = getTestPool();
    const env = getEnv();
    const tokenService = new JwtTokenService(env.JWT_SECRET, '1d');
    const app = createApp({ pool, tokenService });

    const expressModule = await import('express');
    const probeApp = expressModule.default();
    const authenticate = createAuthenticate(tokenService);
    probeApp.get('/probe-admin', authenticate, authorize('admin'), (req, res) => {
      res.status(200).json({ adminId: req.user?.id });
    });
    probeApp.use(errorHandler);

    await request(app).post('/api/auth/register').send({
      email: 'cust@example.com',
      password: 'Password123!',
    });
    const custLogin = await request(app).post('/api/auth/login').send({
      email: 'cust@example.com',
      password: 'Password123!',
    });

    const adminHash = await bcrypt.hash('AdminPass123!', 10);
    await pool.query(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ('admin.db@example.com', 'Admin', $1, 'admin')`,
      [adminHash],
    );
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin.db@example.com',
      password: 'AdminPass123!',
    });

    const unauth = await request(probeApp).get('/probe-admin');
    expect(unauth.status).toBe(401);

    const custForbidden = await request(probeApp)
      .get('/probe-admin')
      .set('Authorization', `Bearer ${custLogin.body.token}`);
    expect(custForbidden.status).toBe(403);
    expect(custForbidden.body.error.code).toBe('FORBIDDEN');

    const adminOk = await request(probeApp)
      .get('/probe-admin')
      .set('Authorization', `Bearer ${adminLogin.body.token}`);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.adminId).toBe(adminLogin.body.user.id);
  });
});
