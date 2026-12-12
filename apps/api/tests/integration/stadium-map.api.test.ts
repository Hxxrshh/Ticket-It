import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { PgUserRepository } from '../../src/repositories/pg-user.repository.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import { ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

async function createAdminToken(pool: ReturnType<typeof getTestPool>) {
  const userRepo = new PgUserRepository(pool);
  const user = await userRepo.create({
    email: `stadium-admin-${Date.now()}@example.com`,
    name: 'Stadium Admin',
    passwordHash: '$2a$04$placeholderhashforintegrationtests000000000000000000',
    role: 'admin',
  });
  return new JwtTokenService(getEnv().JWT_SECRET, '1h').sign({
    sub: user.id,
    email: user.email,
    role: user.role,
  });
}

describe('Interactive Stadium Geometry & DB-Driven Layout API (real PostgreSQL)', () => {
  const pool = getTestPool();
  const app = createApp({ pool });

  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  it('creates a stadium venue with geometry config, validates bounds, allocates seats, and serves full stadium metadata', async () => {
    const adminToken = await createAdminToken(pool);

    // Invalid colorHex rejected (400)
    const vRes = await request(app)
      .post('/api/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Metro Demo Stadium',
        address: '100 Pitch Rd',
        city: 'Mumbai',
        venueType: 'stadium',
        layoutConfig: {
          viewBoxWidth: 1200,
          viewBoxHeight: 840,
          fieldLabel: 'CENTER PITCH',
          fieldShape: 'oval',
          gates: [{ label: 'Gate A', x: 600, y: 12 }],
        },
      });
    expect(vRes.status).toBe(201);
    expect(vRes.body.venue.venueType).toBe('stadium');
    const venueId = vRes.body.venue.id as string;

    const badSec = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Bad Color', colorHex: 'not-a-hex' });
    expect(badSec.status).toBe(400);

    const northSec = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'North Lower',
        standName: 'North Stand',
        tier: 'lower',
        category: 'premium',
        colorHex: '#2563EB',
        sortOrder: 1,
        geometryConfig: { x: 260, y: 120, width: 680, height: 110, standPosition: 'north' },
      });
    expect(northSec.status).toBe(201);
    const northId = northSec.body.section.id as string;

    await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sectionId: northId, rows: ['NL1'], seatsPerRow: 4, seatType: 'premium' });

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'STAD-TEST-01',
        name: 'Derby Cup Final',
        venue: 'Metro Demo Stadium',
        category: 'Sports',
        startsAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
        ticketPrice: 1500,
        seatsAvailable: 4,
      });
    const eventId = evRes.body.event.id as string;

    const allocRes = await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ venueId, currency: 'INR', sectionPrices: [{ sectionId: northId, price: 1800 }] });
    expect(allocRes.status).toBe(200);

    const detailRes = await request(app).get(`/api/events/${eventId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.venueDetails.venueType).toBe('stadium');
    expect(detailRes.body.venueDetails.layoutConfig.fieldLabel).toBe('CENTER PITCH');
    expect(detailRes.body.sections[0].standName).toBe('North Stand');
    expect(detailRes.body.sections[0].geometryConfig.x).toBe(260);

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    expect(seatsRes.status).toBe(200);
    expect(seatsRes.body.seats).toHaveLength(4);
    expect(seatsRes.body.seats[0].standName).toBe('North Stand');
    expect(seatsRes.body.seats[0].sectionCategory).toBe('premium');
  });
});
