import { z } from 'zod';

const validDateSchema = z.preprocess((val) => {
  if (val instanceof Date) {
    return val;
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    return new Date(val);
  }
  return new Date(NaN);
}, z.date().refine((d) => !Number.isNaN(d.getTime()), 'Invalid date/time format'));

const nonEmptyTrimmedString = (field: string, maxLength = 200) =>
  z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, `${field} is required`)
    .max(maxLength, `${field} must be at most ${maxLength} characters`);

const nonNegativePriceSchema = z
  .number({ error: 'ticketPrice must be a number' })
  .finite('ticketPrice must be finite')
  .min(0, 'ticketPrice cannot be negative');

const nonNegativeIntSchema = z
  .number({ error: 'seatsAvailable must be a number' })
  .int('seatsAvailable must be a whole number')
  .min(0, 'seatsAvailable cannot be negative');

export const createEventSchema = z
  .object({
    eventCode: nonEmptyTrimmedString('eventCode', 64),
    name: nonEmptyTrimmedString('name', 200),
    venue: nonEmptyTrimmedString('venue', 200),
    category: nonEmptyTrimmedString('category', 100),
    startsAt: validDateSchema,
    ticketPrice: nonNegativePriceSchema,
    seatsAvailable: nonNegativeIntSchema,
    venueId: z.string().uuid('Invalid venueId').nullable().optional(),
    description: z.string().trim().max(4000).optional(),
    imageUrl: z.string().trim().url('imageUrl must be a valid URL').nullable().optional(),
    status: z.enum(['draft', 'published', 'cancelled']).optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code')
      .optional(),
  })
  .strict();

export const updateEventSchema = z
  .object({
    eventCode: nonEmptyTrimmedString('eventCode', 64).optional(),
    name: nonEmptyTrimmedString('name', 200).optional(),
    venue: nonEmptyTrimmedString('venue', 200).optional(),
    category: nonEmptyTrimmedString('category', 100).optional(),
    startsAt: validDateSchema.optional(),
    ticketPrice: nonNegativePriceSchema.optional(),
    seatsAvailable: nonNegativeIntSchema.optional(),
    venueId: z.string().uuid('Invalid venueId').nullable().optional(),
    description: z.string().trim().max(4000).optional(),
    imageUrl: z.string().trim().url('imageUrl must be a valid URL').nullable().optional(),
    status: z.enum(['draft', 'published', 'cancelled']).optional(),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code')
      .optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update an event',
  });

export const addSeatsSchema = z
  .object({
    seats: z
      .number({ error: 'seats must be a number' })
      .int('seats must be a whole number')
      .min(1, 'seats must be at least 1'),
  })
  .strict();

const optionalQueryString = z.preprocess((val) => {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}, z.string().optional());

const optionalQueryDate = z.preprocess((val) => {
  if (typeof val !== 'string' || val.trim().length === 0) return undefined;
  return new Date(val.trim());
}, z.date().refine((d) => !Number.isNaN(d.getTime()), 'Invalid ISO date query parameter').optional());

const optionalQueryPrice = z.preprocess((val) => {
  if (typeof val !== 'string' || val.trim().length === 0) return undefined;
  return Number(val);
}, z.number().finite().min(0, 'Price filter cannot be negative').optional());

const optionalQueryBoolean = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return undefined;
}, z.boolean().optional());

const paginationFields = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
};

export const eventListQuerySchema = z.object({
  ...paginationFields,
  sort: z.enum(['soonest', 'price_asc', 'price_desc', 'seats_desc']).optional(),
  includeAll: optionalQueryBoolean,
});

export const eventSearchQuerySchema = z
  .object({
    name: optionalQueryString,
    venue: optionalQueryString,
    location: optionalQueryString,
    category: optionalQueryString,
    from: optionalQueryDate,
    to: optionalQueryDate,
    minPrice: optionalQueryPrice,
    maxPrice: optionalQueryPrice,
    onlyAvailable: optionalQueryBoolean,
    sort: z.enum(['soonest', 'price_asc', 'price_desc', 'seats_desc']).optional(),
    includeAll: optionalQueryBoolean,
    includePast: optionalQueryBoolean,
    ...paginationFields,
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: '"from" date must be earlier than or equal to "to" date',
  })
  .refine(
    (q) => q.minPrice === undefined || q.maxPrice === undefined || q.minPrice <= q.maxPrice,
    {
      message: '"minPrice" must be less than or equal to "maxPrice"',
    },
  );
