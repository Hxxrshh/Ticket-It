import { z } from 'zod';

export const bookTicketsSchema = z
  .object({
    tickets: z
      .number({ invalid_type_error: 'tickets must be a number' })
      .int('tickets must be a whole number')
      .min(1, 'tickets must be at least 1'),
  })
  .strict();
