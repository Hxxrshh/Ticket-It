import {
  toEventDto,
  type EventDto,
  type PaginatedEvents,
} from '../domain/entities.js';
import type {
  CreateEventRecord,
  EventSearchFilters,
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

  async listUpcoming(page: number, pageSize: number): Promise<PaginatedEvents> {
    const result = await this.eventRepository.listUpcoming(this.clock.now(), page, pageSize);
    return {
      events: result.events.map(toEventDto),
      pagination: result.pagination,
    };
  }

  async searchEvents(filters: EventSearchFilters): Promise<PaginatedEvents> {
    const result = await this.eventRepository.search(filters);
    return {
      events: result.events.map(toEventDto),
      pagination: result.pagination,
    };
  }
}
