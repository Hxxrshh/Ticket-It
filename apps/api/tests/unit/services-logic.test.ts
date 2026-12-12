import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { BookingEntity, EventEntity } from '../../src/domain/entities.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../src/domain/errors.js';
import type {
  BookingWithEventEntity,
  CreateEventRecord,
  EventSearchFilters,
  IBookingRepository,
  IEventRepository,
  PaginatedEventEntities,
  UpdateEventRecord,
} from '../../src/domain/ports.js';
import { BookingService } from '../../src/services/booking.service.js';
import { EventService } from '../../src/services/event.service.js';
import { FixedClock } from '../helpers/fakes.js';

class InMemoryEventRepository implements IEventRepository {
  private readonly events = new Map<string, EventEntity>();

  async create(input: CreateEventRecord): Promise<EventEntity> {
    for (const ev of this.events.values()) {
      if (ev.eventCode === input.eventCode) {
        throw new ConflictError('Duplicate eventCode', 'EVENT_CODE_EXISTS');
      }
    }
    const now = new Date();
    const entity: EventEntity = {
      id: randomUUID(),
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.events.set(entity.id, entity);
    return entity;
  }

  async findById(id: string): Promise<EventEntity | null> {
    return this.events.get(id) ?? null;
  }

  async update(id: string, input: UpdateEventRecord): Promise<EventEntity> {
    const existing = this.events.get(id);
    if (!existing) throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    const updated: EventEntity = { ...existing, ...input, updatedAt: new Date() };
    this.events.set(id, updated);
    return updated;
  }

  async delete(id: string): Promise<void> {
    if (!this.events.delete(id)) throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
  }

  async addSeats(id: string, seats: number): Promise<EventEntity> {
    const existing = this.events.get(id);
    if (!existing) throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    const updated: EventEntity = {
      ...existing,
      seatsAvailable: existing.seatsAvailable + seats,
      updatedAt: new Date(),
    };
    this.events.set(id, updated);
    return updated;
  }

  async listUpcoming(now: Date, page: number, pageSize: number): Promise<PaginatedEventEntities> {
    const upcoming = Array.from(this.events.values())
      .filter((e) => e.startsAt >= now)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    const offset = (page - 1) * pageSize;
    return {
      events: upcoming.slice(offset, offset + pageSize),
      pagination: {
        page,
        pageSize,
        total: upcoming.length,
        totalPages: upcoming.length === 0 ? 0 : Math.ceil(upcoming.length / pageSize),
      },
    };
  }

  async search(filters: EventSearchFilters): Promise<PaginatedEventEntities> {
    const all = Array.from(this.events.values()).filter((e) =>
      filters.name ? e.name.toLowerCase().includes(filters.name.toLowerCase()) : true,
    );
    return {
      events: all,
      pagination: { page: 1, pageSize: filters.pageSize, total: all.length, totalPages: 1 },
    };
  }
}

class InMemoryBookingRepository implements IBookingRepository {
  private readonly bookings = new Map<string, BookingEntity>();

  constructor(private readonly eventRepo: InMemoryEventRepository) {}

  async createBookingAtomic(input: {
    userId: string;
    eventId: string;
    tickets: number;
    now: Date;
  }): Promise<BookingEntity> {
    const event = await this.eventRepo.findById(input.eventId);
    if (!event) throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    if (event.startsAt <= input.now) {
      throw new ConflictError('Already started', 'EVENT_ALREADY_STARTED');
    }
    if (event.seatsAvailable < input.tickets) {
      throw new ConflictError('Insufficient seats', 'INSUFFICIENT_SEATS');
    }
    await this.eventRepo.update(event.id, {
      seatsAvailable: event.seatsAvailable - input.tickets,
    });
    const booking: BookingEntity = {
      id: randomUUID(),
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      unitPriceAtBooking: event.ticketPrice,
      totalPrice: event.ticketPrice * input.tickets,
      status: 'confirmed',
      bookedAt: input.now,
      cancelledAt: null,
    };
    this.bookings.set(booking.id, booking);
    return booking;
  }

