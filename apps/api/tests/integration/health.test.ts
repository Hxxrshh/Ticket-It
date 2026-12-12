import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeTestPool, ensureTestSchema, getTestPool } from '../helpers/test-db.js';

describe('Health and readiness endpoints', () => {
  beforeAll(async () => {
    await ensureTestSchema();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  it('GET /healthz returns 200 ok', async () => {
    const app = createApp({ pool: getTestPool() });

    const res = await request(app).get('/healthz');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /readyz returns 200 when PostgreSQL is reachable', async () => {
    const app = createApp({ pool: getTestPool() });

    const res = await request(app).get('/readyz');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready', database: 'up' });
  });

  it('GET /readyz returns 503 SERVICE_UNAVAILABLE when database check fails', async () => {
    const app = createApp({
      pool: getTestPool(),
      healthChecker: {
        isDatabaseReady: async () => false,
      },
    });

    const res = await request(app).get('/readyz');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database unavailable',
      },
    });
  });

  it('attaches X-Request-Id header and exposes Prometheus metrics on GET /metrics', async () => {
    const app = createApp({ pool: getTestPool() });

    const healthRes = await request(app).get('/healthz').set('X-Request-Id', 'trace-abc-123');
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers['x-request-id']).toBe('trace-abc-123');

    const res = await request(app).get('/metrics');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.text).toContain('ticket_it_http_requests_total');
    expect(res.text).toContain('ticket_it_db_pool_connections');
    expect(res.text).toContain('ticket_it_process_uptime_seconds');
  });

  it('enforces auth rate limiting when threshold is exceeded', async () => {
    const app = createApp({ pool: getTestPool(), authRateLimitMax: 2 });

    await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'wrongpass' });
    await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'wrongpass' });
    const limited = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@b.com', password: 'wrongpass' });

    expect(limited.status).toBe(429);
    expect(limited.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
