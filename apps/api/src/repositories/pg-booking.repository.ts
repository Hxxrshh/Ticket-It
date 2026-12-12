import type { Pool as PgPool } from 'pg';
import {
  roundCurrency,
  type BookingEntity,
  type BookingStatus,
} from '../domain/entities.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../domain/errors.js';
import type {
  BookingWithEventEntity,
  IBookingRepository,
} from '../domain/ports.js';
import { mapEventRow, type EventRow } from './pg-event.repository.js';

interface BookingRow {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  unit_price_at_booking: string | number;
  total_price: string | number;
  status: BookingStatus;
  booked_at: Date;
  cancelled_at: Date | null;
}

interface JoinedBookingRow extends BookingRow {
  e_id: string;
  e_event_code: string;
  e_name: string;
  e_venue: string;
  e_category: string;
  e_starts_at: Date;
  e_ticket_price: string | number;
  e_seats_available: number;
  e_created_at: Date;
  e_updated_at: Date;
}

function mapBookingRow(row: BookingRow): BookingEntity {
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: Number(row.tickets),
    unitPriceAtBooking: Number(row.unit_price_at_booking),
    totalPrice: Number(row.total_price),
    status: row.status,
    bookedAt: new Date(row.booked_at),
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
  };
}

export class PgBookingRepository implements IBookingRepository {
  constructor(private readonly pool: PgPool) {}

  async createBookingAtomic(input: {
    userId: string;
    eventId: string;
    tickets: number;
    now: Date;
  }): Promise<BookingEntity> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const eventRes = await client.query<EventRow>(
        `SELECT id, event_code, name, venue, category, starts_at, ticket_price, seats_available, created_at, updated_at
         FROM events
         WHERE id = $1
         FOR UPDATE`,
        [input.eventId],
      );

      if (eventRes.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }

      const eventRow = eventRes.rows[0];
      if (new Date(eventRow.starts_at) <= input.now) {
        throw new ConflictError(
          'Cannot book tickets for an event that has already started',
          'EVENT_ALREADY_STARTED',
        );
      }

      if (Number(eventRow.seats_available) < input.tickets) {
        throw new ConflictError(
          'Requested ticket count exceeds available seats',
          'INSUFFICIENT_SEATS',
        );
      }

      await client.query(
        `UPDATE events
         SET seats_available = seats_available - $1, updated_at = NOW()
         WHERE id = $2`,
        [input.tickets, input.eventId],
      );

      const unitPrice = roundCurrency(Number(eventRow.ticket_price));
      const totalPrice = roundCurrency(unitPrice * input.tickets);

      const bookingRes = await client.query<BookingRow>(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_at_booking, total_price, status, booked_at)
         VALUES ($1, $2, $3, $4, $5, 'confirmed', $6)
         RETURNING id, user_id, event_id, tickets, unit_price_at_booking, total_price, status, booked_at, cancelled_at`,
        [input.userId, input.eventId, input.tickets, unitPrice, totalPrice, input.now],
      );

      await client.query('COMMIT');
      return mapBookingRow(bookingRes.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listByUserId(userId: string): Promise<BookingWithEventEntity[]> {
    const res = await this.pool.query<JoinedBookingRow>(
      `SELECT
         b.id,
         b.user_id,
         b.event_id,
         b.tickets,
         b.unit_price_at_booking,
         b.total_price,
         b.status,
         b.booked_at,
         b.cancelled_at,
         e.id AS e_id,
         e.event_code AS e_event_code,
         e.name AS e_name,
         e.venue AS e_venue,
         e.category AS e_category,
         e.starts_at AS e_starts_at,
         e.ticket_price AS e_ticket_price,
         e.seats_available AS e_seats_available,
         e.created_at AS e_created_at,
         e.updated_at AS e_updated_at
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1
       ORDER BY b.booked_at DESC`,
      [userId],
    );

    return res.rows.map((row) => ({
      booking: mapBookingRow(row),
      event: mapEventRow({
        id: row.e_id,
        event_code: row.e_event_code,
        name: row.e_name,
        venue: row.e_venue,
        category: row.e_category,
        starts_at: row.e_starts_at,
        ticket_price: row.e_ticket_price,
        seats_available: row.e_seats_available,
        created_at: row.e_created_at,
        updated_at: row.e_updated_at,
      }),
    }));
  }

  async cancelBookingAtomic(input: {
    bookingId: string;
    userId: string;
    now: Date;
  }): Promise<BookingEntity> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const lockRes = await client.query<BookingRow & { event_starts_at: Date }>(
        `SELECT
           b.id,
           b.user_id,
           b.event_id,
           b.tickets,
           b.unit_price_at_booking,
           b.total_price,
           b.status,
           b.booked_at,
           b.cancelled_at,
           e.starts_at AS event_starts_at
         FROM bookings b
         JOIN events e ON e.id = b.event_id
         WHERE b.id = $1
         FOR UPDATE OF b, e`,
        [input.bookingId],
      );

      if (lockRes.rows.length === 0) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }

      const row = lockRes.rows[0];
      if (row.user_id !== input.userId) {
        throw new ForbiddenError(
          'You are not allowed to cancel another user’s booking',
          'BOOKING_FORBIDDEN',
        );
      }

      if (row.status === 'cancelled') {
        throw new ConflictError('Booking has already been cancelled', 'ALREADY_CANCELLED');
      }

      if (new Date(row.event_starts_at) <= input.now) {
        throw new ConflictError(
          'Cannot cancel a booking after the event has started',
          'EVENT_ALREADY_STARTED',
        );
      }

      const updatedBookingRes = await client.query<BookingRow>(
        `UPDATE bookings
         SET status = 'cancelled', cancelled_at = $1
         WHERE id = $2
         RETURNING id, user_id, event_id, tickets, unit_price_at_booking, total_price, status, booked_at, cancelled_at`,
        [input.now, input.bookingId],
      );

      await client.query(
        `UPDATE events
         SET seats_available = seats_available + $1, updated_at = NOW()
         WHERE id = $2`,
        [Number(row.tickets), row.event_id],
      );

      await client.query('COMMIT');
      return mapBookingRow(updatedBookingRes.rows[0]);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
