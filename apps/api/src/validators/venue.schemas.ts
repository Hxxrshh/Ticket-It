import { z } from 'zod';

const trimmedString = (field: string, maxLength = 200) =>
  z
    .string({ error: `${field} is required` })
    .trim()
    .min(1, `${field} is required`)
    .max(maxLength, `${field} must be at most ${maxLength} characters`);

const layoutConfigSchema = z
  .object({
    viewBoxWidth: z.number().int().min(400).max(4000).optional(),
    viewBoxHeight: z.number().int().min(400).max(4000).optional(),
    fieldLabel: z.string().trim().max(100).optional(),
    fieldShape: z.enum(['oval', 'rectangle']).optional(),
    gates: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(40),
          x: z.number().min(0).max(4000),
          y: z.number().min(0).max(4000),
        }),
      )
      .max(20)
      .optional(),
    landmarks: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(60),
          x: z.number().min(0).max(4000),
          y: z.number().min(0).max(4000),
        }),
      )
      .max(20)
      .optional(),
  })
  .strict();

const sectionGeometrySchema = z
  .object({
    x: z.number().min(0).max(4000).optional(),
    y: z.number().min(0).max(4000).optional(),
    width: z.number().min(40).max(2000).optional(),
    height: z.number().min(40).max(2000).optional(),
    standPosition: z.enum(['north', 'south', 'east', 'west', 'center']).optional(),
  })
  .strict();

export const createVenueSchema = z
  .object({
    name: trimmedString('name', 200),
    address: trimmedString('address', 300),
    city: trimmedString('city', 100),
    state: z.string().trim().max(100).optional(),
    country: z.string().trim().max(100).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    venueType: z.enum(['standard', 'theater', 'stadium', 'arena']).optional(),
    layoutConfig: layoutConfigSchema.optional(),
  })
  .strict();

export const updateVenueSchema = createVenueSchema
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a venue',
  });

export const createSectionSchema = z
  .object({
    name: trimmedString('name', 100),
    description: z.string().trim().max(300).optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
    standName: z.string().trim().max(100).optional(),
    tier: z.string().trim().max(60).optional(),
    category: z.string().trim().max(60).optional(),
    colorHex: z
      .string()
      .trim()
      .regex(/^#[0-9a-fA-F]{6}$/, 'colorHex must be a 6-digit hex color')
      .optional(),
    geometryConfig: sectionGeometrySchema.optional(),
  })
  .strict();

export const bulkSeatsSchema = z
  .object({
    sectionId: z.string().uuid('Invalid sectionId'),
    rows: z.array(trimmedString('row', 16)).min(1, 'At least one row is required').max(50),
    seatsPerRow: z.number().int().min(1).max(100),
    startX: z.number().int().min(0).optional(),
    startY: z.number().int().min(0).optional(),
    xStep: z.number().int().min(10).max(200).optional(),
    yStep: z.number().int().min(10).max(200).optional(),
    seatType: z.string().trim().min(1).max(40).optional(),
    accessibleRows: z.array(z.string().trim().min(1).max(16)).optional(),
    accessibleSeatNumbers: z.array(z.number().int().min(1)).optional(),
  })
  .strict();

export const allocateSeatsSchema = z
  .object({
    venueId: z.string().uuid('Invalid venueId'),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code')
      .optional(),
    sectionPrices: z
      .array(
        z
          .object({
            sectionId: z.string().uuid('Invalid sectionId'),
            price: z.number().finite().min(0, 'price cannot be negative'),
            currency: z
              .string()
              .trim()
              .toUpperCase()
              .regex(/^[A-Z]{3}$/, 'currency must be a 3-letter ISO code')
              .optional(),
          })
          .strict(),
      )
      .min(1, 'At least one section price is required'),
  })
  .strict();