  async listByUserId(userId: string): Promise<BookingWithEventEntity[]> {
    const result: BookingWithEventEntity[] = [];
    for (const booking of this.bookings.values()) {
      if (booking.userId === userId) {
        const event = await this.eventRepo.findById(booking.eventId);
        if (event) result.push({ booking, event });
      }
    }
    return result;
  }

  async cancelBookingAtomic(input: {
    bookingId: string;
    userId: string;
    now: Date;
  }): Promise<BookingEntity> {
    const booking = this.bookings.get(input.bookingId);
    if (!booking) throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    if (booking.userId !== input.userId) {
      throw new ForbiddenError('Forbidden', 'BOOKING_FORBIDDEN');
    }
    if (booking.status === 'cancelled') {
      throw new ConflictError('Already cancelled', 'ALREADY_CANCELLED');
    }
    const event = await this.eventRepo.findById(booking.eventId);
    if (!event || event.startsAt <= input.now) {
      throw new ConflictError('Event started', 'EVENT_ALREADY_STARTED');
    }
    const updated: BookingEntity = {
      ...booking,
      status: 'cancelled',
      cancelledAt: input.now,
    };
    this.bookings.set(booking.id, updated);
    await this.eventRepo.addSeats(event.id, booking.tickets);
    return updated;
  }
}

describe('EventService and BookingService (unit with FixedClock)', () => {
  it('filters upcoming events using injected clock and formats DTO ISO strings', async () => {
    const clock = new FixedClock(new Date('2026-12-15T12:00:00.000Z'));
    const eventRepo = new InMemoryEventRepository();
    const eventService = new EventService(eventRepo, clock);

    await eventService.createEvent({
      eventCode: 'PAST-1',
      name: 'Past Show',
      venue: 'Hall A',
      category: 'Music',
      startsAt: new Date('2026-12-15T11:59:00.000Z'),
      ticketPrice: 20,
      seatsAvailable: 10,
    });

    const future = await eventService.createEvent({
      eventCode: 'FUT-1',
      name: 'Future Show',
      venue: 'Hall B',
      category: 'Music',
      startsAt: new Date('2026-12-16T18:00:00.000Z'),
      ticketPrice: 35,
      seatsAvailable: 25,
    });

    const upcoming = await eventService.listUpcoming(1, 10);
    expect(upcoming.events.map((e) => e.id)).toEqual([future.event.id]);
    expect(typeof upcoming.events[0].startsAt).toBe('string');
  });

  it('prevents booking or cancelling after injected clock crosses event startsAt', async () => {
    const clock = new FixedClock(new Date('2026-12-20T10:00:00.000Z'));
    const eventRepo = new InMemoryEventRepository();
    const bookingRepo = new InMemoryBookingRepository(eventRepo);
    const eventService = new EventService(eventRepo, clock);
    const bookingService = new BookingService(bookingRepo, clock);

    const { event } = await eventService.createEvent({
      eventCode: 'CLK-1',
      name: 'Clock Boundary Concert',
      venue: 'Arena',
      category: 'Music',
      startsAt: new Date('2026-12-20T12:00:00.000Z'),
      ticketPrice: 50,
      seatsAvailable: 10,
    });

    const booked = await bookingService.bookTickets({
      userId: 'user-1',
      eventId: event.id,
      tickets: 2,
    });
    expect(booked.booking.totalPrice).toBe(100);

    // Advance clock to exact start time
    clock.setNow(new Date('2026-12-20T12:00:00.000Z'));

    await expect(
      bookingService.bookTickets({ userId: 'user-1', eventId: event.id, tickets: 1 }),
    ).rejects.toMatchObject({ code: 'EVENT_ALREADY_STARTED' });

    await expect(
      bookingService.cancelBooking({ bookingId: booked.booking.id, userId: 'user-1' }),
    ).rejects.toMatchObject({ code: 'EVENT_ALREADY_STARTED' });
  });
});
