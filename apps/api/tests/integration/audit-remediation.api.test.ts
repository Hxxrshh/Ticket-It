import crypto from 'node:crypto';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { PgUserRepository } from '../../src/repositories/pg-user.repository.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import {
  RazorpayPaymentGateway,
  type CreateGatewayOrderInput,
  type CreateGatewayOrderResult,
  type IPaymentGateway,
} from '../../src/services/razorpay.gateway.js';
import { ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

async function createTestUserAndToken(
  pool: ReturnType<typeof getTestPool>,
  input: { email: string; role: 'admin' | 'customer' },
) {
  const userRepo = new PgUserRepository(pool);
  const user = await userRepo.create({
    email: input.email,
    name: input.email.split('@')[0],
    passwordHash: '$2a$04$placeholderhashforintegrationtests000000000000000000',
    role: input.role,
  });
  const tokenService = new JwtTokenService(getEnv().JWT_SECRET, '1h');
  const token = tokenService.sign({ sub: user.id, email: user.email, role: user.role });
  return { user, token };
}

const TEST_KEY_ID = 'rzp_test_sandbox_key';
const TEST_KEY_SECRET = 'rzp_test_sandbox_secret_123456';
const TEST_WEBHOOK_SECRET = 'rzp_test_webhook_secret_123456';

class SandboxTestGateway extends RazorpayPaymentGateway implements IPaymentGateway {
  private orderCounter = 0;

  constructor() {
    super({
      keyId: TEST_KEY_ID,
      keySecret: TEST_KEY_SECRET,
      webhookSecret: TEST_WEBHOOK_SECRET,
    });
  }

  override async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    this.orderCounter += 1;
    return {
      provider: 'razorpay',
      orderId: `order_test_${this.orderCounter}_${Date.now()}`,
      amount: input.amount,
      currency: input.currency.toUpperCase(),
      keyId: TEST_KEY_ID,
    };
  }
}

