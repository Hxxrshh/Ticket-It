import type { Pool as PgPool, PoolClient } from 'pg';
import { isPgErrorCode, withTransaction } from '../db/pool.js';
import {
  roundCurrency,
  type BookingEntity,
  type BookingHoldResponse,
  type BookingSeatDto,
  type BookingStatus,
  type ReservationStatus,
} from '../domain/entities.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../domain/errors.js';
import type {
  BookingWithEventEntity,
  IBookingRepository,
  PaginatedBookingsResult,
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
  booking_status?: BookingStatus;
  total_amount?: string | number;
  currency?: string;
  expires_at?: Date | null;
  idempotency_key?: string | null;
  booked_at: Date;
  cancelled_at: Date | null;
  updated_at?: Date;
}

interface JoinedBookingSeatRow {
  booking_id: string;
  event_seat_id: string;
  section_name_snapshot: string;
  row_label_snapshot: string;
  seat_number_snapshot: number;
  seat_label_snapshot: string;
  price: string | number;
  currency: string;
  reservation_status: ReservationStatus;
}

const BOOKING_COLUMNS = `id, user_id, event_id, tickets, unit_price_at_booking, total_price, status, booking_status, total_amount, currency, expires_at, idempotency_key, booked_at, cancelled_at, updated_at`;

function mapBookingRow(row: BookingRow, seats: BookingSeatDto[] = []): BookingEntity {
  const lifecycle = row.booking_status ?? row.status;
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: Number(row.tickets),
    unitPriceAtBooking: Number(row.unit_price_at_booking),
    totalPrice: Number(row.total_price),
    status: row.status,
    bookingStatus: lifecycle,
    totalAmount: row.total_amount !== undefined ? Number(row.total_amount) : Number(row.total_price),
    currency: row.currency ?? 'INR',
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    idempotencyKey: row.idempotency_key ?? null,
    bookedAt: new Date(row.booked_at),
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
    updatedAt: row.updated_at ? new Date(row.updated_at) : new Date(row.booked_at),
    seats,
  };
}

function mapSeatDto(row: JoinedBookingSeatRow): BookingSeatDto {
  return {
    eventSeatId: row.event_seat_id,
    sectionName: row.section_name_snapshot,
    rowLabel: row.row_label_snapshot,
    seatNumber: Number(row.seat_number_snapshot),
    seatLabel: row.seat_label_snapshot,
    price: Number(row.price),
    currency: row.currency,
    reservationStatus: row.reservation_status,
  };
}

async function fetchSeatsForBookings(
  queryable: PgPool | PoolClient,
  bookingIds: string[],
): Promise<Map<string, BookingSeatDto[]>> {
  const map = new Map<string, BookingSeatDto[]>();
  if (bookingIds.length === 0) return map;

  const res = await queryable.query<JoinedBookingSeatRow>(
    `SELECT sr.booking_id, sr.event_seat_id,
            es.section_name_snapshot, es.row_label_snapshot, es.seat_number_snapshot,
            es.seat_label_snapshot, es.price, es.currency,
            sr.status AS reservation_status
     FROM seat_reservations sr
     JOIN event_seats es ON es.id = sr.event_seat_id
     WHERE sr.booking_id = ANY($1::uuid[])
     ORDER BY es.section_name_snapshot ASC, es.row_label_snapshot ASC, es.seat_number_snapshot ASC`,
    [bookingIds],
  );

  for (const row of res.rows) {
    const list = map.get(row.booking_id) ?? [];
    list.push(mapSeatDto(row));
    map.set(row.booking_id, list);
  }
  return map;
}

