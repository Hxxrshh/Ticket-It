import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { closeTestPool, ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

describe('Events API integration (real PostgreSQL)', () => {
  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  async function seedUsersAndTokens() {
    const pool = getTestPool();
    const app = createApp({ pool });

    const adminHash = await bcrypt.hash('AdminPass123!', 10);
    await pool.query(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ($1, $2, $3, 'admin')`,
      ['admin@example.com', 'Admin User', adminHash],
    );

    const adminLogin = await request(app).post('/api/auth/login').send({
      email: 'admin@example.com',
      password: 'AdminPass123!',
    });
    const adminToken = adminLogin.body.token as string;

    await request(app).post('/api/auth/register').send({
      email: 'customer@example.com',
      password: 'Password123!',
      name: 'Customer User',
    });
    const customerLogin = await request(app).post('/api/auth/login').send({
      email: 'customer@example.com',
      password: 'Password123!',
    });
    const customerToken = customerLogin.body.token as string;

    return { pool, app, adminToken, customerToken };
  }

  it('enforces authentication (401) and admin-only RBAC (403) across event endpoints', async () => {
    const { app, adminToken, customerToken } = await seedUsersAndTokens();

    expect((await request(app).get('/api/events')).status).toBe(200);
    expect((await request(app).get('/api/events/search')).status).toBe(200);
    expect((await request(app).post('/api/events').send({})).status).toBe(401);

    const payload = {
      eventCode: 'EVT-RBAC-01',
      name: 'RBAC Gala',
      venue: 'Grand Hall',
      category: 'Music',
      startsAt: futureIso(5 * 86_400_000),
      ticketPrice: 40,
      seatsAvailable: 25,
    };

    const custCreate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${customerToken}`)
      .send(payload);
    expect(custCreate.status).toBe(403);
    expect(custCreate.body.error.code).toBe('FORBIDDEN');

    const adminCreate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(adminCreate.status).toBe(201);
    const eventId = adminCreate.body.event.id as string;

    expect(
      (
        await request(app)
          .put(`/api/events/${eventId}`)
          .set('Authorization', `Bearer ${customerToken}`)
          .send({ name: 'Tampered' })
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .delete(`/api/events/${eventId}`)
          .set('Authorization', `Bearer ${customerToken}`)
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .post(`/api/events/${eventId}/add-seats`)
          .set('Authorization', `Bearer ${customerToken}`)
          .send({ seats: 10 })
      ).status,
    ).toBe(403);
  });

  it('creates, updates, enforces unique eventCode (409), and deletes unbooked events', async () => {
    const { app, adminToken } = await seedUsersAndTokens();

    const first = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'UNIQ-100',
        name: 'First Show',
        venue: 'Arena A',
        category: 'Concert',
        startsAt: futureIso(3 * 86_400_000),
        ticketPrice: 0,
        seatsAvailable: 0,
      });
    expect(first.status).toBe(201);
    expect(first.body.event.ticketPrice).toBe(0);
    expect(first.body.event.seatsAvailable).toBe(0);

    const dup = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'UNIQ-100',
        name: 'Duplicate Code Show',
        venue: 'Arena B',
        category: 'Concert',
        startsAt: futureIso(4 * 86_400_000),
        ticketPrice: 50,
        seatsAvailable: 20,
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EVENT_CODE_EXISTS');

    const second = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'UNIQ-200',
        name: 'Second Show',
        venue: 'Arena B',
        category: 'Theatre',
        startsAt: futureIso(6 * 86_400_000),
        ticketPrice: 75.5,
        seatsAvailable: 40,
      });
    expect(second.status).toBe(201);
    const secondId = second.body.event.id as string;

    const dupUpdate = await request(app)
      .put(`/api/events/${secondId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ eventCode: 'UNIQ-100' });
    expect(dupUpdate.status).toBe(409);
    expect(dupUpdate.body.error.code).toBe('EVENT_CODE_EXISTS');

    const partialUpdate = await request(app)
      .put(`/api/events/${secondId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ venue: 'Updated Grand Arena', ticketPrice: 90 });
    expect(partialUpdate.status).toBe(200);
    expect(partialUpdate.body.event).toMatchObject({
      id: secondId,
      eventCode: 'UNIQ-200',
      name: 'Second Show',
      venue: 'Updated Grand Arena',
      category: 'Theatre',
      ticketPrice: 90,
      seatsAvailable: 40,
    });

    const del = await request(app)
      .delete(`/api/events/${secondId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ deleted: true, id: secondId });
  });

  it('lists upcoming events ordered chronologically with pagination and excludes past events', async () => {
    const { pool, app, adminToken, customerToken } = await seedUsersAndTokens();

    await pool.query(
      `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      ['PAST-01', 'Past Concert', 'Old Hall', 'Music', new Date(Date.now() - 3_600_000), 30, 50],
    );

    const late = futureIso(10 * 86_400_000);
    const soon = futureIso(2 * 86_400_000);
    const mid = futureIso(5 * 86_400_000);

    for (const [code, name, startsAt] of [
      ['LATE-1', 'Late Event', late],
      ['SOON-1', 'Soon Event', soon],
      ['MID-1', 'Mid Event', mid],
    ]) {
      const r = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: code,
          name,
          venue: 'Main Hall',
          category: 'Conference',
          startsAt,
          ticketPrice: 50,
          seatsAvailable: 20,
        });
      expect(r.status).toBe(201);
    }

    const page1 = await request(app)
      .get('/api/events?page=1&pageSize=2')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(page1.status).toBe(200);
    expect(page1.body.events.map((e: { name: string }) => e.name)).toEqual([
      'Soon Event',
      'Mid Event',
    ]);
    expect(page1.body.pagination).toEqual({
      page: 1,
      pageSize: 2,
      total: 3,
      totalPages: 2,
    });
  });

  it('searches events by name, venue, category, date range, and price range', async () => {
    const { app, adminToken, customerToken } = await seedUsersAndTokens();

    const fixtures = [
      {
        eventCode: 'SRC-1',
        name: 'Jazz Symphony Gala',
        venue: 'Madison Square Garden',
        category: 'Music',
        startsAt: futureIso(5 * 86_400_000),
        ticketPrice: 20,
        seatsAvailable: 30,
      },
      {
        eventCode: 'SRC-2',
        name: 'Cloud Architecture Conf',
        venue: 'Moscone Center',
        category: 'Conference',
        startsAt: futureIso(12 * 86_400_000),
        ticketPrice: 50,
        seatsAvailable: 80,
      },
      {
        eventCode: 'SRC-3',
        name: 'VIP Opera Night',
        venue: 'Royal Opera House',
        category: 'Music',
        startsAt: futureIso(25 * 86_400_000),
        ticketPrice: 120,
        seatsAvailable: 15,
      },
    ];

    for (const f of fixtures) {
      await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(f);
    }

    const byNameVenue = await request(app)
      .get('/api/events/search')
      .query({ name: 'symphony', venue: 'madison' })
      .set('Authorization', `Bearer ${customerToken}`);
    expect(byNameVenue.status).toBe(200);
    expect(byNameVenue.body.events).toHaveLength(1);
    expect(byNameVenue.body.events[0].eventCode).toBe('SRC-1');

    const byCategoryPrice = await request(app)
      .get('/api/events/search')
      .query({ category: 'music', minPrice: '20', maxPrice: '50' })
      .set('Authorization', `Bearer ${customerToken}`);
    expect(byCategoryPrice.status).toBe(200);
    expect(byCategoryPrice.body.events.map((e: { eventCode: string }) => e.eventCode)).toEqual([
      'SRC-1',
    ]);

    const byDateRange = await request(app)
      .get('/api/events/search')
      .query({ from: futureIso(8 * 86_400_000), to: futureIso(18 * 86_400_000) })
      .set('Authorization', `Bearer ${customerToken}`);
    expect(byDateRange.status).toBe(200);
    expect(byDateRange.body.events.map((e: { eventCode: string }) => e.eventCode)).toEqual([
      'SRC-2',
    ]);

    const badRange = await request(app)
      .get('/api/events/search')
      .query({ minPrice: '100', maxPrice: '10' })
      .set('Authorization', `Bearer ${customerToken}`);
    expect(badRange.status).toBe(400);
    expect(badRange.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('atomically adds seats even under parallel add-seats requests', async () => {
    const { app, adminToken } = await seedUsersAndTokens();

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'SEATS-01',
        name: 'Parallel Seats Event',
        venue: 'Dome',
        category: 'Sports',
        startsAt: futureIso(4 * 86_400_000),
        ticketPrice: 45,
        seatsAvailable: 10,
      });
    const eventId = created.body.event.id as string;

    const [r1, r2] = await Promise.all([
      request(app)
        .post(`/api/events/${eventId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 10 }),
      request(app)
        .post(`/api/events/${eventId}/add-seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 15 }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const check = await request(app)
      .get('/api/events/search')
      .query({ name: 'Parallel Seats Event' })
      .set('Authorization', `Bearer ${adminToken}`);
    expect(check.body.events[0].seatsAvailable).toBe(35);
  });
});
