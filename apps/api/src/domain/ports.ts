import type {
  AuthTokenPayload,
  BookingEntity,
  BookingHoldResponse,
  BookingStatus,
  EventDetailDto,
  EventEntity,
  EventLifecycleStatus,
  EventSeatDto,
  PaginationMeta,
  SectionGeometryConfig,
  User,
  UserRole,
  VenueEntity,
  VenueLayoutConfig,
  VenueLayoutDto,
  VenueSeatEntity,
  VenueSectionEntity,
  VenueType,
} from './entities.js';

export interface IHealthChecker {
  isDatabaseReady(): Promise<boolean>;
}

export interface CreateUserRecord {
  email: string;
  name: string | null;
  passwordHash: string | null;
  role: UserRole;
  authProvider?: 'local' | 'google' | 'hybrid';
  googleSub?: string | null;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findByGoogleSub?(googleSub: string): Promise<User | null>;
  linkGoogleAccount?(userId: string, googleSub: string, name: string | null): Promise<User>;
  create(input: CreateUserRecord): Promise<User>;
}

export interface VerifiedGoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
}

export interface IGoogleTokenVerifier {
  isConfigured(): boolean;
  getClientId(): string | null;
  verifyIdToken(idToken: string): Promise<VerifiedGoogleIdentity>;
}

export interface CreateEventRecord {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: Date;
  ticketPrice: number;
  seatsAvailable: number;
  venueId?: string | null;
  description?: string;
  imageUrl?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
}

export interface UpdateEventRecord {
  eventCode?: string;
  name?: string;
  venue?: string;
  category?: string;
  startsAt?: Date;
  ticketPrice?: number;
  seatsAvailable?: number;
  venueId?: string | null;
  description?: string;
  imageUrl?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
}

export type EventSortOption = 'soonest' | 'price_asc' | 'price_desc' | 'seats_desc';

export interface EventSearchFilters {
  name?: string;
  venue?: string;
  location?: string;
  category?: string;
  from?: Date;
  to?: Date;
  minPrice?: number;
  maxPrice?: number;
  onlyAvailable?: boolean;
  sort?: EventSortOption;
  includeAll?: boolean;
  includePast?: boolean;
  now?: Date;
  page: number;
  pageSize: number;
}

export interface PaginatedEventEntities {
  events: EventEntity[];
  pagination: PaginationMeta;
}

export interface AllocateSectionPriceInput {
  sectionId: string;
  price: number;
  currency?: string;
}

export interface AllocateEventSeatsResult {
  event: EventEntity;
  allocatedCount: number;
}

export interface IEventRepository {
  create(input: CreateEventRecord): Promise<EventEntity>;
  findById(id: string): Promise<EventEntity | null>;
  findDetailById?(id: string, includeUnpublished?: boolean): Promise<EventDetailDto | null>;
  update(id: string, input: UpdateEventRecord): Promise<EventEntity>;
  delete(id: string): Promise<void>;
  addSeats(id: string, seats: number): Promise<EventEntity>;
  listUpcoming(
    now: Date,
    page: number,
    pageSize: number,
    options?: { includeAll?: boolean; sort?: EventSortOption },
  ): Promise<PaginatedEventEntities>;
  search(filters: EventSearchFilters): Promise<PaginatedEventEntities>;
  allocateSeats?(
    eventId: string,
    input: { venueId: string; sectionPrices: AllocateSectionPriceInput[]; currency?: string },
  ): Promise<AllocateEventSeatsResult>;
  getEventSeats?(eventId: string): Promise<EventSeatDto[]>;
}

export interface CreateVenueRecord {
  name: string;
  address: string;
  city: string;
  state?: string;
  country?: string;
  timezone?: string;
  venueType?: VenueType;
  layoutConfig?: VenueLayoutConfig;
}

export interface UpdateVenueRecord {
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  timezone?: string;
  venueType?: VenueType;
  layoutConfig?: VenueLayoutConfig;
}

export interface CreateSectionRecord {
  venueId: string;
  name: string;
  description?: string;
  sortOrder?: number;
  standName?: string;
  tier?: string;
  category?: string;
  colorHex?: string;
  geometryConfig?: SectionGeometryConfig;
}

export interface BulkSeatGenerationInput {
  venueId: string;
  sectionId: string;
  rows: string[];
  seatsPerRow: number;
  startX?: number;
  startY?: number;
  xStep?: number;
  yStep?: number;
  seatType?: string;
  accessibleRows?: string[];
  accessibleSeatNumbers?: number[];
}

export interface IVenueRepository {
  createVenue(input: CreateVenueRecord): Promise<VenueEntity>;
  listVenues(): Promise<VenueEntity[]>;
  findVenueById(id: string): Promise<VenueEntity | null>;
  updateVenue(id: string, input: UpdateVenueRecord): Promise<VenueEntity>;
  createSection(input: CreateSectionRecord): Promise<VenueSectionEntity>;
  bulkCreateSeats(input: BulkSeatGenerationInput): Promise<VenueSeatEntity[]>;
  getVenueLayout(venueId: string): Promise<VenueLayoutDto | null>;
}

export interface BookingWithEventEntity {
  booking: BookingEntity;
  event: EventEntity;
}

export interface PaginatedBookingsResult {
  bookings: BookingWithEventEntity[];
  pagination: PaginationMeta;
}

export interface IBookingRepository {
  createBookingAtomic(input: {
    userId: string;
    eventId: string;
    tickets: number;
    now: Date;
  }): Promise<BookingEntity>;
  createHoldAtomic?(input: {
    userId: string;
    eventId: string;
    seatIds: string[];
    idempotencyKey: string;
    holdMinutes?: number;
  }): Promise<BookingHoldResponse>;
  releaseHoldAtomic?(input: { bookingId: string; userId: string }): Promise<BookingEntity>;
  findBookingById?(input: {
    bookingId: string;
    userId: string;
  }): Promise<BookingWithEventEntity | null>;
  listByUserId(userId: string): Promise<BookingWithEventEntity[]>;
  listByUserIdPaginated?(input: {
    userId: string;
    page: number;
    pageSize: number;
    status?: BookingStatus;
  }): Promise<PaginatedBookingsResult>;
  cancelBookingAtomic(input: {
    bookingId: string;
    userId: string;
    now: Date;
  }): Promise<BookingEntity>;
}

export interface IPasswordHasher {
  hash(plainText: string): Promise<string>;
  verify(plainText: string, passwordHash: string): Promise<boolean>;
}

export interface ITokenService {
  sign(payload: AuthTokenPayload): string;
  verify(token: string): AuthTokenPayload;
}

export interface IClock {
  now(): Date;
}
