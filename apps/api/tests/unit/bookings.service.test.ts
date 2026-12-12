import { describe, expect, it } from 'vitest';
import { bookTicketsSchema } from '../../src/validators/booking.schemas.js';

describe('Booking validation schemas (unit)', () => {
  it('accepts positive whole numbers >= 1 for tickets', () => {
    expect(bookTicketsSchema.parse({ tickets: 1 })).toEqual({ tickets: 1 });
    expect(bookTicketsSchema.parse({ tickets: 5 })).toEqual({ tickets: 5 });
  });

  it('rejects zero, negative, fractional, string, and missing ticket counts', () => {
    for (const invalid of [
      { tickets: 0 },
      { tickets: -2 },
      { tickets: 1.5 },
      { tickets: '2' },
      {},
      { tickets: 2, extra: true },
    ]) {
      expect(() => bookTicketsSchema.parse(invalid)).toThrow();
    }
  });
});
