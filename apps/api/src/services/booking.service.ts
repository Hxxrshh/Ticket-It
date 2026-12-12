import {
  toBookingDto,
  toEventDto,
  type BookingDto,
  type BookingHoldResponse,
  type BookingStatus,
  type BookingWithEventDto,
  type PaginationMeta,
} from '../domain/entities.js';
import { NotFoundError } from '../domain/errors.js';
import type { IBookingRepository, IClock } from '../domain/ports.js';
import type { NotificationService } from './notification.service.js';
import type { TicketService } from './ticket.service.js';

export class BookingService {
  constructor(
    private readonly bookingRepository: IBookingRepository,
    private readonly clock: IClock = { now: () => new Date() },
    private readonly ticketService?: TicketService,
    private readonly notificationService?: NotificationService,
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
    if (this.ticketService) {
      await this.ticketService.issueForConfirmedBooking(booking.id, {
        sendEmail: !this.notificationService,
      });
    }
    if (this.notificationService) {
      await this.notificationService.onBookingConfirmed(booking.id);
    }
    return { booking: toBookingDto(booking) };
  }

  async createHold(input: {
    userId: string;
    eventId: string;
    seatIds: string[];
    idempotencyKey: string;
  }): Promise<BookingHoldResponse> {
    if (!this.bookingRepository.createHoldAtomic) {
      throw new Error('createHoldAtomic is not supported by repository');
    }
    return this.bookingRepository.createHoldAtomic({
      ...input,
      holdMinutes: 5,
    });
  }

  async releaseHold(input: {
    bookingId: string;
    userId: string;
  }): Promise<{ booking: BookingDto }> {
    if (!this.bookingRepository.releaseHoldAtomic) {
      throw new Error('releaseHoldAtomic is not supported by repository');
    }
    const booking = await this.bookingRepository.releaseHoldAtomic(input);
    return { booking: toBookingDto(booking) };
  }

  async getBookingById(input: {
    bookingId: string;
    userId: string;
  }): Promise<{ booking: BookingWithEventDto }> {
    if (!this.bookingRepository.findBookingById) {
      throw new Error('findBookingById is not supported by repository');
    }
    const row = await this.bookingRepository.findBookingById(input);
    if (!row) {
      throw new NotFoundError('Booking not found', 'BOOKING_NOT_FOUND');
    }
    return {
      booking: {
        ...toBookingDto(row.booking),
        event: toEventDto(row.event),
      },
    };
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

  async listMyBookingsPaginated(input: {
    userId: string;
    page: number;
    pageSize: number;
    status?: BookingStatus;
  }): Promise<{ bookings: BookingWithEventDto[]; pagination: PaginationMeta }> {
    if (!this.bookingRepository.listByUserIdPaginated) {
      const legacy = await this.listMyBookings(input.userId);
      return {
        bookings: legacy.bookings,
        pagination: {
          page: 1,
          pageSize: legacy.bookings.length || input.pageSize,
          total: legacy.bookings.length,
          totalPages: legacy.bookings.length > 0 ? 1 : 0,
        },
      };
    }

    const result = await this.bookingRepository.listByUserIdPaginated(input);
    return {
      bookings: result.bookings.map(({ booking, event }) => ({
        ...toBookingDto(booking),
        event: toEventDto(event),
      })),
      pagination: result.pagination,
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
    if (this.ticketService) {
      await this.ticketService.cancelForBooking(booking.id, {
        sendEmail: !this.notificationService,
      });
    }
    if (this.notificationService) {
      await this.notificationService.onBookingCancelled({ bookingId: booking.id });
    }
    return { booking: toBookingDto(booking) };
  }
}
