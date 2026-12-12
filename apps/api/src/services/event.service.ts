import {
  toEventDto,
  type EventDetailDto,
  type EventDto,
  type EventSeatDto,
  type PaginatedEvents,
} from '../domain/entities.js';
import { NotFoundError } from '../domain/errors.js';
import type {
  AllocateSectionPriceInput,
  CreateEventRecord,
  EventSearchFilters,
  EventSortOption,
  IClock,
  IEventRepository,
  UpdateEventRecord,
} from '../domain/ports.js';

export class EventService {
  constructor(
    private readonly eventRepository: IEventRepository,
    private readonly clock: IClock = { now: () => new Date() },
  ) {}

  async createEvent(input: CreateEventRecord): Promise<{ event: EventDto }> {
    const created = await this.eventRepository.create(input);
    return { event: toEventDto(created) };
  }

  async updateEvent(id: string, input: UpdateEventRecord): Promise<{ event: EventDto }> {
    const updated = await this.eventRepository.update(id, input);
    return { event: toEventDto(updated) };
  }

  async deleteEvent(id: string): Promise<{ deleted: true; id: string }> {
    await this.eventRepository.delete(id);
    return { deleted: true, id };
  }

  async addSeats(id: string, seats: number): Promise<{ event: EventDto }> {
    const updated = await this.eventRepository.addSeats(id, seats);
    return { event: toEventDto(updated) };
  }

  async listUpcoming(
    page: number,
    pageSize: number,
    options?: { includeAll?: boolean; sort?: EventSortOption },
  ): Promise<PaginatedEvents> {
    const result = await this.eventRepository.listUpcoming(
      this.clock.now(),
      page,
      pageSize,
      options,
    );
    return {
      events: result.events.map(toEventDto),
      pagination: result.pagination,
    };
  }

  async searchEvents(filters: EventSearchFilters): Promise<PaginatedEvents> {
    const result = await this.eventRepository.search({
      ...filters,
      now: filters.now ?? this.clock.now(),
    });
    return {
      events: result.events.map(toEventDto),
      pagination: result.pagination,
    };
  }

  async getEventDetail(id: string, includeUnpublished = false): Promise<EventDetailDto> {
    if (!this.eventRepository.findDetailById) {
      const event = await this.eventRepository.findById(id);
      if (!event || (!includeUnpublished && (event.status ?? 'published') !== 'published')) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
      return {
        event: toEventDto(event),
        venueDetails: null,
        sections: [],
        totalAssignedSeats: 0,
        availableAssignedSeats: 0,
        startingPrice: event.ticketPrice,
      };
    }

    const detail = await this.eventRepository.findDetailById(id, includeUnpublished);
    if (!detail) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    return detail;
  }

  async getEventSeats(
    id: string,
    includeUnpublished = false,
  ): Promise<{ eventId: string; seats: EventSeatDto[] }> {
    const event = await this.eventRepository.findById(id);
    if (!event || (!includeUnpublished && (event.status ?? 'published') !== 'published')) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    const seats = this.eventRepository.getEventSeats
      ? await this.eventRepository.getEventSeats(id)
      : [];
    return { eventId: id, seats };
  }

  async allocateSeats(
    eventId: string,
    input: { venueId: string; sectionPrices: AllocateSectionPriceInput[]; currency?: string },
  ): Promise<{ event: EventDto; allocatedCount: number }> {
    if (!this.eventRepository.allocateSeats) {
      throw new Error('allocateSeats is not supported by repository');
    }
    const result = await this.eventRepository.allocateSeats(eventId, input);
    return {
      event: toEventDto(result.event),
      allocatedCount: result.allocatedCount,
    };
  }
}
