import crypto from 'node:crypto';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { PgUserRepository } from '../../src/repositories/pg-user.repository.js';
import type { IEmailService } from '../../src/services/email.service.js';
import {
  RazorpayPaymentGateway,
  type CreateGatewayOrderInput,
  type CreateGatewayOrderResult,
  type IPaymentGateway,
} from '../../src/services/razorpay.gateway.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import { ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

const TEST_KEY_ID = 'rzp_test_tkt_key';
const TEST_KEY_SECRET = 'rzp_test_tkt_secret_123456';
const TEST_WEBHOOK_SECRET = 'rzp_test_tkt_webhook_123456';

class TestGateway extends RazorpayPaymentGateway implements IPaymentGateway {
  private counter = 0;
  constructor() {
    super({
      keyId: TEST_KEY_ID,
      keySecret: TEST_KEY_SECRET,
      webhookSecret: TEST_WEBHOOK_SECRET,
    });
  }
  override async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    this.counter += 1;
    return {
      provider: 'razorpay',
      orderId: `order_tkt_${this.counter}_${Date.now()}`,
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

async function createUserAndToken(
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

describe('Ticketing, QR Codes, PDF Generation, Check-In & Email (real PostgreSQL)', () => {
  const pool = getTestPool();
  const sendTicketsSpy = vi.fn().mockResolvedValue({ delivered: true, messageId: 'msg-1' });
  const sendCancelledSpy = vi.fn().mockResolvedValue({ delivered: true, messageId: 'msg-2' });
  const emailService: IEmailService = {
    sendBookingTicketsEmail: sendTicketsSpy,
    sendBookingCancelledEmail: sendCancelledSpy,
  };
  const app = createApp({
    pool,
    paymentGateway: new TestGateway(),
    emailService,
  });

  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
    sendTicketsSpy.mockClear();
    sendCancelledSpy.mockClear();
  });

  it('issues QR tickets & PDF on verified Razorpay payment, sends email, enforces QR check-in, and invalidates on cancel', async () => {
    const { token: adminToken } = await createUserAndToken(pool, {
      email: 'tkt-admin@example.com',
      role: 'admin',
    });
    const { token: custToken } = await createUserAndToken(pool, {
      email: 'tkt-buyer@example.com',
      role: 'customer',
    });
    const { token: otherToken } = await createUserAndToken(pool, {
      email: 'tkt-other@example.com',
      role: 'customer',
    });

    // Setup venue + seats + event
    const vRes = await request(app)
      .post('/api/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'QR Arena', address: '10 Gate Rd', city: 'Mumbai' });
    const venueId = vRes.body.venue.id as string;
    const secRes = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', sortOrder: 1 });
    const sectionId = secRes.body.section.id as string;
    await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sectionId, rows: ['A'], seatsPerRow: 2 });

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: 'QR-LIVE-01',
        name: 'QR Symphony Live',
        venue: 'QR Arena',
        category: 'Music',
        startsAt: new Date(Date.now() + 72 * 3600_000).toISOString(),
        ticketPrice: 1500,
        seatsAvailable: 2,
      });
    const eventId = evRes.body.event.id as string;

    await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ venueId, currency: 'INR', sectionPrices: [{ sectionId, price: 1500 }] });

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    const seatIds = (seatsRes.body.seats as Array<{ id: string }>).map((s) => s.id);

    // Hold 2 seats -> fail attempt -> retry -> verify payment
    const holdRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ eventId, seatIds, idempotencyKey: 'qr-hold-1' });
    expect(holdRes.status).toBe(201);
    const bookingId = holdRes.body.bookingId as string;

    const order1 = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId });
    const order1Id = order1.body.order.orderId as string;

    // Report checkout failure via /api/payments/fail -> allows retry
    const failRes = await request(app)
      .post('/api/payments/fail')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId, orderId: order1Id, reason: 'Card declined' });
    expect(failRes.status).toBe(200);
    expect(failRes.body.canRetry).toBe(true);

    // Retry order + verify signature
    const order2 = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ bookingId, idempotencyKey: 'qr-retry-2' });
    const order2Id = order2.body.order.orderId as string;

    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        bookingId,
        orderId: order2Id,
        paymentId: 'pay_tkt_ok',
        signature: signPayment(order2Id, 'pay_tkt_ok'),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.booking.status).toBe('confirmed');

    await app.locals.notificationService?.processPendingEmailJobs(10);

    // Verify email with 2 PDF attachments was sent
    expect(sendTicketsSpy).toHaveBeenCalledTimes(1);
    expect(sendTicketsSpy.mock.calls[0][0].pdfAttachments).toHaveLength(2);

    // Customer lists My Tickets -> 2 issued tickets with QR data URL
    const myTicketsRes = await request(app)
      .get('/api/tickets/me')
      .set('Authorization', `Bearer ${custToken}`);
    expect(myTicketsRes.status).toBe(200);
    expect(myTicketsRes.body.tickets).toHaveLength(2);
    const [t1, t2] = myTicketsRes.body.tickets as Array<{
      id: string;
      ticketCode: string;
      qrToken: string;
      qrDataUrl: string;
      status: string;
    }>;
    expect(t1.qrToken).toMatch(/^TKT1\./);
    expect(t1.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    // Download PDF ticket -> real %PDF-1. bytes, 403 for other user
    const otherPdf = await request(app)
      .get(`/api/tickets/${t1.id}/pdf`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(otherPdf.status).toBe(403);

    const pdfRes = await request(app)
      .get(`/api/tickets/${t1.id}/pdf`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).toString('utf8', 0, 5)).toBe('%PDF-');

    // Non-admin cannot scan QR
    const custScan = await request(app)
      .post('/api/admin/tickets/scan')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ qrToken: t1.qrToken });
    expect(custScan.status).toBe(403);

    // Tampered QR token is rejected (400 INVALID_QR_TOKEN)
    const badScan = await request(app)
      .post('/api/admin/tickets/scan')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ qrToken: `${t1.qrToken.slice(0, -4)}0000` });
    expect(badScan.status).toBe(400);
    expect(badScan.body.error.code).toBe('INVALID_QR_TOKEN');

    // Valid QR scan checks in ticket 1; second scan rejects 409 ALREADY_CHECKED_IN
    const okScan = await request(app)
      .post('/api/admin/tickets/scan')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ qrToken: t1.qrToken, eventId });
    expect(okScan.status).toBe(200);
    expect(okScan.body.ticket.status).toBe('checked_in');

    const dupScan = await request(app)
      .post('/api/admin/tickets/scan')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ qrToken: t1.qrToken, eventId });
    expect(dupScan.status).toBe(409);
    expect(dupScan.body.error.code).toBe('ALREADY_CHECKED_IN');

    // Cancel booking -> remaining ticket 2 is cancelled & rejected at gate + cancellation email sent
    const cancelRes = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${custToken}`);
    expect(cancelRes.status).toBe(200);
    await app.locals.notificationService?.processPendingEmailJobs(10);
    expect(sendCancelledSpy).toHaveBeenCalledTimes(1);

    const cancelledScan = await request(app)
      .post('/api/admin/tickets/scan')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ticketCode: t2.ticketCode });
    expect(cancelledScan.status).toBe(409);
    expect(cancelledScan.body.error.code).toBe('TICKET_CANCELLED');

    const summaryRes = await request(app)
      .get(`/api/admin/events/${eventId}/check-ins`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.checkedIn).toBe(1);
    expect(summaryRes.body.cancelled).toBe(1);
  });
});
