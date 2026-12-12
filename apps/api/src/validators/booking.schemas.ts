import { z } from 'zod';

export const bookTicketsSchema = z
  .object({
    tickets: z
      .number({ invalid_type_error: 'tickets must be a number' })
      .int('tickets must be a whole number')
      .min(1, 'tickets must be at least 1'),
  })
  .strict();

export const createHoldSchema = z
  .object({
    eventId: z.string().uuid('Invalid eventId'),
    seatIds: z
      .array(z.string().uuid('Invalid seatId'))
      .min(1, 'At least one seat must be selected')
      .max(20, 'Cannot hold more than 20 seats in a single booking'),
    idempotencyKey: z
      .string({ required_error: 'idempotencyKey is required' })
      .trim()
      .min(1, 'idempotencyKey is required')
      .max(128, 'idempotencyKey must be at most 128 characters'),
  })
  .strict();

export const bookingListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum([
      'pending_payment',
      'confirmed',
      'expired',
      'payment_failed',
      'cancelled',
      'refund_pending',
      'refunded',
    ])
    .optional(),
});
