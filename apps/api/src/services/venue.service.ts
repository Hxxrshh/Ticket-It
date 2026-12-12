import {
  toVenueDto,
  type VenueDto,
  type VenueLayoutDto,
  type VenueSeatEntity,
  type VenueSectionEntity,
} from '../domain/entities.js';
import { NotFoundError } from '../domain/errors.js';
import type {
  BulkSeatGenerationInput,
  CreateSectionRecord,
  CreateVenueRecord,
  IVenueRepository,
  UpdateVenueRecord,
} from '../domain/ports.js';

export class VenueService {
  constructor(private readonly venueRepository: IVenueRepository) {}

  async createVenue(input: CreateVenueRecord): Promise<{ venue: VenueDto }> {
    const venue = await this.venueRepository.createVenue(input);
    return { venue: toVenueDto(venue) };
  }

  async listVenues(): Promise<{ venues: VenueDto[] }> {
    const venues = await this.venueRepository.listVenues();
    return { venues: venues.map(toVenueDto) };
  }

  async getVenueById(id: string): Promise<{ venue: VenueDto }> {
    const venue = await this.venueRepository.findVenueById(id);
    if (!venue) {
      throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
    }
    return { venue: toVenueDto(venue) };
  }

  async updateVenue(id: string, input: UpdateVenueRecord): Promise<{ venue: VenueDto }> {
    const venue = await this.venueRepository.updateVenue(id, input);
    return { venue: toVenueDto(venue) };
  }

  async createSection(input: CreateSectionRecord): Promise<{ section: VenueSectionEntity }> {
    const section = await this.venueRepository.createSection(input);
    return { section };
  }

  async bulkCreateSeats(input: BulkSeatGenerationInput): Promise<{ seats: VenueSeatEntity[] }> {
    const seats = await this.venueRepository.bulkCreateSeats(input);
    return { seats };
  }

  async getVenueLayout(venueId: string): Promise<VenueLayoutDto> {
    const layout = await this.venueRepository.getVenueLayout(venueId);
    if (!layout) {
      throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
    }
    return layout;
  }
}
