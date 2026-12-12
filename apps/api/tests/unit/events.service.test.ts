import { describe, expect, it } from 'vitest';
import {
  addSeatsSchema,
  createEventSchema,
  eventSearchQuerySchema,
  updateEventSchema,
} from '../../src/validators/event.schemas.js';

describe('Event validation schemas (unit)', () => {
  it('validates createEventSchema with valid fields and zero price/seats', () => {
    const parsed = createEventSchema.parse({
      eventCode: '  TKT-2026-01 ',
      name: '  Synthwave Nights ',
      venue: ' Echo Hall ',
      category: ' Music ',
      startsAt: '2026-12-25T19:00:00.000Z',
      ticketPrice: 0,
      seatsAvailable: 0,
    });

    expect(parsed.eventCode).toBe('TKT-2026-01');
    expect(parsed.name).toBe('Synthwave Nights');
    expect(parsed.ticketPrice).toBe(0);
    expect(parsed.seatsAvailable).toBe(0);
    expect(parsed.startsAt).toBeInstanceOf(Date);
  });

  it('rejects negative ticketPrice, negative or fractional seatsAvailable, and empty fields', () => {
    expect(() =>
      createEventSchema.parse({
        eventCode: '',
        name: 'Bad',
        venue: 'Hall',
        category: 'Music',
        startsAt: '2026-12-25T19:00:00.000Z',
        ticketPrice: -5,
        seatsAvailable: 10,
      }),
    ).toThrow();

    expect(() =>
      createEventSchema.parse({
        eventCode: 'TKT-1',
        name: 'Bad Seats',
        venue: 'Hall',
        category: 'Music',
        startsAt: '2026-12-25T19:00:00.000Z',
        ticketPrice: 10,
        seatsAvailable: 1.5,
      }),
    ).toThrow();
  });

  it('requires at least one field on updateEventSchema and positive integer on addSeatsSchema', () => {
    expect(() => updateEventSchema.parse({})).toThrow();
    expect(updateEventSchema.parse({ venue: 'New Arena' })).toEqual({ venue: 'New Arena' });

    expect(addSeatsSchema.parse({ seats: 50 })).toEqual({ seats: 50 });
    expect(() => addSeatsSchema.parse({ seats: 0 })).toThrow();
    expect(() => addSeatsSchema.parse({ seats: -10 })).toThrow();
    expect(() => addSeatsSchema.parse({ seats: 2.5 })).toThrow();
  });

  it('validates eventSearchQuerySchema range invariants and pagination bounds', () => {
    const valid = eventSearchQuerySchema.parse({
      name: 'Jazz',
      minPrice: '20',
      maxPrice: '50',
      from: '2026-12-20T00:00:00.000Z',
      to: '2026-12-30T00:00:00.000Z',
      page: '2',
      pageSize: '10',
    });

    expect(valid.minPrice).toBe(20);
    expect(valid.maxPrice).toBe(50);
    expect(valid.page).toBe(2);
    expect(valid.pageSize).toBe(10);

    expect(() =>
      eventSearchQuerySchema.parse({ minPrice: '100', maxPrice: '50' }),
    ).toThrow();

    expect(() =>
      eventSearchQuerySchema.parse({
        from: '2026-12-30T00:00:00.000Z',
        to: '2026-12-20T00:00:00.000Z',
      }),
    ).toThrow();
  });
});
