import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '../../src/domain/errors.js';
import { errorHandler, notFoundHandler } from '../../src/middleware/error-handler.js';
import { validate } from '../../src/middleware/validate.js';
import { uuidParamSchema } from '../../src/validators/common.schemas.js';

describe('AppError hierarchy, errorHandler, validate, helmet, and CORS', () => {
  it('constructs AppError subclasses with expected HTTP status codes and error codes', () => {
    expect(new ValidationError('bad input')).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'bad input',
    });
    expect(new UnauthorizedError()).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    expect(new ForbiddenError()).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(new NotFoundError()).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expect(new ConflictError()).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(new ServiceUnavailableError()).toMatchObject({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
    });
    expect(new ValidationError()).toBeInstanceOf(AppError);
  });

  it('validates body, query, and params onto req.validated without mutating Express 5 req.query', async () => {
    const miniApp = express();
    miniApp.use(express.json());

    const querySchema = z.object({
      page: z.coerce.number().int().min(1).default(1),
      search: z.string().trim().optional(),
    });
    const bodySchema = z.object({
      count: z.number().int().min(1),
    });

    miniApp.post(
      '/items/:id',
      validate({ params: uuidParamSchema, query: querySchema, body: bodySchema }),
      (req, res) => {
        res.status(200).json({
          validated: req.validated,
          rawQuery: req.query,
        });
      },
    );
    miniApp.use(notFoundHandler);
    miniApp.use(errorHandler);

    const validId = '550e8400-e29b-41d4-a716-446655440000';
    const okRes = await request(miniApp)
      .post(`/items/${validId}?page=2&search=%20rock%20`)
      .send({ count: 3 });

    expect(okRes.status).toBe(200);
    expect(okRes.body.validated).toEqual({
      params: { id: validId },
      query: { page: 2, search: 'rock' },
      body: { count: 3 },
    });

    const badUuidRes = await request(miniApp).post('/items/not-a-uuid').send({ count: 3 });
    expect(badUuidRes.status).toBe(400);
    expect(badUuidRes.body.error.code).toBe('VALIDATION_ERROR');

    const badBodyRes = await request(miniApp).post(`/items/${validId}`).send({ count: 0 });
    expect(badBodyRes.status).toBe(400);
    expect(badBodyRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('maps ZodError, malformed JSON, unknown errors, and unknown routes cleanly', async () => {
    const miniApp = express();
    miniApp.use(express.json());

    miniApp.get('/zod', () => {
      z.object({ email: z.string().email() }).parse({ email: 'nope' });
    });
    miniApp.get('/boom', () => {
      throw new Error('secret database password leaked');
    });
    miniApp.post('/json', (req, res) => {
      res.json({ received: req.body });
    });
    miniApp.use(notFoundHandler);
    miniApp.use(errorHandler);

    const zodRes = await request(miniApp).get('/zod');
    expect(zodRes.status).toBe(400);
    expect(zodRes.body.error.code).toBe('VALIDATION_ERROR');

    const boomRes = await request(miniApp).get('/boom');
    expect(boomRes.status).toBe(500);
    expect(boomRes.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred',
      },
    });
    expect(JSON.stringify(boomRes.body)).not.toContain('secret database password');

    const badJsonRes = await request(miniApp)
      .post('/json')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.error.code).toBe('INVALID_JSON');

    const notFoundRes = await request(miniApp).get('/does-not-exist');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error.code).toBe('NOT_FOUND');
  });

  it('applies helmet headers and enforces multi-origin CORS allowlist', async () => {
    const app = createApp({
      corsOrigins: ['http://localhost:5173', 'http://localhost:5174', 'http://127.0.0.1:4173'],
      healthChecker: { isDatabaseReady: async () => true },
    });

    const allowedRes = await request(app)
      .get('/healthz')
      .set('Origin', 'http://localhost:5174');

    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5174');
    expect(allowedRes.headers['x-content-type-options']).toBe('nosniff');
    expect(allowedRes.headers['x-powered-by']).toBeUndefined();

    const blockedRes = await request(app)
      .get('/healthz')
      .set('Origin', 'https://evil.example.com');

    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body).toEqual({
      error: {
        code: 'CORS_FORBIDDEN',
        message: 'Origin not allowed by CORS',
      },
    });
  });
});
