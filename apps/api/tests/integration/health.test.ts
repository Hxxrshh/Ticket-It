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

  it('does not expose /metrics in the base application', async () => {
    const app = createApp({ pool: getTestPool() });

    const res = await request(app).get('/metrics');

    expect(res.status).toBe(404);
    expect(res.body.error?.code).toBe('NOT_FOUND');
  });
});
