import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { createRateLimiter } from '../../src/middleware/rate-limiter.js';
import { createRequestLogger } from '../../src/middleware/request-logger.js';
import { AppMetrics } from '../../src/telemetry/metrics.js';

describe('Production observability & rate limiter unit tests', () => {
  it('propagates valid X-Request-Id, generates UUID when absent, and logs JSON without Authorization secrets', async () => {
    const logs: Array<Record<string, unknown>> = [];
    const metrics = new AppMetrics();
    const app = express();

    app.use(
      createRequestLogger({
        metrics,
        onLog: (entry) => logs.push(entry),
      }),
    );
    app.get('/ping', (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const resWithHeader = await request(app)
      .get('/ping')
      .set('X-Request-Id', 'req-12345')
      .set('Authorization', 'Bearer super-secret-jwt');

    expect(resWithHeader.headers['x-request-id']).toBe('req-12345');

    const resAuto = await request(app).get('/ping');
    expect(resAuto.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      requestId: 'req-12345',
      method: 'GET',
      path: '/ping',
      status: 200,
    });
    expect(JSON.stringify(logs[0])).not.toContain('super-secret-jwt');

    const rendered = metrics.render({ totalCount: 3, idleCount: 2, waitingCount: 0 });
    expect(rendered).toContain('ticket_it_http_requests_total{method="GET",status_class="2xx"} 2');
    expect(rendered).toContain('ticket_it_db_pool_connections{state="total"} 3');
  });

  it('enforces sliding-window rate limit with 429 RATE_LIMIT_EXCEEDED and resets after window', async () => {
    let currentMs = 1_000_000;
    const app = express();

    app.use(
      '/auth',
      createRateLimiter({
        windowMs: 60_000,
        maxRequests: 2,
        now: () => currentMs,
      }),
    );
    app.post('/auth/login', (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    const first = await request(app).post('/auth/login');
    expect(first.status).toBe(200);
    expect(first.headers['ratelimit-remaining']).toBe('1');

    const second = await request(app).post('/auth/login');
    expect(second.status).toBe(200);
    expect(second.headers['ratelimit-remaining']).toBe('0');

    const third = await request(app).post('/auth/login');
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.body).toEqual({
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again shortly.',
      },
    });

    // Advance clock past windowMs -> bucket resets
    currentMs += 61_000;
    const afterWindow = await request(app).post('/auth/login');
    expect(afterWindow.status).toBe(200);
  });
});
