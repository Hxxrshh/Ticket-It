import crypto from 'node:crypto';
import type { Pool as PgPool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors.js';
import {
  parseQrToken,
  signQrToken,
  verifyQrTokenSignature,
} from '../services/ticket-assets.service.js';

export type TicketStatus = 'issued' | 'checked_in' | 'cancelled';

export interface TicketWithEventRecord {
  id: string;
  ticketCode: string;
  bookingId: string;
  eventId: string;
  userId: string;
  eventSeatId: string | null;
  sectionName: string | null;
  rowLabel: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  holderName: string | null;
  holderEmail: string;
  qrToken: string;
  status: TicketStatus;
  issuedAt: Date;
  checkedInAt: Date | null;
  checkedInBy: string | null;
  cancelledAt: Date | null;
  eventName: string;
  eventCode: string;
  venue: string;
  category: string;
  startsAt: Date;
}

interface JoinedTicketRow {
  id: string;
  ticket_code: string;
  booking_id: string;
  event_id: string;
  user_id: string;
  event_seat_id: string | null;
  section_name: string | null;
  row_label: string | null;
  seat_number: number | null;
  seat_label: string | null;
  holder_name: string | null;
  holder_email: string;
  qr_token: string;
  status: TicketStatus;
  issued_at: Date;
  checked_in_at: Date | null;
  checked_in_by: string | null;
  cancelled_at: Date | null;
  event_name: string;
  event_code: string;
  venue: string;
  category: string;
  starts_at: Date;
}

function mapTicketRow(row: JoinedTicketRow): TicketWithEventRecord {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    bookingId: row.booking_id,
    eventId: row.event_id,
    userId: row.user_id,
    eventSeatId: row.event_seat_id,
    sectionName: row.section_name,
    rowLabel: row.row_label,
    seatNumber: row.seat_number !== null ? Number(row.seat_number) : null,
    seatLabel: row.seat_label,
    holderName: row.holder_name,
    holderEmail: row.holder_email,
    qrToken: row.qr_token,
    status: row.status,
    issuedAt: new Date(row.issued_at),
    checkedInAt: row.checked_in_at ? new Date(row.checked_in_at) : null,
    checkedInBy: row.checked_in_by,
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
    eventName: row.event_name,
    eventCode: row.event_code,
    venue: row.venue,
    category: row.category,
    startsAt: new Date(row.starts_at),
  };
}

const JOINED_TICKET_SELECT = `
  SELECT t.id, t.ticket_code, t.booking_id, t.event_id, t.user_id, t.event_seat_id,
         t.section_name, t.row_label, t.seat_number, t.seat_label,
         t.holder_name, t.holder_email, t.qr_token, t.status,
         t.issued_at, t.checked_in_at, t.checked_in_by, t.cancelled_at,
         e.name AS event_name, e.event_code, e.venue, e.category, e.starts_at
  FROM tickets t
  JOIN events e ON e.id = t.event_id
`;

export class PgTicketRepository {
  constructor(private readonly pool: PgPool) {}