async function expireStaleUserHolds(client: PoolClient, userId: string): Promise<void> {
  const expiredBookings = await client.query<{ id: string; event_id: string }>(
    `UPDATE bookings
     SET booking_status = 'expired', status = 'expired', updated_at = NOW()
     WHERE user_id = $1
       AND booking_status = 'pending_payment'
       AND expires_at IS NOT NULL
       AND expires_at <= NOW()
     RETURNING id, event_id`,
    [userId],
  );

  if (expiredBookings.rows.length === 0) return;

  const bookingIds = expiredBookings.rows.map((r) => r.id);
  const eventIds = Array.from(new Set(expiredBookings.rows.map((r) => r.event_id)));

  await client.query(
    `UPDATE seat_reservations
     SET status = 'released', updated_at = NOW()
     WHERE booking_id = ANY($1::uuid[]) AND status = 'held'`,
    [bookingIds],
  );

  await client.query(
    `UPDATE events e
     SET seats_available = (
       SELECT COUNT(*)::int
       FROM event_seats es
       LEFT JOIN seat_reservations sr
         ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
       WHERE es.event_id = e.id AND sr.id IS NULL
     ),
     updated_at = NOW()
     WHERE e.id = ANY($1::uuid[]) AND EXISTS (SELECT 1 FROM event_seats WHERE event_id = e.id)`,
    [eventIds],
  );
}

export class PgBookingRepository implements IBookingRepository {
  constructor(private readonly pool: PgPool) {}

  async createBookingAtomic(input: {
    userId: string;
    eventId: string;
    tickets: number;
    now: Date;
  }): Promise<BookingEntity> {
    return withTransaction(this.pool, async (client) => {
      const eventCheckRes = await client.query<{
        id: string;
        starts_at: Date;
        status: string;
        venue_id: string | null;
        seats_available: number;
        is_assigned: boolean;
      }>(
        `SELECT e.id, e.starts_at, e.status, e.venue_id, e.seats_available,
                (e.venue_id IS NOT NULL OR EXISTS(SELECT 1 FROM event_seats es WHERE es.event_id = e.id)) AS is_assigned
         FROM events e
         WHERE e.id = $1
         FOR UPDATE`,
        [input.eventId],
      );

      if (eventCheckRes.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }

      const ev = eventCheckRes.rows[0];
      if (ev.is_assigned) {
        throw new ConflictError(
          'This event uses assigned seating. Please select specific seats.',
          'ASSIGNED_SEATING_REQUIRED',
        );
      }

      if (ev.status !== 'published') {
        throw new ConflictError('Event is not open for booking', 'EVENT_UNAVAILABLE');
      }
      if (new Date(ev.starts_at) <= input.now) {
        throw new ConflictError(
          'Cannot book tickets for an event that has already started',
          'EVENT_ALREADY_STARTED',
        );
      }
      if (Number(ev.seats_available) < input.tickets) {
        throw new ConflictError(
          'Requested ticket count exceeds available seats',
          'INSUFFICIENT_SEATS',
        );
      }

      const decrementRes = await client.query<{ ticket_price: string | number; currency: string }>(
        `UPDATE events
         SET seats_available = seats_available - $1, updated_at = NOW()
         WHERE id = $2
           AND status = 'published'
           AND starts_at > $3
           AND seats_available >= $1
         RETURNING ticket_price, currency`,
        [input.tickets, input.eventId, input.now],
      );

      if (decrementRes.rows.length === 0) {
        throw new ConflictError(
          'Requested ticket count exceeds available seats',
          'INSUFFICIENT_SEATS',
        );
      }

      const unitPrice = roundCurrency(Number(decrementRes.rows[0].ticket_price));
      const totalPrice = roundCurrency(unitPrice * input.tickets);
      const currency = (decrementRes.rows[0].currency ?? 'INR').toUpperCase();

      const bookingRes = await client.query<BookingRow>(
        `INSERT INTO bookings (
           user_id, event_id, tickets, unit_price_at_booking, total_price,
           status, booking_status, total_amount, currency, booked_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, 'confirmed', 'confirmed', $5, $6, $7, $7)
         RETURNING ${BOOKING_COLUMNS}`,
        [input.userId, input.eventId, input.tickets, unitPrice, totalPrice, currency, input.now],
      );

      return mapBookingRow(bookingRes.rows[0]);
    });
  }

