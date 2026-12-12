import type { Pool as PgPool } from 'pg';
import { withTransaction } from '../db/pool.js';

export type NotificationType =
  | 'BOOKING_CONFIRMED'
  | 'PAYMENT_FAILED'
  | 'TICKET_GENERATED'
  | 'BOOKING_CANCELLED'
  | 'REFUND_PROCESSED'
  | 'EVENT_REMINDER';

export type EmailJobType =
  | 'BOOKING_CONFIRMATION'
  | 'TICKET_DELIVERY'
  | 'PAYMENT_FAILURE'
  | 'BOOKING_CANCELLATION';

export type EmailJobStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedBookingId: string | null;
  isRead: boolean;
  createdAt: Date;
  readAt: Date | null;
}

export interface EmailJobRecord {
  id: string;
  userId: string | null;
  bookingId: string | null;
  recipientEmail: string;
  emailType: EmailJobType;
  subject: string;
  payload: Record<string, unknown>;
  status: EmailJobStatus;
  transportMode: 'smtp' | 'local_capture';
  idempotencyKey: string | null;
  retryCount: number;
  maxRetries: number;
  nextRetryAt: Date;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BookingNotificationContext {
  bookingId: string;
  userId: string;
  userEmail: string;
  userName: string | null;
  bookingStatus: string;
  ticketsCount: number;
  totalAmount: number;
  currency: string;
  expiresAt: Date | null;
  paymentReference: string | null;
  eventId: string;
  eventName: string;
  eventVenue: string;
  eventStartsAt: Date;
  paymentStatus: string | null;
  paymentFailureReason: string | null;
  seats: Array<{
    sectionName: string | null;
    rowLabel: string | null;
    seatNumber: number | null;
    seatLabel: string | null;
    price: number;
    currency: string;
  }>;
  tickets: Array<{
    id: string;
    ticketCode: string;
    sectionName: string | null;
    rowLabel: string | null;
    seatNumber: number | null;
    seatLabel: string | null;
    status: string;
  }>;
}

interface NotificationRow {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: NotificationType;
  related_booking_id: string | null;
  is_read: boolean;
  created_at: Date;
  read_at: Date | null;
}

interface EmailJobRow {
  id: string;
  user_id: string | null;
  booking_id: string | null;
  recipient_email: string;
  email_type: EmailJobType;
  subject: string;
  payload: Record<string, unknown>;
  status: EmailJobStatus;
  transport_mode: 'smtp' | 'local_capture';
  idempotency_key: string | null;
  retry_count: number;
  max_retries: number;
  next_retry_at: Date;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

function mapNotificationRow(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    message: row.message,
    type: row.type,
    relatedBookingId: row.related_booking_id,
    isRead: row.is_read,
    createdAt: new Date(row.created_at),
    readAt: row.read_at ? new Date(row.read_at) : null,
  };
}

function mapEmailJobRow(row: EmailJobRow): EmailJobRecord {
  return {
    id: row.id,
    userId: row.user_id,
    bookingId: row.booking_id,
    recipientEmail: row.recipient_email,
    emailType: row.email_type,
    subject: row.subject,
    payload: row.payload ?? {},
    status: row.status,
    transportMode: row.transport_mode,
    idempotencyKey: row.idempotency_key,
    retryCount: Number(row.retry_count),
    maxRetries: Number(row.max_retries),
    nextRetryAt: new Date(row.next_retry_at),
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    sentAt: row.sent_at ? new Date(row.sent_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

export class PgNotificationRepository {
  constructor(private readonly pool: PgPool) {}

  async getBookingNotificationContext(
    bookingId: string,
  ): Promise<BookingNotificationContext | null> {
    const bookingRes = await this.pool.query<{
      booking_id: string;
      user_id: string;
      user_email: string;
      user_name: string | null;
      booking_status: string;
      tickets_count: number;
      total_amount: string | number;
      currency: string;
      expires_at: Date | null;
      payment_reference: string | null;
      event_id: string;
      event_name: string;
      event_venue: string;
      event_starts_at: Date;
      payment_status: string | null;
      payment_failure_reason: string | null;
    }>(
      `SELECT
         b.id AS booking_id,
         b.user_id,
         u.email AS user_email,
         u.name AS user_name,
         COALESCE(b.booking_status, b.status) AS booking_status,
         b.tickets AS tickets_count,
         COALESCE(b.total_amount, b.total_price) AS total_amount,
         COALESCE(b.currency, e.currency, 'INR') AS currency,
         b.expires_at,
         b.payment_reference,
         e.id AS event_id,
         e.name AS event_name,
         e.venue AS event_venue,
         e.starts_at AS event_starts_at,
         po.status AS payment_status,
         po.failure_reason AS payment_failure_reason
       FROM bookings b
       JOIN users u ON u.id = b.user_id
       JOIN events e ON e.id = b.event_id
       LEFT JOIN LATERAL (
         SELECT status, failure_reason
         FROM payment_orders
         WHERE booking_id = b.id
         ORDER BY created_at DESC
         LIMIT 1
       ) po ON TRUE
       WHERE b.id = $1`,
      [bookingId],
    );

    const row = bookingRes.rows[0];
    if (!row) return null;

    const seatsRes = await this.pool.query<{
      section_name: string | null;
      row_label: string | null;
      seat_number: number | null;
      seat_label: string | null;
      price: string | number;
      currency: string;
    }>(
      `SELECT
         es.section_name_snapshot AS section_name,
         es.row_label_snapshot AS row_label,
         es.seat_number_snapshot AS seat_number,
         es.seat_label_snapshot AS seat_label,
         es.price,
         es.currency
       FROM seat_reservations sr
       JOIN event_seats es ON es.id = sr.event_seat_id
       WHERE sr.booking_id = $1
       ORDER BY es.section_name_snapshot, es.row_label_snapshot, es.seat_number_snapshot`,
      [bookingId],
    );

    const ticketsRes = await this.pool.query<{
      id: string;
      ticket_code: string;
      section_name: string | null;
      row_label: string | null;
      seat_number: number | null;
      seat_label: string | null;
      status: string;
    }>(
      `SELECT id, ticket_code, section_name, row_label, seat_number, seat_label, status
       FROM tickets
       WHERE booking_id = $1
       ORDER BY issued_at ASC, ticket_code ASC`,
      [bookingId],
    );

    return {
      bookingId: row.booking_id,
      userId: row.user_id,
      userEmail: row.user_email,
      userName: row.user_name,
      bookingStatus: row.booking_status,
      ticketsCount: Number(row.tickets_count),
      totalAmount: Number(row.total_amount),
      currency: row.currency,
      expiresAt: row.expires_at ? new Date(row.expires_at) : null,
      paymentReference: row.payment_reference,
      eventId: row.event_id,
      eventName: row.event_name,
      eventVenue: row.event_venue,
      eventStartsAt: new Date(row.event_starts_at),
      paymentStatus: row.payment_status,
      paymentFailureReason: row.payment_failure_reason,
      seats: seatsRes.rows.map((s) => ({
        sectionName: s.section_name,
        rowLabel: s.row_label,
        seatNumber: s.seat_number !== null ? Number(s.seat_number) : null,
        seatLabel: s.seat_label,
        price: Number(s.price),
        currency: s.currency,
      })),
      tickets: ticketsRes.rows.map((t) => ({
        id: t.id,
        ticketCode: t.ticket_code,
        sectionName: t.section_name,
        rowLabel: t.row_label,
        seatNumber: t.seat_number !== null ? Number(t.seat_number) : null,
        seatLabel: t.seat_label,
        status: t.status,
      })),
    };
  }

  async recordOutboxEvent(input: {
    notification?: {
      userId: string;
      title: string;
      message: string;
      type: NotificationType;
      relatedBookingId?: string | null;
      idempotencyKey: string;
    };
    emailJob?: {
      userId?: string | null;
      bookingId?: string | null;
      recipientEmail: string;
      emailType: EmailJobType;
      subject: string;
      payload: Record<string, unknown>;
      idempotencyKey: string;
      maxRetries?: number;
    };
  }): Promise<{ notificationCreated: boolean; emailJobCreated: boolean; emailJobId: string | null }> {
    return withTransaction(this.pool, async (client) => {
      let notificationCreated = false;
      let emailJobCreated = false;
      let emailJobId: string | null = null;

      if (input.notification) {
        const res = await client.query<{ id: string }>(
          `INSERT INTO notifications (
             user_id, title, message, type, related_booking_id, idempotency_key
           )
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL
           DO NOTHING
           RETURNING id`,
          [
            input.notification.userId,
            input.notification.title,
            input.notification.message,
            input.notification.type,
            input.notification.relatedBookingId ?? null,
            input.notification.idempotencyKey,
          ],
        );
        notificationCreated = res.rows.length > 0;
      }

      if (input.emailJob) {
        const res = await client.query<{ id: string }>(
          `INSERT INTO email_jobs (
             user_id, booking_id, recipient_email, email_type, subject, payload, idempotency_key, max_retries
           )
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)
           ON CONFLICT (idempotency_key) WHERE idempotency_key IS NOT NULL
           DO NOTHING
           RETURNING id`,
          [
            input.emailJob.userId ?? null,
            input.emailJob.bookingId ?? null,
            input.emailJob.recipientEmail,
            input.emailJob.emailType,
            input.emailJob.subject,
            JSON.stringify(input.emailJob.payload),
            input.emailJob.idempotencyKey,
            input.emailJob.maxRetries ?? 3,
          ],
        );
        emailJobCreated = res.rows.length > 0;
        emailJobId = res.rows[0]?.id ?? null;
      }

      return { notificationCreated, emailJobCreated, emailJobId };
    });
  }

  async listForUser(input: {
    userId: string;
    unreadOnly?: boolean;
    limit: number;
    offset: number;
  }): Promise<{ notifications: NotificationRecord[]; total: number; unreadCount: number }> {
    const whereClause = input.unreadOnly
      ? 'WHERE user_id = $1 AND is_read = FALSE'
      : 'WHERE user_id = $1';

    const listRes = await this.pool.query<NotificationRow>(
      `SELECT id, user_id, title, message, type, related_booking_id, is_read, created_at, read_at
       FROM notifications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [input.userId, input.limit, input.offset],
    );

    const countsRes = await this.pool.query<{ total: string; unread: string }>(
      `SELECT
         COUNT(*)::text AS total,
         COUNT(*) FILTER (WHERE is_read = FALSE)::text AS unread
       FROM notifications
       WHERE user_id = $1`,
      [input.userId],
    );

    const totalFiltered = input.unreadOnly
      ? Number(countsRes.rows[0]?.unread ?? 0)
      : Number(countsRes.rows[0]?.total ?? 0);

    return {
      notifications: listRes.rows.map(mapNotificationRow),
      total: totalFiltered,
      unreadCount: Number(countsRes.rows[0]?.unread ?? 0),
    };
  }

  async getUnreadCount(userId: string): Promise<number> {
    const res = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM notifications
       WHERE user_id = $1 AND is_read = FALSE`,
      [userId],
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  async markRead(input: { id: string; userId: string }): Promise<NotificationRecord | null> {
    const res = await this.pool.query<NotificationRow>(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND user_id = $2
       RETURNING id, user_id, title, message, type, related_booking_id, is_read, created_at, read_at`,
      [input.id, input.userId],
    );
    return res.rows[0] ? mapNotificationRow(res.rows[0]) : null;
  }

  async markAllRead(userId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = COALESCE(read_at, NOW())
       WHERE user_id = $1 AND is_read = FALSE`,
      [userId],
    );
    return res.rowCount ?? 0;
  }

  async deleteForUser(input: { id: string; userId: string }): Promise<boolean> {
    const res = await this.pool.query(
      `DELETE FROM notifications
       WHERE id = $1 AND user_id = $2`,
      [input.id, input.userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async claimPendingEmailJobs(limit = 10): Promise<EmailJobRecord[]> {
    return withTransaction(this.pool, async (client) => {
      const res = await client.query<EmailJobRow>(
        `WITH next_jobs AS (
           SELECT id
           FROM email_jobs
           WHERE status = 'PENDING'
             AND next_retry_at <= NOW()
           ORDER BY created_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE email_jobs ej
         SET status = 'PROCESSING',
             updated_at = NOW()
         FROM next_jobs
         WHERE ej.id = next_jobs.id
         RETURNING ej.*`,
        [limit],
      );
      return res.rows.map(mapEmailJobRow);
    });
  }

  async markEmailJobSent(input: {
    id: string;
    messageId?: string;
    transportMode: 'smtp' | 'local_capture';
  }): Promise<void> {
    await this.pool.query(
      `UPDATE email_jobs
       SET status = 'SENT',
           transport_mode = $2,
           provider_message_id = $3,
           sent_at = NOW(),
           last_error = CASE WHEN $2 = 'local_capture' THEN 'Captured by local jsonTransport (SMTP_HOST not configured)' ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1`,
      [input.id, input.transportMode, input.messageId ?? null],
    );
  }

  async markEmailJobFailedOrRetry(input: {
    id: string;
    errorMessage: string;
  }): Promise<EmailJobRecord | null> {
    const res = await this.pool.query<EmailJobRow>(
      `UPDATE email_jobs
       SET retry_count = retry_count + 1,
           status = CASE WHEN retry_count + 1 >= max_retries THEN 'FAILED' ELSE 'PENDING' END,
           next_retry_at = CASE
             WHEN retry_count + 1 >= max_retries THEN next_retry_at
             ELSE NOW() + (POWER(2, retry_count) * INTERVAL '30 seconds')
           END,
           last_error = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [input.id, input.errorMessage.slice(0, 1000)],
    );
    return res.rows[0] ? mapEmailJobRow(res.rows[0]) : null;
  }

  async retryEmailJobById(id: string): Promise<EmailJobRecord | null> {
    const res = await this.pool.query<EmailJobRow>(
      `UPDATE email_jobs
       SET status = 'PENDING',
           retry_count = 0,
           next_retry_at = NOW(),
           last_error = NULL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return res.rows[0] ? mapEmailJobRow(res.rows[0]) : null;
  }

  async listEmailJobsForAdmin(input: {
    status?: EmailJobStatus;
    limit: number;
    offset: number;
  }): Promise<{
    jobs: EmailJobRecord[];
    total: number;
    summary: { pending: number; processing: number; sent: number; failed: number };
  }> {
    const whereClause = input.status ? 'WHERE status = $1' : '';
    const params = input.status
      ? [input.status, input.limit, input.offset]
      : [input.limit, input.offset];

    const listRes = await this.pool.query<EmailJobRow>(
      `SELECT *
       FROM email_jobs
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${input.status ? 2 : 1} OFFSET $${input.status ? 3 : 2}`,
      params,
    );

    const summaryRes = await this.pool.query<{
      pending: string;
      processing: string;
      sent: string;
      failed: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'PENDING')::text AS pending,
         COUNT(*) FILTER (WHERE status = 'PROCESSING')::text AS processing,
         COUNT(*) FILTER (WHERE status = 'SENT')::text AS sent,
         COUNT(*) FILTER (WHERE status = 'FAILED')::text AS failed
       FROM email_jobs`,
    );

    const s = summaryRes.rows[0];
    const summary = {
      pending: Number(s?.pending ?? 0),
      processing: Number(s?.processing ?? 0),
      sent: Number(s?.sent ?? 0),
      failed: Number(s?.failed ?? 0),
    };
    const total = input.status
      ? summary[input.status.toLowerCase() as keyof typeof summary]
      : summary.pending + summary.processing + summary.sent + summary.failed;

    return {
      jobs: listRes.rows.map(mapEmailJobRow),
      total,
      summary,
    };
  }

  async createOrganizerInquiry(input: {
    organizerName: string;
    email: string;
    organization?: string | null;
    eventTitle: string;
    estimatedCapacity?: number | null;
    message: string;
  }): Promise<{
    id: string;
    organizerName: string;
    email: string;
    organization: string | null;
    eventTitle: string;
    estimatedCapacity: number | null;
    message: string;
    status: string;
    createdAt: Date;
  }> {
    const res = await this.pool.query<{
      id: string;
      organizer_name: string;
      email: string;
      organization: string | null;
      event_title: string;
      estimated_capacity: number | null;
      message: string;
      status: string;
      created_at: Date;
    }>(
      `INSERT INTO organizer_inquiries (
         organizer_name, email, organization, event_title, estimated_capacity, message
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        input.organizerName,
        input.email,
        input.organization ?? null,
        input.eventTitle,
        input.estimatedCapacity ?? null,
        input.message,
      ],
    );
    const r = res.rows[0];
    return {
      id: r.id,
      organizerName: r.organizer_name,
      email: r.email,
      organization: r.organization,
      eventTitle: r.event_title,
      estimatedCapacity: r.estimated_capacity !== null ? Number(r.estimated_capacity) : null,
      message: r.message,
      status: r.status,
      createdAt: new Date(r.created_at),
    };
  }

  async listOrganizerInquiries(limit = 50): Promise<
    Array<{
      id: string;
      organizerName: string;
      email: string;
      organization: string | null;
      eventTitle: string;
      estimatedCapacity: number | null;
      message: string;
      status: string;
      createdAt: Date;
    }>
  > {
    const res = await this.pool.query<{
      id: string;
      organizer_name: string;
      email: string;
      organization: string | null;
      event_title: string;
      estimated_capacity: number | null;
      message: string;
      status: string;
      created_at: Date;
    }>(
      `SELECT * FROM organizer_inquiries
       ORDER BY created_at DESC
       LIMIT $1`,
      [limit],
    );
    return res.rows.map((r) => ({
      id: r.id,
      organizerName: r.organizer_name,
      email: r.email,
      organization: r.organization,
      eventTitle: r.event_title,
      estimatedCapacity: r.estimated_capacity !== null ? Number(r.estimated_capacity) : null,
      message: r.message,
      status: r.status,
      createdAt: new Date(r.created_at),
    }));
  }
}