  async issueTicketsForBooking(
    bookingId: string,
    qrSecret: string,
  ): Promise<TicketWithEventRecord[]> {
    return withTransaction(this.pool, async (client) => {
      const bookingRes = await client.query<{
        id: string;
        user_id: string;
        event_id: string;
        tickets: number;
        booking_status: string;
        status: string;
        u_name: string | null;
        u_email: string;
      }>(
        `SELECT b.id, b.user_id, b.event_id, b.tickets, b.booking_status, b.status,
                u.name AS u_name, u.email AS u_email
         FROM bookings b
         JOIN users u ON u.id = b.user_id
         WHERE b.id = $1
         FOR UPDATE OF b`,
        [bookingId],
      );

      if (bookingRes.rows.length === 0) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }
      const b = bookingRes.rows[0];
      if ((b.booking_status ?? b.status) !== 'confirmed') {
        throw new ConflictError(
          'Tickets can only be issued for confirmed bookings',
          'BOOKING_NOT_CONFIRMED',
        );
      }

      // Idempotent replay: return existing issued tickets if already created
      const existingRes = await client.query<JoinedTicketRow>(
        `${JOINED_TICKET_SELECT} WHERE t.booking_id = $1 ORDER BY t.seat_label ASC NULLS LAST, t.issued_at ASC`,
        [bookingId],
      );
      if (existingRes.rows.length > 0) {
        return existingRes.rows.map(mapTicketRow);
      }

      const seatsRes = await client.query<{
        event_seat_id: string;
        section_name_snapshot: string;
        row_label_snapshot: string;
        seat_number_snapshot: number;
        seat_label_snapshot: string;
      }>(
        `SELECT sr.event_seat_id, es.section_name_snapshot, es.row_label_snapshot,
                es.seat_number_snapshot, es.seat_label_snapshot
         FROM seat_reservations sr
         JOIN event_seats es ON es.id = sr.event_seat_id
         WHERE sr.booking_id = $1 AND sr.status = 'confirmed'
         ORDER BY es.section_name_snapshot ASC, es.row_label_snapshot ASC, es.seat_number_snapshot ASC`,
        [bookingId],
      );

      const entries: Array<{
        eventSeatId: string | null;
        sectionName: string | null;
        rowLabel: string | null;
        seatNumber: number | null;
        seatLabel: string | null;
      }> =
        seatsRes.rows.length > 0
          ? seatsRes.rows.map((s) => ({
              eventSeatId: s.event_seat_id,
              sectionName: s.section_name_snapshot,
              rowLabel: s.row_label_snapshot,
              seatNumber: Number(s.seat_number_snapshot),
              seatLabel: s.seat_label_snapshot,
            }))
          : Array.from({ length: Math.max(1, Number(b.tickets)) }, (_, idx) => ({
              eventSeatId: null,
              sectionName: 'General Admission',
              rowLabel: 'GA',
              seatNumber: idx + 1,
              seatLabel: `GA-${idx + 1}`,
            }));

      const values: unknown[] = [];
      const placeholders: string[] = [];

      for (const entry of entries) {
        const ticketId = crypto.randomUUID();
        const ticketCode = `TKT-${ticketId.slice(0, 8).toUpperCase()}`;
        const qrToken = signQrToken(
          { ticketId, bookingId: b.id, eventId: b.event_id },
          qrSecret,
        );
        const base = values.length;
        values.push(
          ticketId,
          ticketCode,
          b.id,
          b.event_id,
          b.user_id,
          entry.eventSeatId,
          entry.sectionName,
          entry.rowLabel,
          entry.seatNumber,
          entry.seatLabel,
          b.u_name,
          b.u_email,
          qrToken,
        );
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, 'issued')`,
        );
      }

      await client.query(
        `INSERT INTO tickets (
           id, ticket_code, booking_id, event_id, user_id, event_seat_id,
           section_name, row_label, seat_number, seat_label,
           holder_name, holder_email, qr_token, status
         )
         VALUES ${placeholders.join(', ')}`,
        values,
      );

      const insertedRes = await client.query<JoinedTicketRow>(
        `${JOINED_TICKET_SELECT} WHERE t.booking_id = $1 ORDER BY t.seat_label ASC NULLS LAST, t.issued_at ASC`,
        [bookingId],
      );
      return insertedRes.rows.map(mapTicketRow);
    });
  }

  async cancelTicketsForBooking(bookingId: string): Promise<number> {
    const res = await this.pool.query(
      `UPDATE tickets
       SET status = 'cancelled', cancelled_at = NOW()
       WHERE booking_id = $1 AND status = 'issued'`,
      [bookingId],
    );
    return res.rowCount ?? 0;
  }

  async listByBookingId(bookingId: string): Promise<TicketWithEventRecord[]> {
    const res = await this.pool.query<JoinedTicketRow>(
      `${JOINED_TICKET_SELECT}
       WHERE t.booking_id = $1
       ORDER BY t.seat_label ASC NULLS LAST, t.issued_at ASC`,
      [bookingId],
    );
    return res.rows.map(mapTicketRow);
  }

  async listByUserId(userId: string): Promise<TicketWithEventRecord[]> {
    const res = await this.pool.query<JoinedTicketRow>(
      `${JOINED_TICKET_SELECT}
       WHERE t.user_id = $1
       ORDER BY t.issued_at DESC, t.seat_label ASC NULLS LAST`,
      [userId],
    );
    return res.rows.map(mapTicketRow);
  }

  async findById(ticketId: string): Promise<TicketWithEventRecord | null> {
    const res = await this.pool.query<JoinedTicketRow>(
      `${JOINED_TICKET_SELECT} WHERE t.id = $1 LIMIT 1`,
      [ticketId],
    );
    return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
  }

  async scanAndCheckIn(input: {
    qrToken?: string;
    ticketCode?: string;
    eventId?: string;
    adminUserId: string;
    qrSecret: string;
  }): Promise<TicketWithEventRecord> {
    return withTransaction(this.pool, async (client) => {
      let row: (JoinedTicketRow & { booking_status: string }) | undefined;

      if (input.qrToken) {
        const parsed = parseQrToken(input.qrToken);
        if (!parsed) {
          throw new ValidationError('Invalid QR token format', 'INVALID_QR_TOKEN');
        }
        const res = await client.query<JoinedTicketRow & { booking_status: string }>(
          `SELECT t.id, t.ticket_code, t.booking_id, t.event_id, t.user_id, t.event_seat_id,
                  t.section_name, t.row_label, t.seat_number, t.seat_label,
                  t.holder_name, t.holder_email, t.qr_token, t.status,
                  t.issued_at, t.checked_in_at, t.checked_in_by, t.cancelled_at,
                  e.name AS event_name, e.event_code, e.venue, e.category, e.starts_at,
                  b.booking_status
           FROM tickets t
           JOIN events e ON e.id = t.event_id
           JOIN bookings b ON b.id = t.booking_id
           WHERE t.id = $1
           FOR UPDATE OF t`,
          [parsed.ticketId],
        );
        row = res.rows[0];
        if (!row) {
          throw new ValidationError('Invalid or unknown QR ticket', 'INVALID_QR_TOKEN');
        }
        const sigValid = verifyQrTokenSignature(
          {
            token: input.qrToken,
            ticketId: row.id,
            bookingId: row.booking_id,
            eventId: row.event_id,
          },
          input.qrSecret,
        );
        if (!sigValid) {
          throw new ValidationError('QR token signature verification failed', 'INVALID_QR_TOKEN');
        }
      } else if (input.ticketCode) {
        const res = await client.query<JoinedTicketRow & { booking_status: string }>(
          `SELECT t.id, t.ticket_code, t.booking_id, t.event_id, t.user_id, t.event_seat_id,
                  t.section_name, t.row_label, t.seat_number, t.seat_label,
                  t.holder_name, t.holder_email, t.qr_token, t.status,
                  t.issued_at, t.checked_in_at, t.checked_in_by, t.cancelled_at,
                  e.name AS event_name, e.event_code, e.venue, e.category, e.starts_at,
                  b.booking_status
           FROM tickets t
           JOIN events e ON e.id = t.event_id
           JOIN bookings b ON b.id = t.booking_id
           WHERE UPPER(t.ticket_code) = UPPER($1)
           FOR UPDATE OF t`,
          [input.ticketCode.trim()],
        );
        row = res.rows[0];
        if (!row) {
          throw new NotFoundError('Ticket code not found', 'TICKET_NOT_FOUND');
        }
      } else {
        throw new ValidationError('Provide qrToken or ticketCode', 'VALIDATION_ERROR');
      }

      if (input.eventId && row.event_id !== input.eventId) {
        throw new ConflictError(
          `Ticket belongs to a different event (${row.event_name})`,
          'EVENT_MISMATCH',
        );
      }

      if (row.status === 'cancelled' || row.booking_status !== 'confirmed') {
        throw new ConflictError(
          'Ticket has been cancelled or is not valid for entry',
          'TICKET_CANCELLED',
        );
      }

      if (row.status === 'checked_in') {
        throw new ConflictError(
          `Ticket ${row.ticket_code} was already checked in at ${new Date(row.checked_in_at!).toISOString()}`,
          'ALREADY_CHECKED_IN',
        );
      }

      const updateRes = await client.query<{ checked_in_at: Date; checked_in_by: string }>(
        `UPDATE tickets
         SET status = 'checked_in', checked_in_at = NOW(), checked_in_by = $2
         WHERE id = $1 AND status = 'issued'
         RETURNING checked_in_at, checked_in_by`,
        [row.id, input.adminUserId],
      );

      if (updateRes.rows.length === 0) {
        throw new ConflictError('Ticket could not be checked in', 'ALREADY_CHECKED_IN');
      }

      return {
        ...mapTicketRow(row),
        status: 'checked_in',
        checkedInAt: new Date(updateRes.rows[0].checked_in_at),
        checkedInBy: updateRes.rows[0].checked_in_by,
      };
    });
  }

  async getEventCheckInSummary(eventId: string): Promise<{
    eventId: string;
    totalIssued: number;
    checkedIn: number;
    cancelled: number;
    recentCheckIns: TicketWithEventRecord[];
  }> {
    const countsRes = await this.pool.query<{
      status: TicketStatus;
      count: string;
    }>(
      `SELECT status, COUNT(*)::text AS count
       FROM tickets
       WHERE event_id = $1
       GROUP BY status`,
      [eventId],
    );

    let issued = 0;
    let checkedIn = 0;
    let cancelled = 0;
    for (const r of countsRes.rows) {
      const c = Number(r.count);
      if (r.status === 'issued') issued += c;
      else if (r.status === 'checked_in') checkedIn += c;
      else if (r.status === 'cancelled') cancelled += c;
    }

    const recentRes = await this.pool.query<JoinedTicketRow>(
      `${JOINED_TICKET_SELECT}
       WHERE t.event_id = $1 AND t.status = 'checked_in'
       ORDER BY t.checked_in_at DESC
       LIMIT 25`,
      [eventId],
    );

    return {
      eventId,
      totalIssued: issued + checkedIn,
      checkedIn,
      cancelled,
      recentCheckIns: recentRes.rows.map(mapTicketRow),
    };
  }
}