function signPayment(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function signWebhook(rawBody: string): string {
  return crypto.createHmac('sha256', TEST_WEBHOOK_SECRET).update(rawBody).digest('hex');
}

describe('Critical Audit Remediation Integration Tests (real PostgreSQL)', () => {
  const pool = getTestPool();
  const gateway = new SandboxTestGateway();
  const app = createApp({ pool, paymentGateway: gateway });

  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  async function seedAssignedSeatEvent(currency = 'INR') {
    const { token: adminToken } = await createTestUserAndToken(pool, {
      email: `admin-${Date.now()}@example.com`,
      role: 'admin',
    });

    const venueRes = await request(app)
      .post('/api/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Audit Lyric Hall',
        address: '100 Stage Rd',
        city: 'Mumbai',
        state: 'MH',
        country: 'India',
        timezone: 'Asia/Kolkata',
      });
    const venueId = venueRes.body.venue.id as string;

    const secVipRes = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', sortOrder: 1 });
    const vipId = secVipRes.body.section.id as string;

    const secGoldRes = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Gold', sortOrder: 2 });
    const goldId = secGoldRes.body.section.id as string;

    await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sectionId: vipId, rows: ['A'], seatsPerRow: 2 });

    await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sectionId: goldId, rows: ['B'], seatsPerRow: 2 });

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: `AUD-${Date.now()}`,
        name: 'Audit Symphony',
        venue: 'Audit Lyric Hall',
        category: 'Music',
        startsAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
        ticketPrice: 1200,
        seatsAvailable: 4,
        currency,
      });
    const eventId = evRes.body.event.id as string;

    await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        venueId,
        currency,
        sectionPrices: [
          { sectionId: vipId, price: 2400 },
          { sectionId: goldId, price: 1200 },
        ],
      });

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    return {
      adminToken,
      venueId,
      vipId,
      goldId,
      eventId,
      seats: seatsRes.body.seats as Array<{ id: string; seatLabel: string; price: number }>,
    };
  }

  it('P0-1: rejects legacy quantity booking & manual seat adjustments on assigned-seat events, while preserving general-admission events', async () => {
    const { adminToken, eventId } = await seedAssignedSeatEvent('INR');
    const { token: custToken } = await createTestUserAndToken(pool, {
      email: 'ga-test@example.com',
      role: 'customer',
    });

    // Legacy booking against assigned-seat event is rejected with 409
    const legacyRes = await request(app)
      .post(`/api/events/${eventId}/book`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ tickets: 1 });
    expect(legacyRes.status).toBe(409);
    expect(legacyRes.body.error.code).toBe('ASSIGNED_SEATING_REQUIRED');

    // Admin add-seats & PUT seatsAvailable are rejected on assigned-seat event
    const addRes = await request(app)
      .post(`/api/events/${eventId}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 10 });
    expect(addRes.status).toBe(409);
    expect(addRes.body.error.code).toBe('ASSIGNED_SEATING_MANAGED');

    const updateRes = await request(app)
      .put(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seatsAvailable: 99 });
    expect(updateRes.status).toBe(409);
    expect(updateRes.body.error.code).toBe('ASSIGNED_SEATING_MANAGED');

    // General-admission event still supports legacy quantity booking & add-seats
    const gaEventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'GA-OPEN-01',
        name: 'General Admission Night',
        venue: 'Open Lawn',
        category: 'Festival',
        startsAt: new Date(Date.now() + 48 * 3600_000).toISOString(),
        ticketPrice: 500,
        seatsAvailable: 10,
      });
    const gaId = gaEventRes.body.event.id as string;

    const gaBook = await request(app)
      .post(`/api/events/${gaId}/book`)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ tickets: 3 });
    expect(gaBook.status).toBe(201);
    expect(gaBook.body.booking.tickets).toBe(3);

    const gaAdd = await request(app)
      .post(`/api/events/${gaId}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 5 });
    expect(gaAdd.status).toBe(200);
    expect(gaAdd.body.event.seatsAvailable).toBe(12);
  });

  it('P0-2: completes full Razorpay payment lifecycle (order -> verify, invalid signature, failure + retry, duplicate webhook, post-expiry payment)', async () => {
    const { eventId, seats } = await seedAssignedSeatEvent('INR');
    const { token: custToken } = await createTestUserAndToken(pool, {
      email: 'payer@example.com',
      role: 'customer',
    });

    // Hold 2 seats with different prices (VIP 2400 + Gold 1200 = 3600)
    const holdRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        eventId,
        seatIds: [seats[0].id, seats[2].id],
        idempotencyKey: 'pay-hold-1',
      });
    expect(holdRes.status).toBe(201);
    expect(holdRes.body.totalAmount).toBe(3600);
    const bookingId = holdRes.body.bookingId as string;

    // 1. Create server-side payment order
    const orderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId, idempotencyKey: 'ord-key-1' });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.orderId as string;
    expect(orderRes.body.order.amount).toBe(3600);
    expect(orderRes.body.order.currency).toBe('INR');

    // 2. Invalid payment signature is rejected (400) and booking stays pending_payment
    const badVerify = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId,
        orderId,
        paymentId: 'pay_bad_1',
        signature: 'deadbeef'.repeat(8),
      });
    expect(badVerify.status).toBe(400);
    expect(badVerify.body.error.code).toBe('INVALID_PAYMENT_SIGNATURE');

    // 3. Payment failure webhook records failure without releasing active hold (allows retry)
    const failPayload = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: { id: 'pay_fail_1', order_id: orderId, error_description: 'Bank declined' },
        },
      },
    });
    const failWebhook = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', signWebhook(failPayload))
      .set('Content-Type', 'application/json')
      .send(failPayload);
    expect(failWebhook.status).toBe(200);
    expect(failWebhook.body.outcome).toBe('failure_recorded');

    // Retry creates a fresh order while hold is still active
    const retryOrderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId, idempotencyKey: 'ord-key-retry-2' });
    expect(retryOrderRes.status).toBe(201);
    const retryOrderId = retryOrderRes.body.order.orderId as string;
    expect(retryOrderId).not.toBe(orderId);

    // 4. Verified payment confirms booking & seat_reservations
    const paymentId = 'pay_ok_123';
    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId,
        orderId: retryOrderId,
        paymentId,
        signature: signPayment(retryOrderId, paymentId),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.booking.status).toBe('confirmed');

    // 5. Duplicate payment.captured webhook is idempotent and does not corrupt inventory
    const capPayload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: paymentId, order_id: retryOrderId } } },
    });
    const dupWebhook1 = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', signWebhook(capPayload))
      .set('Content-Type', 'application/json')
      .send(capPayload);
    expect(dupWebhook1.status).toBe(200);
    expect(dupWebhook1.body.outcome).toBe('already_confirmed');

    // 6. Payment success after hold expiry NEVER confirms seats; marks refund_pending
    const hold2Res = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        eventId,
        seatIds: [seats[1].id],
        idempotencyKey: 'pay-hold-exp',
      });
    const expBookingId = hold2Res.body.bookingId as string;
    const expOrderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId: expBookingId, idempotencyKey: 'ord-exp-1' });
    const expOrderId = expOrderRes.body.order.orderId as string;

    // Simulate hold expiration in DB
    await pool.query(
      `UPDATE bookings SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1`,
      [expBookingId],
    );

    const latePayId = 'pay_late_999';
    const lateVerify = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId: expBookingId,
        orderId: expOrderId,
        paymentId: latePayId,
        signature: signPayment(expOrderId, latePayId),
      });
    expect(lateVerify.status).toBe(409);
    expect(lateVerify.body.error.code).toBe('HOLD_EXPIRED');

    const dbLate = await pool.query<{ booking_status: string }>(
      'SELECT booking_status FROM bookings WHERE id = $1',
      [expBookingId],
    );
    expect(dbLate.rows[0].booking_status).toBe('refund_pending');

    // Unconfigured Razorpay gateway returns 503 without faking payment
    const unconfiguredApp = createApp({
      pool,
      paymentGateway: new RazorpayPaymentGateway({}),
    });
    const hold3Res = await request(unconfiguredApp)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        eventId,
        seatIds: [seats[3].id],
        idempotencyKey: 'pay-hold-unconf',
      });
    const unconfOrder = await request(unconfiguredApp)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId: hold3Res.body.bookingId });
    expect(unconfOrder.status).toBe(503);
    expect(unconfOrder.body.error.code).toBe('PAYMENT_PROVIDER_NOT_CONFIGURED');
  });

  it('P1-3: prevents cancellation inventory inflation on expired holds, repeated cancellation, and concurrent cancellation', async () => {
    const { eventId, seats } = await seedAssignedSeatEvent('INR');
    const { token: custToken } = await createTestUserAndToken(pool, {
      email: 'cancel-audit@example.com',
      role: 'customer',
    });

    // Hold 1 seat -> expire it -> cancelling expired hold must fail (409) and NOT inflate seats_available above 4
    const holdRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ eventId, seatIds: [seats[0].id], idempotencyKey: 'exp-cancel-1' });
    const expId = holdRes.body.bookingId as string;

    await pool.query(
      `UPDATE bookings SET expires_at = NOW() - INTERVAL '2 minutes' WHERE id = $1`,
      [expId],
    );
    const cancelExp = await request(app)
      .post(`/api/bookings/${expId}/cancel`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(cancelExp.status).toBe(409);
    expect(cancelExp.body.error.code).toBe('BOOKING_EXPIRED');

    // Trigger expiry cleanup via GET /bookings/me and verify seatsAvailable === 4 (never 5!)
    await request(app).get('/api/bookings/me').set('Authorization', `Bearer ${custToken}`);
    const detailAfterExp = await request(app).get(`/api/events/${eventId}`);
    expect(detailAfterExp.body.event.seatsAvailable).toBe(4);

    // Hold & confirm 2 seats -> concurrent cancellation restores seats to 4 exactly once
    const hold2 = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ eventId, seatIds: [seats[0].id, seats[1].id], idempotencyKey: 'conc-cancel-1' });
    const bId = hold2.body.bookingId as string;
    const ord = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId: bId });
    const ordId = ord.body.order.orderId as string;
    await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId: bId,
        orderId: ordId,
        paymentId: 'pay_conc_1',
        signature: signPayment(ordId, 'pay_conc_1'),
      });

    const cancelAttempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/bookings/${bId}/cancel`)
          .set('Authorization', `Bearer ${custToken}`),
      ),
    );
    const succeeded = cancelAttempts.filter((r) => r.status === 200);
    const rejected = cancelAttempts.filter((r) => r.status === 409);
    expect(succeeded).toHaveLength(1);
    expect(rejected).toHaveLength(4);

    // Repeated sequential cancel also returns 409 ALREADY_CANCELLED
    const repeat = await request(app)
      .post(`/api/bookings/${bId}/cancel`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(repeat.status).toBe(409);
    expect(repeat.body.error.code).toBe('ALREADY_CANCELLED');

    const detailAfterCancel = await request(app).get(`/api/events/${eventId}`);
    expect(detailAfterCancel.body.event.seatsAvailable).toBe(4);
  });

  it('P1-4 & P1-5 & Idempotency: enforces single currency allocation, filters past events from search, and handles concurrent idempotency replay', async () => {
    const { adminToken, venueId, vipId, goldId, eventId, seats } =
      await seedAssignedSeatEvent('USD');

    // Mixed-currency seat allocation rejected (400 CURRENCY_MISMATCH)
    const mixedRes = await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        venueId,
        currency: 'USD',
        sectionPrices: [
          { sectionId: vipId, price: 120, currency: 'USD' },
          { sectionId: goldId, price: 80, currency: 'INR' },
        ],
      });
    expect(mixedRes.status).toBe(400);
    expect(mixedRes.body.error.code).toBe('CURRENCY_MISMATCH');

    // Past event search: excluded by default, included only when includePast=true
    const pastRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'PAST-SEARCH-1',
        name: 'Yesterday Encore',
        venue: 'Old Theater',
        category: 'Theatre',
        startsAt: new Date(Date.now() - 24 * 3600_000).toISOString(),
        ticketPrice: 50,
        seatsAvailable: 10,
      });
    expect(pastRes.status).toBe(201);

    const searchDefault = await request(app)
      .get('/api/events/search')
      .query({ name: 'Yesterday Encore' });
    expect(searchDefault.status).toBe(200);
    expect(searchDefault.body.events).toHaveLength(0);

    const searchWithPast = await request(app)
      .get('/api/events/search')
      .query({ name: 'Yesterday Encore', includePast: 'true' });
    expect(searchWithPast.status).toBe(200);
    expect(searchWithPast.body.events).toHaveLength(1);

    // Concurrent idempotency replay: 6 simultaneous requests with SAME key all return 201 and SAME bookingId
    const { token: custToken } = await createTestUserAndToken(pool, {
      email: 'idem-race@example.com',
      role: 'customer',
    });
    const idemResponses = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(app)
          .post('/api/bookings/holds')
          .set('Authorization', `Bearer ${custToken}`)
          .send({
            eventId,
            seatIds: [seats[0].id],
            idempotencyKey: 'concurrent-same-key-99',
          }),
      ),
    );
    expect(idemResponses.every((r) => r.status === 201)).toBe(true);
    const uniqueBookingIds = new Set(idemResponses.map((r) => r.body.bookingId));
    expect(uniqueBookingIds.size).toBe(1);
    expect(idemResponses[0].body.currency).toBe('USD');
  });
});
