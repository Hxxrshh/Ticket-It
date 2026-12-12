import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { PgUserRepository } from '../../src/repositories/pg-user.repository.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import {
  closeTestPool,
  ensureTestSchema,
  getTestPool,
  resetTestDb,
} from '../helpers/test-db.js';

async function seedTestUser(input: { email: string; role: 'admin' | 'customer' }) {
  const repo = new PgUserRepository(getTestPool());
  return repo.create({
    email: input.email,
    name: input.email.split('@')[0],
    passwordHash: '$2a$04$placeholderhashforintegrationtests000000000000000000',
    role: input.role,
  });
}

function futureIso(offsetMs = 86_400_000): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

describe('Assigned Seating, Venues, Holds & Concurrency (real PostgreSQL)', () => {
  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  async function setupAdminAndCustomer() {
    const pool = getTestPool();
    const tokenService = new JwtTokenService('test-jwt-secret-key-at-least-32-chars', '1h');
    const app = createApp({ pool, tokenService });

    const admin = await seedTestUser({ email: 'admin@seating.test', role: 'admin' });
    const cust1 = await seedTestUser({ email: 'buyer1@seating.test', role: 'customer' });
    const cust2 = await seedTestUser({ email: 'buyer2@seating.test', role: 'customer' });

    return {
      pool,
      app,
      tokenService,
      adminToken: tokenService.sign({ sub: admin.id, email: admin.email, role: 'admin' }),
      cust1,
      cust1Token: tokenService.sign({ sub: cust1.id, email: cust1.email, role: 'customer' }),
      cust2,
      cust2Token: tokenService.sign({ sub: cust2.id, email: cust2.email, role: 'customer' }),
    };
  }

  async function setupVenueAndAllocatedEvent(app: ReturnType<typeof createApp>, adminToken: string) {
    const venueRes = await request(app)
      .post('/api/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Grand Lyric Theater',
        address: '42 Symphony Blvd',
        city: 'Bengaluru',
        state: 'KA',
        country: 'India',
        timezone: 'Asia/Kolkata',
      });
    expect(venueRes.status).toBe(201);
    const venueId = venueRes.body.venue.id as string;

    const vipSec = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', description: 'Front row lounge', sortOrder: 1 });
    expect(vipSec.status).toBe(201);
    const vipSectionId = vipSec.body.section.id as string;

    const balconySec = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Balcony', description: 'Upper tier', sortOrder: 2 });
    expect(balconySec.status).toBe(201);
    const balconySectionId = balconySec.body.section.id as string;

    const vipSeatsRes = await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sectionId: vipSectionId,
        rows: ['A'],
        seatsPerRow: 5,
        accessibleSeatNumbers: [1],
      });
    expect(vipSeatsRes.status).toBe(201);
    expect(vipSeatsRes.body.seats).toHaveLength(5);

    const balcSeatsRes = await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        sectionId: balconySectionId,
        rows: ['B'],
        seatsPerRow: 5,
      });
    expect(balcSeatsRes.status).toBe(201);
    expect(balcSeatsRes.body.seats).toHaveLength(5);

    const eventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'SEAT-LIVE-01',
        name: 'Assigned Seat Symphony',
        venue: 'Grand Lyric Theater',
        category: 'Music',
        startsAt: futureIso(7 * 86_400_000),
        ticketPrice: 900,
        seatsAvailable: 0,
        description: 'Live orchestral performance with assigned seating.',
        currency: 'INR',
      });
    expect(eventRes.status).toBe(201);
    const eventId = eventRes.body.event.id as string;

    const allocRes = await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        venueId,
        currency: 'INR',
        sectionPrices: [
          { sectionId: vipSectionId, price: 2500 },
          { sectionId: balconySectionId, price: 900 },
        ],
      });
    expect(allocRes.status).toBe(200);
    expect(allocRes.body.allocatedCount).toBe(10);
    expect(allocRes.body.event.seatsAvailable).toBe(10);

    return { venueId, vipSectionId, balconySectionId, eventId };
  }

  it('enforces admin RBAC on venue/allocation endpoints and serves public discovery, detail, and seat map', async () => {
    const { app, adminToken, cust1Token } = await setupAdminAndCustomer();

    // Unauthenticated & customer attempts rejected
    expect((await request(app).get('/api/admin/venues')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/admin/venues')
          .set('Authorization', `Bearer ${cust1Token}`)
          .send({ name: 'X', address: 'Y', city: 'Z' })
      ).status,
    ).toBe(403);

    const { venueId, eventId } = await setupVenueAndAllocatedEvent(app, adminToken);

    // Layout endpoint returns sections & generated seats
    const layoutRes = await request(app)
      .get(`/api/admin/venues/${venueId}/layout`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(layoutRes.status).toBe(200);
    expect(layoutRes.body.sections).toHaveLength(2);

    // Public discovery without auth works
    const publicList = await request(app).get('/api/events');
    expect(publicList.status).toBe(200);
    expect(publicList.body.events).toHaveLength(1);

    const publicDetail = await request(app).get(`/api/events/${eventId}`);
    expect(publicDetail.status).toBe(200);
    expect(publicDetail.body.venueDetails.city).toBe('Bengaluru');
    expect(publicDetail.body.sections).toHaveLength(2);
    expect(publicDetail.body.startingPrice).toBe(900);
    expect(publicDetail.body.totalAssignedSeats).toBe(10);

    const publicSeats = await request(app).get(`/api/events/${eventId}/seats`);
    expect(publicSeats.status).toBe(200);
    expect(publicSeats.body.seats).toHaveLength(10);
    expect(publicSeats.body.seats.every((s: { status: string }) => s.status === 'available')).toBe(
      true,
    );
  });

  it('creates 5-min server-priced holds, enforces owner release & idempotency, and expires stale holds cleanly', async () => {
    const { pool, app, adminToken, cust1Token, cust2Token } = await setupAdminAndCustomer();
    const { venueId, vipSectionId, eventId } = await setupVenueAndAllocatedEvent(app, adminToken);

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    const vipSeat = seatsRes.body.seats.find((s: { sectionName: string }) => s.sectionName === 'VIP');
    const balcSeat = seatsRes.body.seats.find(
      (s: { sectionName: string }) => s.sectionName === 'Balcony',
    );

    // Customer 1 holds VIP + Balcony (2500 + 900 = 3400 INR)
    const holdRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        eventId,
        seatIds: [vipSeat.id, balcSeat.id],
        idempotencyKey: 'idem-hold-001',
      });
    expect(holdRes.status).toBe(201);
    expect(holdRes.body.status).toBe('pending_payment');
    expect(holdRes.body.totalAmount).toBe(3400);
    expect(holdRes.body.currency).toBe('INR');
    expect(holdRes.body.seats).toHaveLength(2);
    const bookingId = holdRes.body.bookingId as string;

    // Duplicate idempotency request returns exact same hold cleanly
    const replayRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        eventId,
        seatIds: [vipSeat.id, balcSeat.id],
        idempotencyKey: 'idem-hold-001',
      });
    expect(replayRes.status).toBe(201);
    expect(replayRes.body.bookingId).toBe(bookingId);

    // Seat reallocation blocked while active holds exist
    const reallocBlocked = await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ venueId, sectionPrices: [{ sectionId: vipSectionId, price: 3000 }] });
    expect(reallocBlocked.status).toBe(409);

    // Customer 2 cannot view or release Customer 1's hold
    expect(
      (
        await request(app)
          .get(`/api/bookings/${bookingId}`)
          .set('Authorization', `Bearer ${cust2Token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/bookings/${bookingId}/hold`)
          .set('Authorization', `Bearer ${cust2Token}`)
      ).status,
    ).toBe(403);

    // Customer 1 releases hold -> seats become available again
    const releaseRes = await request(app)
      .delete(`/api/bookings/${bookingId}/hold`)
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(releaseRes.status).toBe(200);
    expect(releaseRes.body.booking.bookingStatus).toBe('cancelled');

    const seatsAfterRelease = await request(app).get(`/api/events/${eventId}/seats`);
    expect(
      seatsAfterRelease.body.seats.find((s: { id: string }) => s.id === vipSeat.id).status,
    ).toBe('available');

    // Customer 2 holds VIP seat, then we simulate DB expiry -> expires_at <= NOW()
    const hold2 = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${cust2Token}`)
      .send({
        eventId,
        seatIds: [vipSeat.id],
        idempotencyKey: 'idem-hold-002',
      });
    expect(hold2.status).toBe(201);

    await pool.query(
      `UPDATE bookings SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [hold2.body.bookingId],
    );
    await pool.query(
      `UPDATE seat_reservations SET expires_at = NOW() - INTERVAL '1 minute' WHERE booking_id = $1`,
      [hold2.body.bookingId],
    );

    // Expired hold does not block availability -> Customer 1 reserves the exact same VIP seat
    const holdAfterExpiry = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${cust1Token}`)
      .send({
        eventId,
        seatIds: [vipSeat.id],
        idempotencyKey: 'idem-hold-003',
      });
    expect(holdAfterExpiry.status).toBe(201);

    // Paginated booking history for Customer 1 shows assigned seats + lifecycle state
    const historyRes = await request(app)
      .get('/api/bookings/me?page=1&pageSize=10')
      .set('Authorization', `Bearer ${cust1Token}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.bookings).toHaveLength(2);
    expect(historyRes.body.pagination.total).toBe(2);
    expect(historyRes.body.bookings[0].seats).toHaveLength(1);
  });

  it('allows only 1 winner when 100 customers race for the same seat, handles overlapping groups atomically, and permits disjoint parallel holds', async () => {
    const { pool, app, tokenService, adminToken } = await setupAdminAndCustomer();
    const { eventId } = await setupVenueAndAllocatedEvent(app, adminToken);

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    const allSeats = seatsRes.body.seats as Array<{ id: string }>;
    const targetSeat = allSeats[0];

    // Seed 100 buyers
    const buyers = await Promise.all(
      Array.from({ length: 100 }, async (_, idx) => {
        const user = await seedTestUser({ email: `seat_race_${idx}@seating.test`, role: 'customer' });
        return tokenService.sign({ sub: user.id, email: user.email, role: 'customer' });
      }),
    );

    // 1. 100 buyers simultaneously race for targetSeat
    const raceResults = await Promise.all(
      buyers.map((token, idx) =>
        request(app)
          .post('/api/bookings/holds')
          .set('Authorization', `Bearer ${token}`)
          .send({
            eventId,
            seatIds: [targetSeat.id],
            idempotencyKey: `race-100-${idx}`,
          }),
      ),
    );

    const won = raceResults.filter((r) => r.status === 201);
    const conflicts = raceResults.filter(
      (r) => r.status === 409 && r.body?.error?.code === 'SEAT_UNAVAILABLE',
    );
    expect(won).toHaveLength(1);
    expect(conflicts).toHaveLength(99);

    const activeDbRes = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM seat_reservations
       WHERE event_seat_id = $1 AND status IN ('held', 'confirmed')`,
      [targetSeat.id],
    );
    expect(Number(activeDbRes.rows[0].count)).toBe(1);

    // 2. Overlapping seat groups [S1, S2] vs [S2, S3] -> strictly 1 succeeds, 0 partial holds on S3 if [S1,S2] wins (or S1 if [S2,S3] wins)
    const [s1, s2, s3, s4, s5] = allSeats.slice(1, 6);
    const overlapResults = await Promise.all([
      request(app)
        .post('/api/bookings/holds')
        .set('Authorization', `Bearer ${buyers[0]}`)
        .send({ eventId, seatIds: [s1.id, s2.id], idempotencyKey: 'overlap-1' }),
      request(app)
        .post('/api/bookings/holds')
        .set('Authorization', `Bearer ${buyers[1]}`)
        .send({ eventId, seatIds: [s2.id, s3.id], idempotencyKey: 'overlap-2' }),
    ]);

    expect(overlapResults.filter((r) => r.status === 201)).toHaveLength(1);
    expect(overlapResults.filter((r) => r.status === 409)).toHaveLength(1);

    // 3. Disjoint seats [s4] and [s5] reserved simultaneously -> both succeed
    const disjointResults = await Promise.all([
      request(app)
        .post('/api/bookings/holds')
        .set('Authorization', `Bearer ${buyers[2]}`)
        .send({ eventId, seatIds: [s4.id], idempotencyKey: 'disjoint-1' }),
      request(app)
        .post('/api/bookings/holds')
        .set('Authorization', `Bearer ${buyers[3]}`)
        .send({ eventId, seatIds: [s5.id], idempotencyKey: 'disjoint-2' }),
    ]);
    expect(disjointResults.every((r) => r.status === 201)).toBe(true);
  });
});