  async createHoldAtomic(input: {
    userId: string;
    eventId: string;
    seatIds: string[];
    idempotencyKey: string;
    holdMinutes?: number;
  }): Promise<BookingHoldResponse> {
    const uniqueSeatIds = Array.from(new Set(input.seatIds));
    if (uniqueSeatIds.length === 0 || uniqueSeatIds.length !== input.seatIds.length) {
      throw new ValidationError(
        'Provide at least one unique seat ID',
        'INVALID_SEAT_SELECTION',
      );
    }

    const holdMinutes = input.holdMinutes ?? 5;

    return withTransaction(this.pool, async (client) => {
      // 0. Serialize concurrent requests sharing the same (userId, eventId, idempotencyKey)
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `${input.userId}:${input.eventId}:${input.idempotencyKey}`,
      ]);

      // 1. Idempotency replay check
      const idemRes = await client.query<BookingRow>(
        `SELECT ${BOOKING_COLUMNS}
         FROM bookings
         WHERE user_id = $1 AND event_id = $2 AND idempotency_key = $3
         LIMIT 1`,
        [input.userId, input.eventId, input.idempotencyKey],
      );
      if (idemRes.rows.length > 0) {
        const existing = idemRes.rows[0];
        const seatsMap = await fetchSeatsForBookings(client, [existing.id]);
        const seats = seatsMap.get(existing.id) ?? [];
        return {
          bookingId: existing.id,
          status: existing.booking_status ?? existing.status,
          seats,
          totalAmount: Number(existing.total_amount ?? existing.total_price),
          currency: existing.currency ?? 'INR',
          expiresAt: existing.expires_at
            ? new Date(existing.expires_at).toISOString()
            : new Date().toISOString(),
        };
      }

      // 2. Validate & lock event row
      const eventRes = await client.query<{
        id: string;
        starts_at: Date;
        status: string;
        currency: string;
      }>(
        `SELECT id, starts_at, status, currency
         FROM events
         WHERE id = $1
         FOR UPDATE`,
        [input.eventId],
      );
      if (eventRes.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
      const ev = eventRes.rows[0];
      if (ev.status !== 'published') {
        throw new ConflictError('Event is not open for reservations', 'EVENT_UNAVAILABLE');
      }
      const dbNowRes = await client.query<{ now: Date }>('SELECT NOW() AS now');
      const dbNow = new Date(dbNowRes.rows[0].now);
      if (new Date(ev.starts_at) <= dbNow) {
        throw new ConflictError(
          'Cannot reserve seats for an event that has already started',
          'EVENT_ALREADY_STARTED',
        );
      }

      // 3. Lock requested event_seats rows in deterministic order (ORDER BY id ASC)
      const lockedSeatsRes = await client.query<{
        id: string;
        section_name_snapshot: string;
        row_label_snapshot: string;
        seat_number_snapshot: number;
        seat_label_snapshot: string;
        price: string | number;
        currency: string;
      }>(
        `SELECT id, section_name_snapshot, row_label_snapshot, seat_number_snapshot,
                seat_label_snapshot, price, currency
         FROM event_seats
         WHERE event_id = $1 AND id = ANY($2::uuid[])
         ORDER BY id ASC
         FOR UPDATE`,
        [input.eventId, uniqueSeatIds],
      );

      if (lockedSeatsRes.rows.length !== uniqueSeatIds.length) {
        throw new NotFoundError(
          'One or more requested seats do not belong to this event',
          'SEAT_NOT_FOUND',
        );
      }

      // 4. Release expired holds on those requested seats using DB NOW()
      const expiredRes = await client.query<{ booking_id: string }>(
        `UPDATE seat_reservations
         SET status = 'released', updated_at = NOW()
         WHERE event_seat_id = ANY($1::uuid[])
           AND status = 'held'
           AND expires_at <= NOW()
         RETURNING booking_id`,
        [uniqueSeatIds],
      );

      if (expiredRes.rows.length > 0) {
        const expiredBookingIds = Array.from(new Set(expiredRes.rows.map((r) => r.booking_id)));
        await client.query(
          `UPDATE bookings
           SET booking_status = 'expired', status = 'expired', updated_at = NOW()
           WHERE id = ANY($1::uuid[]) AND booking_status = 'pending_payment'`,
          [expiredBookingIds],
        );
      }

      // 5. Reject if any requested seat still has an active hold or confirmed reservation
      const conflictRes = await client.query<{ event_seat_id: string }>(
        `SELECT event_seat_id
         FROM seat_reservations
         WHERE event_seat_id = ANY($1::uuid[])
           AND status IN ('held', 'confirmed')
         FOR UPDATE`,
        [uniqueSeatIds],
      );

      if (conflictRes.rows.length > 0) {
        throw new ConflictError(
          'One or more selected seats are already held or sold',
          'SEAT_UNAVAILABLE',
        );
      }

      // 6. Enforce single currency per event & calculate totals on server
      const seatRows = lockedSeatsRes.rows;
      const eventCurrency = (ev.currency ?? 'INR').toUpperCase();
      for (const row of seatRows) {
        if ((row.currency ?? eventCurrency).toUpperCase() !== eventCurrency) {
          throw new ConflictError(
            'Selected seats have inconsistent currency with event configuration',
            'CURRENCY_MISMATCH',
          );
        }
      }

      const totalAmount = roundCurrency(
        seatRows.reduce((sum, row) => sum + Number(row.price), 0),
      );
      const unitAvg = roundCurrency(totalAmount / seatRows.length);
      const currency = eventCurrency;

      // 7. Create pending_payment booking with 5-minute DB server expiry
      let bookingRow: BookingRow;
      try {
        const bookingRes = await client.query<BookingRow>(
          `INSERT INTO bookings (
             user_id, event_id, tickets, unit_price_at_booking, total_price,
             status, booking_status, total_amount, currency,
             expires_at, idempotency_key, booked_at, updated_at
           )
           VALUES (
             $1, $2, $3, $4, $5,
             'pending_payment', 'pending_payment', $5, $6,
             NOW() + ($7 * INTERVAL '1 minute'), $8, NOW(), NOW()
           )
           RETURNING ${BOOKING_COLUMNS}`,
          [
            input.userId,
            input.eventId,
            seatRows.length,
            unitAvg,
            totalAmount,
            currency,
            holdMinutes,
            input.idempotencyKey,
          ],
        );
        bookingRow = bookingRes.rows[0];
      } catch (error) {
        if (isPgErrorCode(error, '23505')) {
          // Concurrent duplicate idempotency request raced
          const replayRes = await client.query<BookingRow>(
            `SELECT ${BOOKING_COLUMNS}
             FROM bookings
             WHERE user_id = $1 AND event_id = $2 AND idempotency_key = $3
             LIMIT 1`,
            [input.userId, input.eventId, input.idempotencyKey],
          );
          if (replayRes.rows[0]) {
            const existing = replayRes.rows[0];
            const seatsMap = await fetchSeatsForBookings(client, [existing.id]);
            return {
              bookingId: existing.id,
              status: existing.booking_status ?? existing.status,
              seats: seatsMap.get(existing.id) ?? [],
              totalAmount: Number(existing.total_amount ?? existing.total_price),
              currency: existing.currency ?? 'INR',
              expiresAt: existing.expires_at
                ? new Date(existing.expires_at).toISOString()
                : new Date().toISOString(),
            };
          }
        }
        throw error;
      }

      // 8. Insert held seat_reservations guarded by partial unique index
      const resValues: unknown[] = [];
      const resPlaceholders: string[] = [];
      for (const seat of seatRows) {
        const base = resValues.length;
        resValues.push(bookingRow.id, seat.id, bookingRow.expires_at);
        resPlaceholders.push(`($${base + 1}, $${base + 2}, 'held', $${base + 3})`);
      }

      try {
        await client.query(
          `INSERT INTO seat_reservations (booking_id, event_seat_id, status, expires_at)
           VALUES ${resPlaceholders.join(', ')}`,
          resValues,
        );
      } catch (error) {
        if (isPgErrorCode(error, '23505')) {
          throw new ConflictError(
            'One or more selected seats are already held or sold',
            'SEAT_UNAVAILABLE',
          );
        }
        throw error;
      }

      // 9. Keep events.seats_available synchronized with remaining available seats
      await client.query(
        `UPDATE events e
         SET seats_available = (
           SELECT COUNT(*)::int
           FROM event_seats es
           LEFT JOIN seat_reservations sr
             ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
           WHERE es.event_id = e.id AND sr.id IS NULL
         ),
         updated_at = NOW()
         WHERE e.id = $1`,
        [input.eventId],
      );

      const seats: BookingSeatDto[] = seatRows.map((s) => ({
        eventSeatId: s.id,
        sectionName: s.section_name_snapshot,
        rowLabel: s.row_label_snapshot,
        seatNumber: Number(s.seat_number_snapshot),
        seatLabel: s.seat_label_snapshot,
        price: Number(s.price),
        currency: s.currency,
        reservationStatus: 'held',
      }));

      return {
        bookingId: bookingRow.id,
        status: 'pending_payment',
        seats,
        totalAmount,
        currency,
        expiresAt: new Date(bookingRow.expires_at!).toISOString(),
      };
    });
  }

  async releaseHoldAtomic(input: { bookingId: string; userId: string }): Promise<BookingEntity> {
    return withTransaction(this.pool, async (client) => {
      const lockRes = await client.query<BookingRow>(
        `SELECT ${BOOKING_COLUMNS} FROM bookings WHERE id = $1 FOR UPDATE`,
        [input.bookingId],
      );
      if (lockRes.rows.length === 0) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }

      const row = lockRes.rows[0];
      if (row.user_id !== input.userId) {
        throw new ForbiddenError(
          'You are not allowed to release another user’s hold',
          'BOOKING_FORBIDDEN',
        );
      }

      const currentStatus = row.booking_status ?? row.status;
      if (currentStatus === 'expired') {
        throw new ConflictError('Hold has already expired', 'BOOKING_EXPIRED');
      }
      if (currentStatus !== 'pending_payment') {
        throw new ConflictError(
          `Only active pending holds can be released (current status: ${currentStatus})`,
          'HOLD_NOT_ACTIVE',
        );
      }

      const dbNowRes = await client.query<{ now: Date }>('SELECT NOW() AS now');
      if (row.expires_at && new Date(row.expires_at) <= new Date(dbNowRes.rows[0].now)) {
        throw new ConflictError('Hold has already expired', 'BOOKING_EXPIRED');
      }

      await client.query(
        `UPDATE seat_reservations
         SET status = 'released', updated_at = NOW()
         WHERE booking_id = $1 AND status = 'held'`,
        [input.bookingId],
      );

      const updatedRes = await client.query<BookingRow>(
        `UPDATE bookings
         SET status = 'cancelled',
             booking_status = 'cancelled',
             cancelled_at = NOW(),
             updated_at = NOW()
         WHERE id = $1
         RETURNING ${BOOKING_COLUMNS}`,
        [input.bookingId],
      );

      await client.query(
        `UPDATE events e
         SET seats_available = (
           SELECT COUNT(*)::int
           FROM event_seats es
           LEFT JOIN seat_reservations sr
             ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
           WHERE es.event_id = e.id AND sr.id IS NULL
         ),
         updated_at = NOW()
         WHERE e.id = $1 AND EXISTS (SELECT 1 FROM event_seats WHERE event_id = $1)`,
        [row.event_id],
      );

      const seatsMap = await fetchSeatsForBookings(client, [input.bookingId]);
      return mapBookingRow(updatedRes.rows[0], seatsMap.get(input.bookingId) ?? []);
    });
  }

  async findBookingById(input: {
    bookingId: string;
    userId: string;
  }): Promise<BookingWithEventEntity | null> {
    return withTransaction(this.pool, async (client) => {
      await expireStaleUserHolds(client, input.userId);

      const res = await client.query<
        BookingRow & {
          e_id: string;
          e_event_code: string;
          e_name: string;
          e_venue: string;
          e_category: string;
          e_starts_at: Date;
          e_ticket_price: string | number;
          e_seats_available: number;
          e_venue_id: string | null;
          e_description: string;
          e_image_url: string | null;
          e_status: 'draft' | 'published' | 'cancelled';
          e_currency: string;
          e_created_at: Date;
          e_updated_at: Date;
        }
      >(
        `SELECT
           b.id, b.user_id, b.event_id, b.tickets, b.unit_price_at_booking, b.total_price,
           b.status, b.booking_status, b.total_amount, b.currency, b.expires_at,
           b.idempotency_key, b.booked_at, b.cancelled_at, b.updated_at,
           e.id AS e_id, e.event_code AS e_event_code, e.name AS e_name, e.venue AS e_venue,
           e.category AS e_category, e.starts_at AS e_starts_at, e.ticket_price AS e_ticket_price,
           e.seats_available AS e_seats_available, e.venue_id AS e_venue_id,
           e.description AS e_description, e.image_url AS e_image_url, e.status AS e_status,
           e.currency AS e_currency, e.created_at AS e_created_at, e.updated_at AS e_updated_at
         FROM bookings b
         JOIN events e ON e.id = b.event_id
         WHERE b.id = $1
         LIMIT 1`,
        [input.bookingId],
      );

      if (res.rows.length === 0) return null;
      const row = res.rows[0];
      if (row.user_id !== input.userId) {
        throw new ForbiddenError(
          'You are not allowed to view another user’s booking',
          'BOOKING_FORBIDDEN',
        );
      }

      const seatsMap = await fetchSeatsForBookings(client, [row.id]);
      return {
        booking: mapBookingRow(row, seatsMap.get(row.id) ?? []),
        event: mapEventRow({
          id: row.e_id,
          event_code: row.e_event_code,
          name: row.e_name,
          venue: row.e_venue,
          category: row.e_category,
          starts_at: row.e_starts_at,
          ticket_price: row.e_ticket_price,
          seats_available: row.e_seats_available,
          venue_id: row.e_venue_id,
          description: row.e_description,
          image_url: row.e_image_url,
          status: row.e_status,
          currency: row.e_currency,
          created_at: row.e_created_at,
          updated_at: row.e_updated_at,
        }),
      };
    });
  }

  async listByUserId(userId: string): Promise<BookingWithEventEntity[]> {
    const paginated = await this.listByUserIdPaginated({ userId, page: 1, pageSize: 200 });
    return paginated.bookings;
  }

  async listByUserIdPaginated(input: {
    userId: string;
    page: number;
    pageSize: number;
    status?: BookingStatus;
  }): Promise<PaginatedBookingsResult> {
    return withTransaction(this.pool, async (client) => {
      await expireStaleUserHolds(client, input.userId);

      const conditions = ['b.user_id = $1'];
      const params: unknown[] = [input.userId];
      if (input.status) {
        params.push(input.status);
        conditions.push(`b.booking_status = $${params.length}`);
      }
      const whereClause = conditions.join(' AND ');

      const countRes = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM bookings b WHERE ${whereClause}`,
        params,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);
      const totalPages = total === 0 ? 0 : Math.ceil(total / input.pageSize);
      const offset = (input.page - 1) * input.pageSize;

      const listParams = [...params, input.pageSize, offset];
      const res = await client.query<
        BookingRow & {
          e_id: string;
          e_event_code: string;
          e_name: string;
          e_venue: string;
          e_category: string;
          e_starts_at: Date;
          e_ticket_price: string | number;
          e_seats_available: number;
          e_venue_id: string | null;
          e_description: string;
          e_image_url: string | null;
          e_status: 'draft' | 'published' | 'cancelled';
          e_currency: string;
          e_created_at: Date;
          e_updated_at: Date;
        }
      >(
        `SELECT
           b.id, b.user_id, b.event_id, b.tickets, b.unit_price_at_booking, b.total_price,
           b.status, b.booking_status, b.total_amount, b.currency, b.expires_at,
           b.idempotency_key, b.booked_at, b.cancelled_at, b.updated_at,
           e.id AS e_id, e.event_code AS e_event_code, e.name AS e_name, e.venue AS e_venue,
           e.category AS e_category, e.starts_at AS e_starts_at, e.ticket_price AS e_ticket_price,
           e.seats_available AS e_seats_available, e.venue_id AS e_venue_id,
           e.description AS e_description, e.image_url AS e_image_url, e.status AS e_status,
           e.currency AS e_currency, e.created_at AS e_created_at, e.updated_at AS e_updated_at
         FROM bookings b
         JOIN events e ON e.id = b.event_id
         WHERE ${whereClause}
         ORDER BY b.booked_at DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams,
      );

      const bookingIds = res.rows.map((r) => r.id);
      const seatsMap = await fetchSeatsForBookings(client, bookingIds);

      return {
        bookings: res.rows.map((row) => ({
          booking: mapBookingRow(row, seatsMap.get(row.id) ?? []),
          event: mapEventRow({
            id: row.e_id,
            event_code: row.e_event_code,
            name: row.e_name,
            venue: row.e_venue,
            category: row.e_category,
            starts_at: row.e_starts_at,
            ticket_price: row.e_ticket_price,
            seats_available: row.e_seats_available,
            venue_id: row.e_venue_id,
            description: row.e_description,
            image_url: row.e_image_url,
            status: row.e_status,
            currency: row.e_currency,
            created_at: row.e_created_at,
            updated_at: row.e_updated_at,
          }),
        })),
        pagination: {
          page: input.page,
          pageSize: input.pageSize,
          total,
          totalPages,
        },
      };
    });
  }

  async cancelBookingAtomic(input: {
    bookingId: string;
    userId: string;
    now: Date;
  }): Promise<BookingEntity> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const lockRes = await client.query<
        BookingRow & { event_starts_at: Date; is_assigned: boolean; db_now: Date }
      >(
        `SELECT
           b.id, b.user_id, b.event_id, b.tickets, b.unit_price_at_booking, b.total_price,
           b.status, b.booking_status, b.total_amount, b.currency, b.expires_at,
           b.idempotency_key, b.booked_at, b.cancelled_at, b.updated_at,
           e.starts_at AS event_starts_at,
           (e.venue_id IS NOT NULL OR EXISTS(SELECT 1 FROM event_seats es WHERE es.event_id = e.id)) AS is_assigned,
           NOW() AS db_now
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

      const lifecycle = row.booking_status ?? row.status;
      if (lifecycle === 'cancelled') {
        throw new ConflictError('Booking has already been cancelled', 'ALREADY_CANCELLED');
      }
      if (lifecycle === 'expired') {
        throw new ConflictError('Cannot cancel an expired booking', 'BOOKING_EXPIRED');
      }
      if (
        lifecycle === 'payment_failed' ||
        lifecycle === 'refund_pending' ||
        lifecycle === 'refunded'
      ) {
        throw new ConflictError(
          `Booking cannot be cancelled in state: ${lifecycle}`,
          'INVALID_BOOKING_STATE',
        );
      }

      if (lifecycle === 'pending_payment') {
        if (row.expires_at && new Date(row.expires_at) <= new Date(row.db_now)) {
          throw new ConflictError('Cannot cancel an expired booking', 'BOOKING_EXPIRED');
        }
      }

      if (lifecycle === 'confirmed' && new Date(row.event_starts_at) <= input.now) {
        throw new ConflictError(
          'Cannot cancel a booking after the event has started',
          'EVENT_ALREADY_STARTED',
        );
      }

      const updatedBookingRes = await client.query<BookingRow>(
        `UPDATE bookings
         SET status = 'cancelled',
             booking_status = 'cancelled',
             cancelled_at = $1,
             updated_at = $1
         WHERE id = $2
         RETURNING ${BOOKING_COLUMNS}`,
        [input.now, input.bookingId],
      );

      await client.query(
        `UPDATE seat_reservations
         SET status = 'released', updated_at = NOW()
         WHERE booking_id = $1 AND status IN ('held', 'confirmed')`,
        [input.bookingId],
      );

      if (row.is_assigned) {
        await client.query(
          `UPDATE events e
           SET seats_available = (
             SELECT COUNT(*)::int
             FROM event_seats es
             LEFT JOIN seat_reservations sr
               ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
             WHERE es.event_id = e.id AND sr.id IS NULL
           ),
           updated_at = NOW()
           WHERE e.id = $1`,
          [row.event_id],
        );
      } else if (lifecycle === 'confirmed') {
        await client.query(
          `UPDATE events
           SET seats_available = seats_available + $1, updated_at = NOW()
           WHERE id = $2`,
          [Number(row.tickets), row.event_id],
        );
      }

      await client.query('COMMIT');
      const seatsMap = await fetchSeatsForBookings(this.pool, [input.bookingId]);
      return mapBookingRow(updatedBookingRes.rows[0], seatsMap.get(input.bookingId) ?? []);
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
