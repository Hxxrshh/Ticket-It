import crypto from 'node:crypto';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { getEnv } from '../../src/config/env.js';
import { PgUserRepository } from '../../src/repositories/pg-user.repository.js';
import type {
  BookingConfirmationEmailPayload,
  IEmailService,
} from '../../src/services/email.service.js';
import type { NotificationService } from '../../src/services/notification.service.js';
import {
  RazorpayPaymentGateway,
  type CreateGatewayOrderInput,
  type CreateGatewayOrderResult,
  type IPaymentGateway,
} from '../../src/services/razorpay.gateway.js';
import { JwtTokenService } from '../../src/services/security.adapters.js';
import { ensureTestSchema, getTestPool, resetTestDb } from '../helpers/test-db.js';

const TEST_KEY_ID = 'rzp_test_notif_key';
const TEST_KEY_SECRET = 'rzp_test_notif_secret_123456';
const TEST_WEBHOOK_SECRET = 'rzp_test_notif_webhook_123456';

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
      orderId: `order_notif_${this.counter}_${Date.now()}`,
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

function makeEmailSpy(options?: { shouldFail?: boolean }): IEmailService {
  let fail = options?.shouldFail ?? false;
  return {
    isSmtpConfigured: () => true,
    sendBookingConfirmationEmail: vi.fn(async () => {
      if (fail) throw new Error('Simulated SMTP connection refused');
      return { delivered: true, transportMode: 'smtp' as const, messageId: 'msg_conf_1' };
    }),
    sendTicketDeliveryEmail: vi.fn(async () => {
      if (fail) throw new Error('Simulated SMTP connection refused');
      return { delivered: true, transportMode: 'smtp' as const, messageId: 'msg_tkt_1' };
    }),
    sendPaymentFailureEmail: vi.fn(async () => {
      if (fail) throw new Error('Simulated SMTP connection refused');
      return { delivered: true, transportMode: 'smtp' as const, messageId: 'msg_fail_1' };
    }),
    sendBookingCancellationEmail: vi.fn(async () => {
      if (fail) throw new Error('Simulated SMTP connection refused');
      return { delivered: true, transportMode: 'smtp' as const, messageId: 'msg_cancel_1' };
    }),
    sendBookingTicketsEmail: vi.fn(async () => ({ delivered: true, messageId: 'legacy_1' })),
    sendBookingCancelledEmail: vi.fn(async () => ({ delivered: true, messageId: 'legacy_c_1' })),
  };
}

