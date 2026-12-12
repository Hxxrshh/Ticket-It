import { z } from 'zod';

export const createPaymentOrderSchema = z
  .object({
    bookingId: z.string().uuid('Invalid bookingId'),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const verifyPaymentSchema = z
  .object({
    bookingId: z.string().uuid('Invalid bookingId'),
    orderId: z.string().trim().min(1, 'orderId is required').max(128),
    paymentId: z.string().trim().min(1, 'paymentId is required').max(128),
    signature: z.string().trim().min(1, 'signature is required').max(256),
  })
  .strict();

export const failPaymentSchema = z
  .object({
    bookingId: z.string().uuid('Invalid bookingId'),
    orderId: z.string().trim().min(1, 'orderId is required').max(128),
    paymentId: z.string().trim().min(1).max(128).optional(),
    reason: z.string().trim().min(1).max(500).default('Checkout payment failed'),
  })
  .strict();
