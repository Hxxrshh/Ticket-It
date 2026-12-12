import {
  toBookingDto,
  toEventDto,
  type BookingDto,
  type BookingWithEventDto,
} from '../domain/entities.js';
import type { IBookingRepository, IClock } from '../domain/ports.js';

export class BookingService {
  constructor(
    private readonly bookingRepository: IBookingRepository,
    private readonly clock: IClock = { now: () => new Date() },
  ) {}

  async bookTickets(input: {
    userId: string;
    eventId: string;
    tickets: number;
  }): Promise<{ booking: BookingDto }> {
    const booking = await this.bookingRepository.createBookingAtomic({
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      now: this.clock.now(),
    });
    return { booking: toBookingDto(booking) };
  }

  async listMyBookings(userId: string): Promise<{ bookings: BookingWithEventDto[] }> {
    const rows = await this.bookingRepository.listByUserId(userId);
    return {
      bookings: rows.map(({ booking, event }) => ({
        ...toBookingDto(booking),
        event: toEventDto(event),
      })),
    };
  }

  async cancelBooking(input: {
    bookingId: string;
    userId: string;
  }): Promise<{ booking: BookingDto }> {
    const booking = await this.bookingRepository.cancelBookingAtomic({
      bookingId: input.bookingId,
      userId: input.userId,
      now: this.clock.now(),
    });
    return { booking: toBookingDto(booking) };
  }
}
