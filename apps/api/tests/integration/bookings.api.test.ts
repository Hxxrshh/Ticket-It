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

describe('Bookings API integration (real PostgreSQL)', () => {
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

    const registerAndLogin = async (email: string) => {
      await request(app).post('/api/auth/register').send({
        email,
        password: 'Password123!',
        name: email.split('@')[0],
      });
      const login = await request(app).post('/api/auth/login').send({
        email,
        password: 'Password123!',
      });
      return login.body.token as string;
    };

    const aliceToken = await registerAndLogin('alice@example.com');
    const bobToken = await registerAndLogin('bob@example.com');

    return {
      pool,
      app,
      adminToken: adminLogin.body.token as string,
      aliceToken,
      bobToken,
      registerAndLogin,
    };
  }

  it('books tickets with price snapshot, rejects invalid/past/over-capacity requests without altering seats, and blocks deleting booked events', async () => {
    const { pool, app, adminToken, aliceToken } = await setupActors();

    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'BK-100',
        name: 'Booking Concert',
        venue: 'Main Stage',
        category: 'Music',
        startsAt: futureIso(5 * 86_400_000),
        ticketPrice: 49.5,
        seatsAvailable: 5,
      });
    expect(createRes.status).toBe(201);
    const eventId = createRes.body.event.id as string;

    // Invalid ticket counts
    for (const badBody of [{ tickets: 0 }, { tickets: -1 }, { tickets: 1.5 }, {}]) {
      const bad = await request(app)
        .post(`/api/events/${eventId}/book`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .send(badBody);
      expect(bad.status).toBe(400);
      expect(bad.body.error.code).toBe('VALIDATION_ERROR');
    }

    // Over-capacity
    const over = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ tickets: 6 });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('INSUFFICIENT_SEATS');

    // Past event cannot be booked
    const pastInsert = await pool.query<{ id: string }>(
      `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      ['BK-PAST', 'Past Show', 'Old Venue', 'Music', new Date(Date.now() - 3_600_000), 25, 10],
    );
    const pastBook = await request(app)
      .post(`/api/events/${pastInsert.rows[0].id}/book`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ tickets: 1 });
    expect(pastBook.status).toBe(409);
    expect(pastBook.body.error.code).toBe('EVENT_ALREADY_STARTED');

    // Successful booking
    const bookRes = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ tickets: 2 });
    expect(bookRes.status).toBe(201);
    expect(bookRes.body.booking).toMatchObject({
      eventId,
      tickets: 2,
      unitPriceAtBooking: 49.5,
      totalPrice: 99,
      status: 'confirmed',
      cancelledAt: null,
    });

    // Updating event price later must NOT rewrite booking snapshot
    await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ticketPrice: 120 });

    const myRes = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(myRes.status).toBe(200);
    expect(myRes.body.bookings).toHaveLength(1);
    expect(myRes.body.bookings[0].unitPriceAtBooking).toBe(49.5);
    expect(myRes.body.bookings[0].totalPrice).toBe(99);
    expect(myRes.body.bookings[0].event.ticketPrice).toBe(120);
    expect(myRes.body.bookings[0].event.seatsAvailable).toBe(3);

    // Deleting event with existing bookings is blocked (409)
    const delBooked = await request(app)
      .delete(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delBooked.status).toBe(409);
    expect(delBooked.body.error.code).toBe('EVENT_HAS_BOOKINGS');
  });

  it('prevents overselling under 5 parallel bookings on a 3-seat event', async () => {
    const { app, adminToken, registerAndLogin } = await setupActors();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'BK-CONC',
        name: 'Concurrent Show',
        venue: 'Intimate Club',
        category: 'Music',
        startsAt: futureIso(4 * 86_400_000),
        ticketPrice: 40,
        seatsAvailable: 3,
      });
    const eventId = created.body.event.id as string;

    const tokens = await Promise.all(
      Array.from({ length: 5 }, (_, i) => registerAndLogin(`buyer${i}@example.com`)),
    );

    const results = await Promise.all(
      tokens.map((token) =>
        request(app)
          .post(`/api/events/${eventId}/book`)
          .set('Authorization', `Bearer ${token}`)
          .send({ tickets: 1 }),
      ),
    );

    const successes = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);

    expect(successes).toHaveLength(3);
    expect(conflicts).toHaveLength(2);
    for (const c of conflicts) {
      expect(c.body.error.code).toBe('INSUFFICIENT_SEATS');
    }

    const searchRes = await request(app)
      .get('/api/events/search')
      .query({ name: 'Concurrent Show' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(searchRes.body.events[0].seatsAvailable).toBe(0);
  });

  it('never confirms more than 10 bookings when 100 users book the final 10 seats simultaneously', async () => {
    const { pool, app, adminToken } = await setupActors();
    const env = getEnv();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'BK-STRESS-100',
        name: 'Final 10 Seats Rush',
        venue: 'Grand Stadium',
        category: 'Concert',
        startsAt: futureIso(6 * 86_400_000),
        ticketPrice: 75,
        seatsAvailable: 10,
      });
    expect(created.status).toBe(201);
    const eventId = created.body.event.id as string;

    // Seed 100 distinct customer accounts in PostgreSQL and issue valid JWTs
    const userValues = Array.from({ length: 100 }, (_, i) => `stress_buyer_${i}@example.com`);
    const insertedUsers = await pool.query<{ id: string; email: string }>(
      `INSERT INTO users (email, name, password_hash, role)
       SELECT email, 'Stress Buyer', '$2b$10$statictesthashplaceholder00000000000000000000000000000', 'customer'
       FROM UNNEST($1::text[]) AS email
       RETURNING id, email`,
      [userValues],
    );
    expect(insertedUsers.rows).toHaveLength(100);

    const tokens = insertedUsers.rows.map((u) =>
      jwt.sign({ sub: u.id, email: u.email, role: 'customer' }, env.JWT_SECRET, {
        expiresIn: '1h',
      }),
    );

    const responses = await Promise.all(
      tokens.map((token) =>
        request(app)
          .post(`/api/events/${eventId}/book`)
          .set('Authorization', `Bearer ${token}`)
          .send({ tickets: 1 }),
      ),
    );

    const confirmed = responses.filter((r) => r.status === 201);
    const rejected = responses.filter((r) => r.status === 409);

    expect(confirmed).toHaveLength(10);
    expect(rejected).toHaveLength(90);
    for (const r of rejected) {
      expect(r.body.error.code).toBe('INSUFFICIENT_SEATS');
    }

    const dbEvent = await pool.query<{ seats_available: number }>(
      'SELECT seats_available FROM events WHERE id = $1',
      [eventId],
    );
    expect(dbEvent.rows[0].seats_available).toBe(0);

    const dbBookings = await pool.query<{ total: string }>(
      "SELECT COUNT(*)::text AS total FROM bookings WHERE event_id = $1 AND status = 'confirmed'",
      [eventId],
    );
    expect(Number(dbBookings.rows[0].total)).toBe(10);
  });

  it('enforces owner-only, pre-start, idempotent cancellation and atomically restores seats', async () => {
    const { pool, app, adminToken, aliceToken, bobToken } = await setupActors();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'BK-CANC',
        name: 'Cancellable Gala',
        venue: 'Civic Hall',
        category: 'Theatre',
        startsAt: futureIso(4 * 86_400_000),
        ticketPrice: 60,
        seatsAvailable: 10,
      });
    const eventId = created.body.event.id as string;

    const bookRes = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ tickets: 3 });
    const bookingId = bookRes.body.booking.id as string;

    // Missing booking -> 404
    const missingCancel = await request(app)
      .post(`/api/bookings/${MISSING_UUID}/cancel`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(missingCancel.status).toBe(404);
    expect(missingCancel.body.error.code).toBe('BOOKING_NOT_FOUND');

    // Non-owner -> 403
    const bobCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobCancel.status).toBe(403);
    expect(bobCancel.body.error.code).toBe('BOOKING_FORBIDDEN');

    // Bob's /bookings/me must NOT include Alice's booking
    const bobMe = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${bobToken}`);
    expect(bobMe.status).toBe(200);
    expect(bobMe.body.bookings).toEqual([]);

    // Concurrent double-cancel by Alice -> exactly 1 succeeds (200) and 1 fails (409)
    const [c1, c2] = await Promise.all([
      request(app)
        .post(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${aliceToken}`),
      request(app)
        .post(`/api/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${aliceToken}`),
    ]);
    const okCancels = [c1, c2].filter((r) => r.status === 200);
    const conflictCancels = [c1, c2].filter((r) => r.status === 409);
    expect(okCancels).toHaveLength(1);
    expect(conflictCancels).toHaveLength(1);
    expect(okCancels[0].body.booking.status).toBe('cancelled');
    expect(okCancels[0].body.booking.cancelledAt).not.toBeNull();
    expect(conflictCancels[0].body.error.code).toBe('ALREADY_CANCELLED');

    // Seats restored exactly once (back to 10, not 13)
    const evAfterCancel = await request(app)
      .get('/api/events/search')
      .query({ name: 'Cancellable Gala' })
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(evAfterCancel.body.events[0].seatsAvailable).toBe(10);

    // Booking for an event whose start time has now passed cannot be cancelled
    const b2Res = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ tickets: 1 });
    await pool.query('UPDATE events SET starts_at = $1 WHERE id = $2', [
      new Date(Date.now() - 60_000),
      eventId,
    ]);
    const pastCancel = await request(app)
      .post(`/api/bookings/${b2Res.body.booking.id}/cancel`)
      .set('Authorization', `Bearer ${aliceToken}`);
    expect(pastCancel.status).toBe(409);
    expect(pastCancel.body.error.code).toBe('EVENT_ALREADY_STARTED');
  });
});
