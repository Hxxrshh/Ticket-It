import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { closeTestPool, ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

const MISSING_UUID = '00000000-0000-4000-8000-000000000000';

function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

describe('Backend Edge Cases & Security Boundaries (real PostgreSQL)', () => {
  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  async function setupActors() {
    const pool = getTestPool();
    const app = createApp({ pool });

    const adminHash = await bcrypt.hash('AdminPass123!', 10);
    await pool.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'admin')`,
      ['admin@example.com', 'Admin', adminHash],
    );
    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });

    await request(app).post('/api/auth/register').send({
      email: 'customer@example.com',
      password: 'Password123!',
      name: 'Customer',
    });
    const custLogin = await request(app).post('/api/auth/login').send({
      email: 'customer@example.com',
      password: 'Password123!',
    });

    return {
      pool,
      app,
      adminToken: adminLogin.body.token as string,
      custToken: custLogin.body.token as string,
      custId: custLogin.body.user.id as string,
    };
  }

  it('rejects malformed, expired, wrong-secret, and tampered-role JWTs with 401', async () => {
    const { app, custId } = await setupActors();
    const env = getEnv();

    const expiredToken = jwt.sign(
      { sub: custId, email: 'customer@example.com', role: 'customer' },
      env.JWT_SECRET,
      { expiresIn: -10 },
    );
    const wrongSecretToken = jwt.sign(
      { sub: custId, email: 'customer@example.com', role: 'admin' },
      'completely-wrong-signing-secret-value',
      { expiresIn: '1h' },
    );
    const validToken = jwt.sign(
      { sub: custId, email: 'customer@example.com', role: 'customer' },
      env.JWT_SECRET,
      { expiresIn: '1h' },
    );
    const [h, , s] = validToken.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ sub: custId, email: 'customer@example.com', role: 'admin' }),
    ).toString('base64url');
    const tamperedToken = `${h}.${forgedPayload}.${s}`;

    for (const authHeader of [
      undefined,
      'Basic dXNlcjpwYXNz',
      'Bearer ',
      'Bearer invalid.jwt.token',
      `Bearer ${expiredToken}`,
      `Bearer ${wrongSecretToken}`,
      `Bearer ${tamperedToken}`,
    ]) {
      const req = request(app).get('/api/bookings/me');
      if (authHeader) req.set('Authorization', authHeader);
      const res = await req;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBeTruthy();
    }
  });

  it('validates UUID path params (400), unknown resources (404), and add-seats bounds (400)', async () => {
    const { app, adminToken, custToken } = await setupActors();

    // Malformed UUID -> 400
    expect(
      (
        await request(app)
          .put('/api/events/not-a-uuid')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'X' })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/api/events/not-a-uuid/book')
          .set('Authorization', `Bearer ${custToken}`)
          .send({ tickets: 1 })
      ).status,
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/api/bookings/not-a-uuid/cancel')
          .set('Authorization', `Bearer ${custToken}`)
      ).status,
    ).toBe(400);

    // Unknown UUID -> 404
    expect(
      (
        await request(app)
          .put(`/api/events/${MISSING_UUID}`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'Missing' })
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .delete(`/api/events/${MISSING_UUID}`)
          .set('Authorization', `Bearer ${adminToken}`)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .post(`/api/events/${MISSING_UUID}/add-seats`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ seats: 10 })
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .post(`/api/events/${MISSING_UUID}/book`)
          .set('Authorization', `Bearer ${custToken}`)
          .send({ tickets: 1 })
      ).status,
    ).toBe(404);

    // Invalid add-seats counts
    const ev = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'EDGE-SEATS',
        name: 'Edge Seats Event',
        venue: 'Hall',
        category: 'Music',
        startsAt: futureIso(5 * 86_400_000),
        ticketPrice: 25,
        seatsAvailable: 10,
      });
    const eventId = ev.body.event.id as string;

    for (const badSeats of [0, -5, 2.5, 'ten']) {
      const res = await request(app)
        .post(`/api/events/${eventId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: badSeats });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('escapes SQL LIKE wildcards in search and blocks event deletion even after booking cancellation', async () => {
    const { app, adminToken, custToken } = await setupActors();

    const pctEvent = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'WILD-1',
        name: '100% Pure Synth',
        venue: 'Club_Alpha',
        category: 'Music',
        startsAt: futureIso(5 * 86_400_000),
        ticketPrice: 30,
        seatsAvailable: 10,
      });
    const normalEvent = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'WILD-2',
        name: 'Acoustic Evening',
        venue: 'Club Beta',
        category: 'Music',
        startsAt: futureIso(6 * 86_400_000),
        ticketPrice: 30,
        seatsAvailable: 10,
      });
    expect(normalEvent.status).toBe(201);

    const searchPct = await request(app)
      .get('/api/events/search')
      .query({ name: '100%' })
      .set('Authorization', `Bearer ${custToken}`);
    expect(searchPct.status).toBe(200);
    expect(searchPct.body.events.map((e: { eventCode: string }) => e.eventCode)).toEqual([
      'WILD-1',
    ]);

    const searchUnderscore = await request(app)
      .get('/api/events/search')
      .query({ venue: 'Club_' })
      .set('Authorization', `Bearer ${custToken}`);
    expect(searchUnderscore.status).toBe(200);
    expect(searchUnderscore.body.events.map((e: { eventCode: string }) => e.eventCode)).toEqual([
      'WILD-1',
    ]);

    // Book and cancel, then verify ON DELETE RESTRICT still preserves booking history
    const eventId = pctEvent.body.event.id as string;
    const bookRes = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ tickets: 2 });
    expect(bookRes.status).toBe(201);

    const cancelRes = await request(app)
      .post(`/api/bookings/${bookRes.body.booking.id}/cancel`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(cancelRes.status).toBe(200);

    const delAfterCancel = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delAfterCancel.status).toBe(409);
    expect(delAfterCancel.body.error.code).toBe('EVENT_HAS_BOOKINGS');
  });
});
