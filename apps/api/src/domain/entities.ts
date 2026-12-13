export type UserRole = 'customer' | 'admin';

export type AuthProvider = 'local' | 'google' | 'hybrid';

export type BookingStatus =
  | 'pending_payment'
  | 'confirmed'
  | 'expired'
  | 'payment_failed'
  | 'cancelled'
  | 'refund_pending'
  | 'refunded';

export type EventLifecycleStatus = 'draft' | 'published' | 'cancelled';

export type ReservationStatus = 'held' | 'confirmed' | 'released';

export type SeatAvailabilityStatus = 'available' | 'held' | 'sold';

export interface User {
  id: string;
  email: string;
  name: string | null;
  passwordHash: string | null;
  role: UserRole;
  authProvider?: AuthProvider;
  googleSub?: string | null;
  createdAt: Date;
}

export interface SafeUser {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  authProvider?: AuthProvider;
  createdAt: string;
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export type VenueType = 'standard' | 'theater' | 'stadium' | 'arena';

export interface VenueLayoutConfig {
  viewBoxWidth?: number;
  viewBoxHeight?: number;
  fieldLabel?: string;
  fieldShape?: 'oval' | 'rectangle';
  gates?: Array<{ label: string; x: number; y: number }>;
  landmarks?: Array<{ label: string; x: number; y: number }>;
}

export interface SectionGeometryConfig {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  standPosition?: 'north' | 'south' | 'east' | 'west' | 'center';
}

export interface VenueEntity {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  venueType?: VenueType;
  layoutConfig?: VenueLayoutConfig;
  createdAt: Date;
  updatedAt: Date;
}

export interface VenueDto {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  venueType: VenueType;
  layoutConfig: VenueLayoutConfig;
  createdAt: string;
  updatedAt: string;
}

export interface VenueSectionEntity {
  id: string;
  venueId: string;
  name: string;
  description: string;
  sortOrder: number;
  standName?: string;
  tier?: string;
  category?: string;
  colorHex?: string;
  geometryConfig?: SectionGeometryConfig;
}

export interface VenueSeatEntity {
  id: string;
  sectionId: string;
  rowLabel: string;
  seatNumber: number;
  seatLabel: string;
  xPosition: number;
  yPosition: number;
  seatType: string;
  isAccessible: boolean;
}

export interface VenueSectionWithSeatsDto {
  id: string;
  venueId: string;
  name: string;
  description: string;
  sortOrder: number;
  standName: string;
  tier: string;
  category: string;
  colorHex: string;
  geometryConfig: SectionGeometryConfig;
  seats: VenueSeatEntity[];
}

export interface VenueLayoutDto {
  venue: VenueDto;
  sections: VenueSectionWithSeatsDto[];
}

export interface EventEntity {
  id: string;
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
  createdAt: Date;
  updatedAt: Date;
}

export interface EventDto {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: number;
  seatsAvailable: number;
  venueId: string | null;
  description: string;
  imageUrl: string | null;
  status: EventLifecycleStatus;
  currency: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventSectionSummaryDto {
  sectionName: string;
  standName: string;
  tier: string;
  category: string;
  colorHex: string;
  geometryConfig: SectionGeometryConfig;
  price: number;
  currency: string;
  totalSeats: number;
  availableSeats: number;
}

export interface EventDetailDto {
  event: EventDto;
  venueDetails: VenueDto | null;
  sections: EventSectionSummaryDto[];
  totalAssignedSeats: number;
  availableAssignedSeats: number;
  startingPrice: number;
}

export interface EventSeatDto {
  id: string;
  eventId: string;
  venueSeatId: string | null;
  sectionName: string;
  standName: string;
  tier: string;
  sectionCategory: string;
  rowLabel: string;
  seatNumber: number;
  seatLabel: string;
  xPosition: number;
  yPosition: number;
  seatType: string;
  isAccessible: boolean;
  price: number;
  currency: string;
  status: SeatAvailabilityStatus;
  heldExpiresAt: string | null;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginatedEvents {
  events: EventDto[];
  pagination: PaginationMeta;
}

export interface BookingSeatDto {
  eventSeatId: string;
  sectionName: string;
  rowLabel: string;
  seatNumber: number;
  seatLabel: string;
  price: number;
  currency: string;
  reservationStatus: ReservationStatus;
}

export interface BookingEntity {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceAtBooking: number;
  totalPrice: number;
  status: BookingStatus;
  bookingStatus?: BookingStatus;
  totalAmount?: number;
  currency?: string;
  expiresAt?: Date | null;
  idempotencyKey?: string | null;
  bookedAt: Date;
  cancelledAt: Date | null;
  updatedAt?: Date;
  seats?: BookingSeatDto[];
}

export interface BookingDto {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceAtBooking: number;
  totalPrice: number;
  status: BookingStatus;
  bookingStatus: BookingStatus;
  totalAmount: number;
  currency: string;
  expiresAt: string | null;
  idempotencyKey: string | null;
  bookedAt: string;
  cancelledAt: string | null;
  updatedAt: string;
  seats: BookingSeatDto[];
}

export interface BookingWithEventDto extends BookingDto {
  event: EventDto;
}

export interface BookingHoldResponse {
  bookingId: string;
  status: BookingStatus;
  seats: BookingSeatDto[];
  totalAmount: number;
  currency: string;
  expiresAt: string;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function roundCurrency(amount: number): number {
  return Math.round(amount * 100) / 100;
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toVenueDto(venue: VenueEntity): VenueDto {
  return {
    id: venue.id,
    name: venue.name,
    address: venue.address,
    city: venue.city,
    state: venue.state,
    country: venue.country,
    timezone: venue.timezone,
    venueType: venue.venueType ?? 'standard',
    layoutConfig: venue.layoutConfig ?? {},
    createdAt: venue.createdAt.toISOString(),
    updatedAt: venue.updatedAt.toISOString(),
  };
}

export function toEventDto(event: EventEntity): EventDto {
  return {
    id: event.id,
    eventCode: event.eventCode,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAt: event.startsAt.toISOString(),
    ticketPrice: event.ticketPrice,
    seatsAvailable: event.seatsAvailable,
    venueId: event.venueId ?? null,
    description: event.description ?? '',
    imageUrl: event.imageUrl ?? null,
    status: event.status ?? 'published',
    currency: event.currency ?? 'INR',
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}

export function toBookingDto(booking: BookingEntity): BookingDto {
  const lifecycle = booking.bookingStatus ?? booking.status;
  return {
    id: booking.id,
    userId: booking.userId,
    eventId: booking.eventId,
    tickets: booking.tickets,
    unitPriceAtBooking: booking.unitPriceAtBooking,
    totalPrice: booking.totalPrice,
    status: booking.status,
    bookingStatus: lifecycle,
    totalAmount: booking.totalAmount ?? booking.totalPrice,
    currency: booking.currency ?? 'INR',
    expiresAt: booking.expiresAt ? booking.expiresAt.toISOString() : null,
    idempotencyKey: booking.idempotencyKey ?? null,
    bookedAt: booking.bookedAt.toISOString(),
    cancelledAt: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
    updatedAt: (booking.updatedAt ?? booking.bookedAt).toISOString(),
    seats: booking.seats ?? [],
  };
}
