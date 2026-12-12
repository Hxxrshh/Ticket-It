import { z } from 'zod';

export const scanTicketSchema = z
  .object({
    qrToken: z.string().trim().min(1).max(512).optional(),
    ticketCode: z.string().trim().min(1).max(64).optional(),
    eventId: z.string().uuid('Invalid eventId').optional(),
  })
  .strict()
  .refine((d) => Boolean(d.qrToken || d.ticketCode), {
    message: 'Either qrToken or ticketCode is required',
  });
