import { z } from 'zod';

export const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const listEmailJobsQuerySchema = z.object({
  status: z.enum(['PENDING', 'PROCESSING', 'SENT', 'FAILED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const createOrganizerInquirySchema = z.object({
  organizerName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(255),
  organization: z.string().trim().max(200).optional(),
  eventTitle: z.string().trim().min(2).max(200),
  estimatedCapacity: z.coerce.number().int().min(1).max(500000).optional(),
  message: z.string().trim().min(10).max(2000),
});
