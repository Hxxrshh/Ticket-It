import { NotFoundError } from '../domain/errors.js';
import type {
  EmailJobRecord,
  EmailJobStatus,
  NotificationRecord,
  NotificationType,
  PgNotificationRepository,
} from '../repositories/pg-notification.repository.js';
import type { PgTicketRepository } from '../repositories/pg-ticket.repository.js';
import {
  buildSafeAppUrl,
  type BookingCancellationEmailPayload,
  type BookingConfirmationEmailPayload,
  type EmailPdfAttachment,
  type IEmailService,
  type PaymentFailureEmailPayload,
  type TicketDeliveryEmailPayload,
} from './email/email.service.js';
import { generateTicketPdfBuffer } from './ticket-assets.service.js';

export interface NotificationDto {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedBookingId: string | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export interface EmailJobDto {
  id: string;
  userId: string | null;
  bookingId: string | null;
  recipientEmail: string;
  emailType: string;
  subject: string;
  status: EmailJobStatus;
  transportMode: 'smtp' | 'local_capture';
  retryCount: number;
  maxRetries: number;
  nextRetryAt: string;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

function toNotificationDto(record: NotificationRecord): NotificationDto {
  return {
    id: record.id,
    userId: record.userId,
    title: record.title,
    message: record.message,
    type: record.type,
    relatedBookingId: record.relatedBookingId,
    isRead: record.isRead,
    createdAt: record.createdAt.toISOString(),
    readAt: record.readAt ? record.readAt.toISOString() : null,
  };
}

function toEmailJobDto(record: EmailJobRecord): EmailJobDto {
  return {
    id: record.id,
    userId: record.userId,
    bookingId: record.bookingId,
    recipientEmail: record.recipientEmail,
    emailType: record.emailType,
    subject: record.subject,
    status: record.status,
    transportMode: record.transportMode,
    retryCount: record.retryCount,
    maxRetries: record.maxRetries,
    nextRetryAt: record.nextRetryAt.toISOString(),
    lastError: record.lastError,
    providerMessageId: record.providerMessageId,
    sentAt: record.sentAt ? record.sentAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export class NotificationService {
  private workerTimer: ReturnType<typeof setInterval> | null = null;
  private activeRunPromise: Promise<{
    processed: number;
    sent: number;
    retriedOrFailed: number;
  }> | null = null;

  constructor(
    private readonly notificationRepository: PgNotificationRepository,
    private readonly emailService: IEmailService,
    private readonly ticketRepository: PgTicketRepository,
    private readonly appBaseUrl = 'http://localhost:5174',
  ) {}

  async listMyNotifications(input: {
    userId: string;
    unreadOnly?: boolean;
    page: number;
    pageSize: number;
  }): Promise<{
    notifications: NotificationDto[];
    unreadCount: number;
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }> {
    const offset = (input.page - 1) * input.pageSize;
    const res = await this.notificationRepository.listForUser({
      userId: input.userId,
      unreadOnly: input.unreadOnly,
      limit: input.pageSize,
      offset,
    });

    return {
      notifications: res.notifications.map(toNotificationDto),
      unreadCount: res.unreadCount,
      pagination: {
        page: input.page,
        pageSize: input.pageSize,
        total: res.total,
        totalPages: res.total > 0 ? Math.ceil(res.total / input.pageSize) : 0,
      },
    };
  }

  async getUnreadCount(userId: string): Promise<{ unreadCount: number }> {
    const unreadCount = await this.notificationRepository.getUnreadCount(userId);
    return { unreadCount };
  }

  async markRead(input: { id: string; userId: string }): Promise<{ notification: NotificationDto }> {
    const updated = await this.notificationRepository.markRead(input);
    if (!updated) {
      throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }
    return { notification: toNotificationDto(updated) };
  }

  async markAllRead(userId: string): Promise<{ updatedCount: number }> {
    const updatedCount = await this.notificationRepository.markAllRead(userId);
    return { updatedCount };
  }

  async deleteNotification(input: { id: string; userId: string }): Promise<void> {
    const deleted = await this.notificationRepository.deleteForUser(input);
    if (!deleted) {
      throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
    }
  }

  async listEmailJobsForAdmin(input: {
    status?: EmailJobStatus;
    page: number;
    pageSize: number;
  }): Promise<{
    jobs: EmailJobDto[];
    summary: { pending: number; processing: number; sent: number; failed: number };
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }> {
    const offset = (input.page - 1) * input.pageSize;
    const res = await this.notificationRepository.listEmailJobsForAdmin({
      status: input.status,
      limit: input.pageSize,
      offset,
    });
    return {
      jobs: res.jobs.map(toEmailJobDto),
      summary: res.summary,
      pagination: {
        page: input.page,
        pageSize: input.pageSize,
        total: res.total,
        totalPages: res.total > 0 ? Math.ceil(res.total / input.pageSize) : 0,
      },
    };
  }

  async retryEmailJob(id: string): Promise<{ job: EmailJobDto }> {
    const job = await this.notificationRepository.retryEmailJobById(id);
    if (!job) {
      throw new NotFoundError('Email job not found', 'EMAIL_JOB_NOT_FOUND');
    }
    await this.flushOrNudgeWorker();
    return { job: toEmailJobDto(job) };
  }

  async submitOrganizerInquiry(input: {
    organizerName: string;
    email: string;
    organization?: string;
    eventTitle: string;
    estimatedCapacity?: number;
    message: string;
  }) {
    const inquiry = await this.notificationRepository.createOrganizerInquiry(input);
    return {
      inquiry: {
        ...inquiry,
        createdAt: inquiry.createdAt.toISOString(),
      },
    };
  }

  async listOrganizerInquiries() {
    const rows = await this.notificationRepository.listOrganizerInquiries(50);
    return {
      inquiries: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  async onBookingConfirmed(bookingId: string): Promise<void> {
    const ctx = await this.notificationRepository.getBookingNotificationContext(bookingId);
    if (!ctx) return;

    // Never send booking confirmation unless booking is actually confirmed
    if (ctx.bookingStatus !== 'confirmed') {
      return;
    }

    const seatSummary =
      ctx.seats.length > 0
        ? ctx.seats
            .map(
              (s) =>
                `${s.sectionName || 'Section'} ${s.seatLabel || (s.seatNumber ? `#${s.seatNumber}` : '')}`.trim(),
            )
            .join(', ')
        : `${ctx.ticketsCount} General Admission ticket(s)`;

    const emailPayload: Omit<BookingConfirmationEmailPayload, 'pdfAttachments'> = {
      to: ctx.userEmail,
      customerName: ctx.userName,
      bookingId: ctx.bookingId,
      eventName: ctx.eventName,
      startsAt: ctx.eventStartsAt.toISOString(),
      venue: ctx.eventVenue,
      seats: ctx.seats,
      ticketCount: ctx.tickets.length > 0 ? ctx.tickets.length : ctx.ticketsCount,
      totalAmount: ctx.totalAmount,
      currency: ctx.currency,
      paymentStatus: ctx.paymentStatus ?? 'paid',
      paymentReference: ctx.paymentReference,
      bookingStatus: ctx.bookingStatus,
      ticketCodes: ctx.tickets.map((t) => t.ticketCode),
      ticketDownloadUrls: ctx.tickets.map((t) => ({
        ticketCode: t.ticketCode,
        url: buildSafeAppUrl(this.appBaseUrl, `/api/tickets/${t.id}/pdf`),
      })),
      appBaseUrl: this.appBaseUrl,
    };

    await this.notificationRepository.recordOutboxEvent({
      notification: {
        userId: ctx.userId,
        title: `Booking confirmed: ${ctx.eventName}`,
        message: `Your booking for ${ctx.eventName} (${seatSummary}) is confirmed and your digital tickets are ready.`,
        type: 'BOOKING_CONFIRMED',
        relatedBookingId: ctx.bookingId,
        idempotencyKey: `booking_confirmed:${ctx.bookingId}`,
      },
      emailJob: {
        userId: ctx.userId,
        bookingId: ctx.bookingId,
        recipientEmail: ctx.userEmail,
        emailType: 'BOOKING_CONFIRMATION',
        subject: 'Your Ticket-It booking is confirmed!',
        payload: emailPayload as unknown as Record<string, unknown>,
        idempotencyKey: `email_booking_confirmed:${ctx.bookingId}`,
      },
    });

    await this.flushOrNudgeWorker();
  }

  async onPaymentFailed(input: {
    bookingId: string;
    orderId?: string;
    reason: string;
  }): Promise<void> {
    const ctx = await this.notificationRepository.getBookingNotificationContext(input.bookingId);
    if (!ctx) return;
    if (ctx.bookingStatus === 'confirmed') return;

    const canRetry =
      ctx.bookingStatus === 'pending_payment' &&
      (!ctx.expiresAt || ctx.expiresAt.getTime() > Date.now());

    const retryUrl = canRetry
      ? buildSafeAppUrl(this.appBaseUrl, '/my-bookings')
      : buildSafeAppUrl(this.appBaseUrl, `/events/${ctx.eventId}`);

    const emailPayload: PaymentFailureEmailPayload = {
      to: ctx.userEmail,
      customerName: ctx.userName,
      bookingId: ctx.bookingId,
      eventName: ctx.eventName,
      startsAt: ctx.eventStartsAt.toISOString(),
      venue: ctx.eventVenue,
      paymentStatus: ctx.paymentStatus ?? 'failed',
      failureReason: input.reason || ctx.paymentFailureReason || 'Payment was not completed',
      canRetry,
      retryUrl,
    };

    const keySuffix = input.orderId ? `${ctx.bookingId}:${input.orderId}` : ctx.bookingId;

    await this.notificationRepository.recordOutboxEvent({
      notification: {
        userId: ctx.userId,
        title: `Payment failed for ${ctx.eventName}`,
        message: canRetry
          ? `Your payment did not go through (${emailPayload.failureReason}). You can retry before your hold expires.`
          : `Your payment failed (${emailPayload.failureReason}) and your seat hold is no longer active.`,
        type: 'PAYMENT_FAILED',
        relatedBookingId: ctx.bookingId,
        idempotencyKey: `payment_failed:${keySuffix}`,
      },
      emailJob: {
        userId: ctx.userId,
        bookingId: ctx.bookingId,
        recipientEmail: ctx.userEmail,
        emailType: 'PAYMENT_FAILURE',
        subject: `Payment failed for your Ticket-It booking (${ctx.eventName})`,
        payload: emailPayload as unknown as Record<string, unknown>,
        idempotencyKey: `email_payment_failed:${keySuffix}`,
      },
    });

    await this.flushOrNudgeWorker();
  }

  async onBookingCancelled(input: { bookingId: string; reason?: string }): Promise<void> {
    const ctx = await this.notificationRepository.getBookingNotificationContext(input.bookingId);
    if (!ctx) return;

    const cancelledSeats =
      ctx.seats.length > 0
        ? ctx.seats.map((s) =>
            `${s.sectionName || 'Section'} ${s.rowLabel ? `Row ${s.rowLabel}` : ''} ${s.seatLabel || ''}`.trim(),
          )
        : [`${ctx.ticketsCount} General Admission ticket(s)`];

    const refundStatus =
      ctx.paymentStatus === 'paid'
        ? 'Refund pending manual/provider confirmation'
        : ctx.paymentStatus === 'refund_pending'
          ? 'Refund pending'
          : 'No payment captured';

    const emailPayload: BookingCancellationEmailPayload = {
      to: ctx.userEmail,
      customerName: ctx.userName,
      bookingId: ctx.bookingId,
      eventName: ctx.eventName,
      startsAt: ctx.eventStartsAt.toISOString(),
      venue: ctx.eventVenue,
      cancelledSeats,
      cancellationReason: input.reason ?? 'Cancelled by customer',
      refundStatus,
      refundNote:
        ctx.paymentStatus === 'paid'
          ? 'Refunds are only marked complete after payment provider confirmation.'
          : undefined,
      appBaseUrl: this.appBaseUrl,
    };

    await this.notificationRepository.recordOutboxEvent({
      notification: {
        userId: ctx.userId,
        title: `Booking cancelled: ${ctx.eventName}`,
        message: `Your booking for ${ctx.eventName} (${cancelledSeats.join(', ')}) has been cancelled.`,
        type: 'BOOKING_CANCELLED',
        relatedBookingId: ctx.bookingId,
        idempotencyKey: `booking_cancelled:${ctx.bookingId}`,
      },
      emailJob: {
        userId: ctx.userId,
        bookingId: ctx.bookingId,
        recipientEmail: ctx.userEmail,
        emailType: 'BOOKING_CANCELLATION',
        subject: `Booking Cancelled: ${ctx.eventName}`,
        payload: emailPayload as unknown as Record<string, unknown>,
        idempotencyKey: `email_booking_cancelled:${ctx.bookingId}`,
      },
    });

    await this.flushOrNudgeWorker();
  }

  async processPendingEmailJobs(limit = 10): Promise<{
    processed: number;
    sent: number;
    retriedOrFailed: number;
  }> {
    if (this.activeRunPromise) {
      return this.activeRunPromise;
    }

    const run = async () => {
      let processed = 0;
      let sent = 0;
      let retriedOrFailed = 0;

      const jobs = await this.notificationRepository.claimPendingEmailJobs(limit);
      for (const job of jobs) {
        processed += 1;
        try {
          const result = await this.dispatchEmailJob(job);
          await this.notificationRepository.markEmailJobSent({
            id: job.id,
            messageId: result.messageId,
            transportMode: result.transportMode,
          });
          sent += 1;
        } catch (err) {
          const errorMessage = err instanceof Error ? err.message : String(err);
          await this.notificationRepository.markEmailJobFailedOrRetry({
            id: job.id,
            errorMessage,
          });
          retriedOrFailed += 1;
        }
      }
      return { processed, sent, retriedOrFailed };
    };

    this.activeRunPromise = run().finally(() => {
      this.activeRunPromise = null;
    });
    return this.activeRunPromise;
  }

  private async dispatchEmailJob(job: EmailJobRecord) {
    if (job.emailType === 'BOOKING_CONFIRMATION') {
      const payload = job.payload as unknown as BookingConfirmationEmailPayload;
      let pdfAttachments: EmailPdfAttachment[] = [];
      if (job.bookingId) {
        const tickets = await this.ticketRepository.listByBookingId(job.bookingId);
        pdfAttachments = await Promise.all(
          tickets.map(async (t) => ({
            filename: `${t.ticketCode}.pdf`,
            content: await generateTicketPdfBuffer({
              ticketCode: t.ticketCode,
              eventName: t.eventName,
              eventCode: t.eventCode,
              venue: t.venue,
              startsAt: t.startsAt.toISOString(),
              sectionName: t.sectionName,
              seatLabel: t.seatLabel,
              holderName: t.holderName,
              holderEmail: t.holderEmail,
              bookingId: t.bookingId,
              qrToken: t.qrToken,
              status: t.status,
            }),
          })),
        );
      }
      if (typeof this.emailService.sendBookingConfirmationEmail === 'function') {
        return this.emailService.sendBookingConfirmationEmail({
          ...payload,
          pdfAttachments,
        });
      }
      const legacy = await this.emailService.sendBookingTicketsEmail({
        to: payload.to,
        holderName: payload.customerName,
        eventName: payload.eventName,
        startsAt: payload.startsAt,
        venue: payload.venue,
        bookingId: payload.bookingId,
        ticketCodes: payload.ticketCodes,
        pdfAttachments,
      });
      return {
        delivered: legacy.delivered,
        transportMode: legacy.delivered ? ('smtp' as const) : ('local_capture' as const),
        messageId: legacy.messageId,
      };
    }

    if (job.emailType === 'TICKET_DELIVERY') {
      const payload = job.payload as unknown as TicketDeliveryEmailPayload;
      return this.emailService.sendTicketDeliveryEmail(payload);
    }

    if (job.emailType === 'PAYMENT_FAILURE') {
      const payload = job.payload as unknown as PaymentFailureEmailPayload;
      return this.emailService.sendPaymentFailureEmail(payload);
    }

    const payload = job.payload as unknown as BookingCancellationEmailPayload;
    if (typeof this.emailService.sendBookingCancellationEmail === 'function') {
      return this.emailService.sendBookingCancellationEmail(payload);
    }
    const legacyCancel = await this.emailService.sendBookingCancelledEmail({
      to: payload.to,
      holderName: payload.customerName,
      eventName: payload.eventName,
      bookingId: payload.bookingId,
    });
    return {
      delivered: legacyCancel.delivered,
      transportMode: legacyCancel.delivered ? ('smtp' as const) : ('local_capture' as const),
      messageId: legacyCancel.messageId,
    };
  }

  startWorker(intervalMs = 5000): void {
    if (this.workerTimer) return;
    this.workerTimer = setInterval(() => {
      void this.processPendingEmailJobs(10).catch((err) => {
        console.error('Email worker tick failed:', err);
      });
    }, intervalMs);
    this.workerTimer.unref?.();
  }

  stopWorker(): void {
    if (this.workerTimer) {
      clearInterval(this.workerTimer);
      this.workerTimer = null;
    }
  }

  nudgeWorker(): void {
    setImmediate(() => {
      void this.processPendingEmailJobs(10).catch(() => {
        // Errors are tracked per-job in email_jobs.last_error
      });
    });
  }

  async flushOrNudgeWorker(): Promise<void> {
    if (process.env.VERCEL === '1' && process.env.NODE_ENV !== 'test') {
      try {
        await this.processPendingEmailJobs(10);
      } catch {
        // Non-blocking: booking remains confirmed and retries stay tracked in email_jobs
      }
      return;
    }
    this.nudgeWorker();
  }
}
