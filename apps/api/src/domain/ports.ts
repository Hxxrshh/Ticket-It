import type {
  AuthTokenPayload,
  BookingEntity,
  EventEntity,
  PaginationMeta,
  User,
  UserRole,
} from './entities.js';

export interface IHealthChecker {
  isDatabaseReady(): Promise<boolean>;
}

export interface CreateUserRecord {
  email: string;
  name: string | null;
  passwordHash: string;
  role: UserRole;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  create(input: CreateUserRecord): Promise<User>;
}

export interface CreateEventRecord {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: Date;
  ticketPrice: number;
  seatsAvailable: number;
}

export interface UpdateEventRecord {
  eventCode?: string;
  name?: string;
  venue?: string;
  category?: string;
  startsAt?: Date;
  ticketPrice?: number;
  seatsAvailable?: number;
}

export interface EventSearchFilters {
  name?: string;
  venue?: string;
  category?: string;
  from?: Date;
  to?: Date;
  minPrice?: number;
  maxPrice?: number;
  page: number;
  pageSize: number;
}

export interface PaginatedEventEntities {
  events: EventEntity[];
  pagination: PaginationMeta;
}

export interface IEventRepository {
  create(input: CreateEventRecord): Promise<EventEntity>;
  findById(id: string): Promise<EventEntity | null>;
  update(id: string, input: UpdateEventRecord): Promise<EventEntity>;
  delete(id: string): Promise<void>;
  addSeats(id: string, seats: number): Promise<EventEntity>;
  listUpcoming(now: Date, page: number, pageSize: number): Promise<PaginatedEventEntities>;
  search(filters: EventSearchFilters): Promise<PaginatedEventEntities>;
}

export interface BookingWithEventEntity {
  booking: BookingEntity;
  event: EventEntity;
}

export interface IBookingRepository {
  createBookingAtomic(input: {
    userId: string;
    eventId: string;
    tickets: number;
    now: Date;
  }): Promise<BookingEntity>;
  listByUserId(userId: string): Promise<BookingWithEventEntity[]>;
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