describe('Booking Notifications & Email Outbox API', () => {
  const pool = getTestPool();

  beforeAll(async () => {
    await ensureTestSchema();
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  async function seedAssignedEventAndHold(
    app: ReturnType<typeof createApp>,
    adminToken: string,
    customerToken: string,
  ) {
    const venueRes = await request(app)
      .post('/api/admin/venues')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Notification Arena',
        address: '42 Signal Street',
        city: 'Mumbai',
        state: 'MH',
        country: 'IN',
        timezone: 'Asia/Kolkata',
      });
    const venueId = venueRes.body.venue.id as string;

    const secRes = await request(app)
      .post(`/api/admin/venues/${venueId}/sections`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'VIP', sortOrder: 1 });
    const sectionId = secRes.body.section.id as string;

    await request(app)
      .post(`/api/admin/venues/${venueId}/seats/bulk`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ sectionId, rows: ['A'], seatsPerRow: 4 });

    const eventRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        eventCode: `NOTIF-${Date.now()}`,
        name: 'Symphony <Live>',
        venue: 'Notification Arena',
        venueId,
        category: 'Concert',
        status: 'published',
        currency: 'INR',
        startsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
        ticketPrice: 1500,
        seatsAvailable: 4,
      });
    const eventId = eventRes.body.event.id as string;

    await request(app)
      .post(`/api/admin/events/${eventId}/allocate-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        venueId,
        currency: 'INR',
        sectionPrices: [{ sectionId, price: 1500, currency: 'INR' }],
      });

    const seatsRes = await request(app).get(`/api/events/${eventId}/seats`);
    const seatIds = [seatsRes.body.seats[0].id as string, seatsRes.body.seats[1].id as string];

    const holdRes = await request(app)
      .post('/api/bookings/holds')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        eventId,
        seatIds,
        idempotencyKey: `hold-${Date.now()}`,
      });
    expect(holdRes.status).toBe(201);

    const orderRes = await request(app)
      .post('/api/payments/orders')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ bookingId: holdRes.body.bookingId });
    expect(orderRes.status).toBe(201);

    return {
      eventId,
      bookingId: holdRes.body.bookingId as string,
      orderId: orderRes.body.order.orderId as string,
      seatIds,
    };
  }

  it('creates one confirmation notification & email job, prevents duplicates on replay/webhook, and includes event/seat/payment details', async () => {
    const emailSpy = makeEmailSpy();
    const app = createApp({ pool, paymentGateway: new TestGateway(), emailService: emailSpy });
    const notificationService = app.locals.notificationService as NotificationService;

    const { token: adminToken } = await createUserAndToken(pool, {
      email: 'admin@test.com',
      role: 'admin',
    });
    const { token: customerToken } = await createUserAndToken(pool, {
      email: 'buyer@test.com',
      role: 'customer',
    });
    const { token: otherToken } = await createUserAndToken(pool, {
      email: 'other@test.com',
      role: 'customer',
    });

    const { bookingId, orderId } = await seedAssignedEventAndHold(app, adminToken, customerToken);

    const paymentId = 'pay_notif_success_1';
    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingId,
        orderId,
        paymentId,
        signature: signPayment(orderId, paymentId),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.booking.bookingStatus).toBe('confirmed');

    // Duplicate verify + duplicate webhook
    const replayRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingId,
        orderId,
        paymentId,
        signature: signPayment(orderId, paymentId),
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.idempotentReplay).toBe(true);

    const webhookBody = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: paymentId, order_id: orderId } } },
    });
    const webhookRes = await request(app)
      .post('/api/payments/webhook')
      .set('x-razorpay-signature', signWebhook(webhookBody))
      .send(JSON.parse(webhookBody));
    expect(webhookRes.status).toBe(200);

    // Ensure background email worker finishes processing
    await notificationService.processPendingEmailJobs(10);
    expect(emailSpy.sendBookingConfirmationEmail).toHaveBeenCalledTimes(1);

    const sentPayload = (emailSpy.sendBookingConfirmationEmail as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as BookingConfirmationEmailPayload;
    expect(sentPayload.to).toBe('buyer@test.com');
    expect(sentPayload.bookingId).toBe(bookingId);
    expect(sentPayload.eventName).toBe('Symphony <Live>');
    expect(sentPayload.seats.length).toBe(2);
    expect(sentPayload.totalAmount).toBe(3000);
    expect(sentPayload.paymentReference).toBe(paymentId);
    expect(sentPayload.pdfAttachments?.length).toBe(2);

    // Check customer notification list & unread count
    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(notifRes.status).toBe(200);
    expect(notifRes.body.notifications).toHaveLength(1);
    expect(notifRes.body.notifications[0].type).toBe('BOOKING_CONFIRMED');
    expect(notifRes.body.unreadCount).toBe(1);

    const unreadRes = await request(app)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(unreadRes.body.unreadCount).toBe(1);

    const notifId = notifRes.body.notifications[0].id as string;

    // Another customer cannot read, mark-read, or delete this notification
    const otherMark = await request(app)
      .patch(`/api/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(otherMark.status).toBe(404);

    const otherDel = await request(app)
      .delete(`/api/notifications/${notifId}`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(otherDel.status).toBe(404);

    // Ticket PDF requires authorization
    const myTicketsRes = await request(app)
      .get('/api/tickets/me')
      .set('Authorization', `Bearer ${customerToken}`);
    const ticketId = myTicketsRes.body.tickets[0].id as string;

    const unauthPdf = await request(app).get(`/api/tickets/${ticketId}/pdf`);
    expect(unauthPdf.status).toBe(401);

    const otherPdf = await request(app)
      .get(`/api/tickets/${ticketId}/pdf`)
      .set('Authorization', `Bearer ${otherToken}`);
    expect(otherPdf.status).toBe(403);

    const ownerPdf = await request(app)
      .get(`/api/tickets/${ticketId}/pdf`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(ownerPdf.status).toBe(200);
    expect(ownerPdf.headers['content-type']).toContain('application/pdf');

    // Mark as read works
    const markRes = await request(app)
      .patch(`/api/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(markRes.status).toBe(200);
    expect(markRes.body.notification.isRead).toBe(true);

    const unreadAfter = await request(app)
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(unreadAfter.body.unreadCount).toBe(0);
  });

  it('sends payment failure notification without confirming booking, and cancellation notification on cancel', async () => {
    const emailSpy = makeEmailSpy();
    const app = createApp({ pool, paymentGateway: new TestGateway(), emailService: emailSpy });
    const notificationService = app.locals.notificationService as NotificationService;

    const { token: adminToken } = await createUserAndToken(pool, {
      email: 'admin2@test.com',
      role: 'admin',
    });
    const { token: customerToken } = await createUserAndToken(pool, {
      email: 'buyer2@test.com',
      role: 'customer',
    });

    const { bookingId, orderId } = await seedAssignedEventAndHold(app, adminToken, customerToken);

    const failRes = await request(app)
      .post('/api/payments/fail')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingId,
        orderId,
        reason: 'Card declined by issuer',
      });
    expect(failRes.status).toBe(200);
    expect(failRes.body.booking.bookingStatus).toBe('pending_payment');

    await notificationService.processPendingEmailJobs(10);
    expect(emailSpy.sendBookingConfirmationEmail).not.toHaveBeenCalled();
    expect(emailSpy.sendPaymentFailureEmail).toHaveBeenCalledTimes(1);

    // Cancel booking
    const cancelRes = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${customerToken}`);
    expect(cancelRes.status).toBe(200);

    await notificationService.processPendingEmailJobs(10);
    expect(emailSpy.sendBookingCancellationEmail).toHaveBeenCalledTimes(1);

    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${customerToken}`);
    const types = notifRes.body.notifications.map((n: { type: string }) => n.type);
    expect(types).toContain('PAYMENT_FAILED');
    expect(types).toContain('BOOKING_CANCELLED');
    expect(types).not.toContain('BOOKING_CONFIRMED');

    // Mark all read
    const markAll = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${customerToken}`);
    expect(markAll.status).toBe(200);
    expect(markAll.body.updatedCount).toBe(2);
  });

  it('keeps booking confirmed when SMTP fails, retries failed jobs, and respects max_retries limit', async () => {
    const failingEmailSpy = makeEmailSpy({ shouldFail: true });
    const app = createApp({ pool, paymentGateway: new TestGateway(), emailService: failingEmailSpy });
    const notificationService = app.locals.notificationService as NotificationService;

    const { token: adminToken } = await createUserAndToken(pool, {
      email: 'admin3@test.com',
      role: 'admin',
    });
    const { token: customerToken } = await createUserAndToken(pool, {
      email: 'buyer3@test.com',
      role: 'customer',
    });

    const { bookingId, orderId } = await seedAssignedEventAndHold(app, adminToken, customerToken);

    const paymentId = 'pay_smtp_fail_1';
    const verifyRes = await request(app)
      .post('/api/payments/verify')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({
        bookingId,
        orderId,
        paymentId,
        signature: signPayment(orderId, paymentId),
      });

    // Booking must still succeed even if SMTP is down
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.booking.bookingStatus).toBe('confirmed');

    // Attempt 1
    await notificationService.processPendingEmailJobs(10);
    let jobsRes = await request(app)
      .get('/api/admin/email-jobs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jobsRes.status).toBe(200);
    expect(jobsRes.body.jobs[0].status).toBe('PENDING');
    expect(jobsRes.body.jobs[0].retryCount).toBe(1);
    expect(jobsRes.body.jobs[0].lastError).toContain('Simulated SMTP connection refused');

    // Fast-forward next_retry_at for attempts 2 and 3 (max_retries = 3)
    await pool.query(`UPDATE email_jobs SET next_retry_at = NOW() WHERE booking_id = $1`, [
      bookingId,
    ]);
    await notificationService.processPendingEmailJobs(10);

    await pool.query(`UPDATE email_jobs SET next_retry_at = NOW() WHERE booking_id = $1`, [
      bookingId,
    ]);
    await notificationService.processPendingEmailJobs(10);

    jobsRes = await request(app)
      .get('/api/admin/email-jobs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jobsRes.body.jobs[0].status).toBe('FAILED');
    expect(jobsRes.body.jobs[0].retryCount).toBe(3);
    expect(jobsRes.body.summary.failed).toBe(1);

    // Extra worker run must NOT pick up FAILED job beyond max_retries
    const extraRun = await notificationService.processPendingEmailJobs(10);
    expect(extraRun.processed).toBe(0);
  });

  it('persists organizer hosting inquiries via POST /api/organizer-inquiries and exposes them to admin', async () => {
    const app = createApp({ pool, paymentGateway: new TestGateway(), emailService: makeEmailSpy() });
    const { token: adminToken } = await createUserAndToken(pool, {
      email: 'org-admin@test.com',
      role: 'admin',
    });

    const res = await request(app).post('/api/organizer-inquiries').send({
      organizerName: 'Aarav Mehta',
      email: 'aarav@civiclive.com',
      organization: 'Civic Live Co.',
      eventTitle: 'Winter Stadium Concert',
      estimatedCapacity: 1200,
      message: 'Looking to host a 1,200-seat stadium concert in December.',
    });
    expect(res.status).toBe(201);
    expect(res.body.inquiry.status).toBe('new');

    const adminList = await request(app)
      .get('/api/admin/organizer-inquiries')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.inquiries[0].eventTitle).toBe('Winter Stadium Concert');
  });
});
