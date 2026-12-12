import type { Pool as PgPool } from 'pg';
import { withTransaction } from '../db/pool.js';
import type { BookingEntity, BookingStatus } from '../domain/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../domain/errors.js';

export interface PaymentOrderEntity {
  id: string;
  bookingId: string;
  provider: string;
  providerOrderId: string;
  providerPaymentId: string | null;
  amount: number;
  currency: string;
  status: 'created' | 'paid' | 'failed' | 'refund_pending';
  failureReason: string | null;
  idempotencyKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface PaymentOrderRow {
  id: string;
  booking_id: string;
  provider: string;
  provider_order_id: string;
  provider_payment_id: string | null;
  amount: string | number;
  currency: string;
  status: 'created' | 'paid' | 'failed' | 'refund_pending';
  failure_reason: string | null;
  idempotency_key: string | null;
  created_at: Date;
  updated_at: Date;
}

interface BookingLockRow {
  id: string;
  user_id: string;
  event_id: string;
  tickets: number;
  unit_price_at_booking: string | number;
  total_price: string | number;
  status: BookingStatus;
  booking_status: BookingStatus;
  total_amount: string | number;
  currency: string;
  expires_at: Date | null;
  idempotency_key: string | null;
  booked_at: Date;
  cancelled_at: Date | null;
  updated_at: Date;
  paid_at: Date | null;
  payment_reference: string | null;
  db_now: Date;
}

function mapPaymentOrderRow(row: PaymentOrderRow): PaymentOrderEntity {
  return {
    id: row.id,
    bookingId: row.booking_id,
    provider: row.provider,
    providerOrderId: row.provider_order_id,
    providerPaymentId: row.provider_payment_id,
    amount: Number(row.amount),
    currency: row.currency,
    status: row.status,
    failureReason: row.failure_reason,
    idempotencyKey: row.idempotency_key,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapLockedBooking(row: BookingLockRow): BookingEntity {
  return {
    id: row.id,
    userId: row.user_id,
    eventId: row.event_id,
    tickets: Number(row.tickets),
    unitPriceAtBooking: Number(row.unit_price_at_booking),
    totalPrice: Number(row.total_price),
    status: row.status,
    bookingStatus: row.booking_status,
    totalAmount: Number(row.total_amount),
    currency: row.currency,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
    idempotencyKey: row.idempotency_key,
    bookedAt: new Date(row.booked_at),
    cancelledAt: row.cancelled_at ? new Date(row.cancelled_at) : null,
    updatedAt: new Date(row.updated_at),
    seats: [],
  };
}

export class PgPaymentRepository {
  constructor(private readonly pool: PgPool) {}

  async prepareOrderForBooking(input: {
    bookingId: string;
    userId: string;
    idempotencyKey?: string;
  }): Promise<{
    bookingId: string;
    amount: number;
    currency: string;
    existingOrder: PaymentOrderEntity | null;
  }> {
    return withTransaction(this.pool, async (client) => {
      const bookingRes = await client.query<BookingLockRow>(
        `SELECT b.*, NOW() AS db_now
         FROM bookings b
         WHERE b.id = $1
         FOR UPDATE`,
        [input.bookingId],
      );

      if (bookingRes.rows.length === 0) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }

      const b = bookingRes.rows[0];
      if (b.user_id !== input.userId) {
        throw new ForbiddenError(
          'You are not allowed to pay for another user’s booking',
          'BOOKING_FORBIDDEN',
        );
      }

      const lifecycle = b.booking_status ?? b.status;
      if (lifecycle === 'confirmed') {
        throw new ConflictError('Booking is already confirmed and paid', 'ALREADY_CONFIRMED');
      }
      if (lifecycle === 'cancelled') {
        throw new ConflictError('Booking has been cancelled', 'ALREADY_CANCELLED');
      }
      if (lifecycle === 'expired' || (b.expires_at && new Date(b.expires_at) <= new Date(b.db_now))) {
        throw new ConflictError(
          'Seat hold has expired; please select seats again',
          'BOOKING_EXPIRED',
        );
      }
      if (lifecycle !== 'pending_payment' && lifecycle !== 'payment_failed') {
        throw new ConflictError(
          `Booking cannot accept payment in state: ${lifecycle}`,
          'INVALID_BOOKING_STATE',
        );
      }

      if (input.idempotencyKey) {
        const idemRes = await client.query<PaymentOrderRow>(
          `SELECT * FROM payment_orders
           WHERE booking_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [input.bookingId, input.idempotencyKey],
        );
        if (idemRes.rows[0]) {
          return {
            bookingId: b.id,
            amount: Number(b.total_amount),
            currency: b.currency,
            existingOrder: mapPaymentOrderRow(idemRes.rows[0]),
          };
        }
      }

      // Reuse an active 'created' order if one exists and no explicit new retry key was requested
      const activeRes = await client.query<PaymentOrderRow>(
        `SELECT * FROM payment_orders
         WHERE booking_id = $1 AND status = 'created'
         ORDER BY created_at DESC
         LIMIT 1`,
        [input.bookingId],
      );
      if (activeRes.rows[0] && !input.idempotencyKey) {
        return {
          bookingId: b.id,
          amount: Number(b.total_amount),
          currency: b.currency,
          existingOrder: mapPaymentOrderRow(activeRes.rows[0]),
        };
      }

      return {
        bookingId: b.id,
        amount: Number(b.total_amount),
        currency: b.currency,
        existingOrder: null,
      };
    });
  }

  async saveOrder(input: {
    bookingId: string;
    provider: string;
    providerOrderId: string;
    amount: number;
    currency: string;
    idempotencyKey?: string;
  }): Promise<PaymentOrderEntity> {
    const res = await this.pool.query<PaymentOrderRow>(
      `INSERT INTO payment_orders (
         booking_id, provider, provider_order_id, amount, currency, status, idempotency_key
       )
       VALUES ($1, $2, $3, $4, $5, 'created', $6)
       ON CONFLICT (booking_id, idempotency_key) WHERE idempotency_key IS NOT NULL
       DO UPDATE SET updated_at = NOW()
       RETURNING *`,
      [
        input.bookingId,
        input.provider,
        input.providerOrderId,
        input.amount,
        input.currency,
        input.idempotencyKey ?? null,
      ],
    );
    return mapPaymentOrderRow(res.rows[0]);
  }

  async confirmFromVerifiedPayment(input: {
    bookingId?: string;
    orderId: string;
    paymentId: string;
    signature?: string;
    userId?: string;
  }): Promise<{
    outcome: 'confirmed' | 'already_confirmed' | 'hold_expired_refund_pending';
    booking: BookingEntity;
    order: PaymentOrderEntity;
  }> {
    return withTransaction(this.pool, async (client) => {
      const orderRes = await client.query<PaymentOrderRow>(
        `SELECT * FROM payment_orders
         WHERE provider_order_id = $1
         FOR UPDATE`,
        [input.orderId],
      );
      if (orderRes.rows.length === 0) {
        throw new NotFoundError('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
      }
      const orderRow = orderRes.rows[0];
      if (input.bookingId && orderRow.booking_id !== input.bookingId) {
        throw new ConflictError('Payment order does not belong to this booking', 'ORDER_MISMATCH');
      }

      const bookingRes = await client.query<BookingLockRow>(
        `SELECT b.*, NOW() AS db_now
         FROM bookings b
         WHERE b.id = $1
         FOR UPDATE`,
        [orderRow.booking_id],
      );
      if (bookingRes.rows.length === 0) {
        throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
      }
      const bookingRow = bookingRes.rows[0];

      if (input.userId && bookingRow.user_id !== input.userId) {
        throw new ForbiddenError(
          'You are not allowed to confirm another user’s booking',
          'BOOKING_FORBIDDEN',
        );
      }

      const lifecycle = bookingRow.booking_status ?? bookingRow.status;

      // Idempotent replay: already confirmed
      if (lifecycle === 'confirmed' && orderRow.status === 'paid') {
        return {
          outcome: 'already_confirmed',
          booking: mapLockedBooking(bookingRow),
          order: mapPaymentOrderRow(orderRow),
        };
      }

      if (lifecycle === 'confirmed') {
        return {
          outcome: 'already_confirmed',
          booking: mapLockedBooking(bookingRow),
          order: mapPaymentOrderRow(orderRow),
        };
      }

      // Check whether hold is still valid and seats are still held by this booking
      const isExpiredByTime =
        bookingRow.expires_at !== null &&
        new Date(bookingRow.expires_at) <= new Date(bookingRow.db_now);

      const heldRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM seat_reservations
         WHERE booking_id = $1 AND status = 'held'`,
        [bookingRow.id],
      );
      const heldCount = Number(heldRes.rows[0]?.count ?? 0);
      const seatsStillHeld =
        (lifecycle === 'pending_payment' || lifecycle === 'payment_failed') &&
        !isExpiredByTime &&
        heldCount > 0;

      if (!seatsStillHeld) {
        // Payment arrived AFTER hold expiry or cancellation: NEVER mark confirmed/paid!
        const updatedOrder = await client.query<PaymentOrderRow>(
          `UPDATE payment_orders
           SET status = 'refund_pending',
               provider_payment_id = $1,
               provider_signature = COALESCE($2, provider_signature),
               failure_reason = 'Payment captured after hold expired',
               updated_at = NOW()
           WHERE id = $3
           RETURNING *`,
          [input.paymentId, input.signature ?? null, orderRow.id],
        );

        const updatedBooking = await client.query<BookingLockRow>(
          `UPDATE bookings
           SET status = 'refund_pending',
               booking_status = 'refund_pending',
               payment_reference = $1,
               updated_at = NOW()
           WHERE id = $2
           RETURNING *, NOW() AS db_now`,
          [input.paymentId, bookingRow.id],
        );

        return {
          outcome: 'hold_expired_refund_pending',
          booking: mapLockedBooking(updatedBooking.rows[0]),
          order: mapPaymentOrderRow(updatedOrder.rows[0]),
        };
      }

      // Valid active hold: confirm booking & seat reservations atomically
      const updatedOrder = await client.query<PaymentOrderRow>(
        `UPDATE payment_orders
         SET status = 'paid',
             provider_payment_id = $1,
             provider_signature = COALESCE($2, provider_signature),
             failure_reason = NULL,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [input.paymentId, input.signature ?? null, orderRow.id],
      );

      await client.query(
        `UPDATE seat_reservations
         SET status = 'confirmed', expires_at = NULL, updated_at = NOW()
         WHERE booking_id = $1 AND status = 'held'`,
        [bookingRow.id],
      );

      const updatedBooking = await client.query<BookingLockRow>(
        `UPDATE bookings
         SET status = 'confirmed',
             booking_status = 'confirmed',
             paid_at = NOW(),
             payment_reference = $1,
             expires_at = NULL,
             updated_at = NOW()
         WHERE id = $2
         RETURNING *, NOW() AS db_now`,
        [input.paymentId, bookingRow.id],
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
         WHERE e.id = $1`,
        [bookingRow.event_id],
      );

      return {
        outcome: 'confirmed',
        booking: mapLockedBooking(updatedBooking.rows[0]),
        order: mapPaymentOrderRow(updatedOrder.rows[0]),
      };
    });
  }

  async recordPaymentFailure(input: {
    orderId: string;
    paymentId?: string;
    reason: string;
  }): Promise<{ order: PaymentOrderEntity; booking: BookingEntity }> {
    return withTransaction(this.pool, async (client) => {
      const orderRes = await client.query<PaymentOrderRow>(
        `SELECT * FROM payment_orders
         WHERE provider_order_id = $1
         FOR UPDATE`,
        [input.orderId],
      );
      if (orderRes.rows.length === 0) {
        throw new NotFoundError('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
      }
      const orderRow = orderRes.rows[0];

      const bookingRes = await client.query<BookingLockRow>(
        `SELECT b.*, NOW() AS db_now
         FROM bookings b
         WHERE b.id = $1
         FOR UPDATE`,
        [orderRow.booking_id],
      );
      const bookingRow = bookingRes.rows[0];

      // Never downgrade an already confirmed/paid booking
      if (
        (bookingRow.booking_status ?? bookingRow.status) === 'confirmed' ||
        orderRow.status === 'paid'
      ) {
        return {
          order: mapPaymentOrderRow(orderRow),
          booking: mapLockedBooking(bookingRow),
        };
      }

      const updatedOrder = await client.query<PaymentOrderRow>(
        `UPDATE payment_orders
         SET status = 'failed',
             provider_payment_id = COALESCE($1, provider_payment_id),
             failure_reason = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [input.paymentId ?? null, input.reason, orderRow.id],
      );

      // Keep booking in pending_payment if hold hasn't expired yet so user can retry;
      // if already expired, mark expired.
      const isExpired =
        bookingRow.expires_at !== null &&
        new Date(bookingRow.expires_at) <= new Date(bookingRow.db_now);

      let updatedBookingRow = bookingRow;
      if (isExpired && (bookingRow.booking_status ?? bookingRow.status) === 'pending_payment') {
        const res = await client.query<BookingLockRow>(
          `UPDATE bookings
           SET status = 'expired', booking_status = 'expired', updated_at = NOW()
           WHERE id = $1
           RETURNING *, NOW() AS db_now`,
          [bookingRow.id],
        );
        updatedBookingRow = res.rows[0];
      }

      return {
        order: mapPaymentOrderRow(updatedOrder.rows[0]),
        booking: mapLockedBooking(updatedBookingRow),
      };
    });
  }
}
