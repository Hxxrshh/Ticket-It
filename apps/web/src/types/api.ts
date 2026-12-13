export type UserRole = 'customer' | 'admin';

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

export interface UserDto {
  id: string;
  name: string | null;
  email: string;
  role: UserRole;
  createdAt: string;
}

export type SafeUser = UserDto;

export interface AuthResponse {
  token: string;
  user: UserDto;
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
  venueId?: string | null;
  description?: string;
  imageUrl?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
  createdAt: string;
  updatedAt: string;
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

export interface VenueDto {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  venueType?: VenueType;
  layoutConfig?: VenueLayoutConfig;
  createdAt: string;
  updatedAt: string;
}

export interface EventSectionSummaryDto {
  sectionName: string;
  standName?: string;
  tier?: string;
  category?: string;
  colorHex?: string;
  geometryConfig?: SectionGeometryConfig;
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
  standName?: string;
  tier?: string;
  sectionCategory?: string;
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

export interface VenueSectionDto {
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

export interface VenueSeatDto {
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

export interface VenueSectionWithSeatsDto extends VenueSectionDto {
  seats: VenueSeatDto[];
}

export interface VenueLayoutDto {
  venue: VenueDto;
  sections: VenueSectionWithSeatsDto[];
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

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface PaginatedEventsResponse {
  events: EventDto[];
  pagination: PaginationMeta;
}

export interface BookingDto {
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
  expiresAt?: string | null;
  idempotencyKey?: string | null;
  bookedAt: string;
  cancelledAt: string | null;
  updatedAt?: string;
  seats?: BookingSeatDto[];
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

export interface EventSearchParams {
  name?: string;
  venue?: string;
  location?: string;
  category?: string;
  from?: string;
  to?: string;
  minPrice?: number;
  maxPrice?: number;
  onlyAvailable?: boolean;
  sort?: 'soonest' | 'price_asc' | 'price_desc' | 'seats_desc';
  includeAll?: boolean;
  includePast?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateEventPayload {
  eventCode: string;
  name: string;
  category: string;
  venue: string;
  venueId?: string | null;
  description?: string;
  imageUrl?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
  startsAt: string;
  ticketPrice: number;
  seatsAvailable: number;
}

export interface UpdateEventPayload {
  eventCode?: string;
  name?: string;
  category?: string;
  venue?: string;
  venueId?: string | null;
  description?: string;
  imageUrl?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
  startsAt?: string;
  ticketPrice?: number;
  seatsAvailable?: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type TicketStatus = 'issued' | 'checked_in' | 'cancelled';

export interface TicketDto {
  id: string;
  ticketCode: string;
  bookingId: string;
  eventId: string;
  userId: string;
  eventSeatId: string | null;
  sectionName: string | null;
  rowLabel: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  holderName: string | null;
  holderEmail: string;
  qrToken: string;
  qrDataUrl?: string;
  status: TicketStatus;
  issuedAt: string;
  checkedInAt: string | null;
  cancelledAt: string | null;
  event: {
    id: string;
    name: string;
    eventCode: string;
    venue: string;
    category: string;
    startsAt: string;
  };
}

export interface EventCheckInSummaryDto {
  eventId: string;
  totalIssued: number;
  checkedIn: number;
  cancelled: number;
  recentCheckIns: TicketDto[];
}

export type NotificationType =
  | 'BOOKING_CONFIRMED'
  | 'PAYMENT_FAILED'
  | 'TICKET_GENERATED'
  | 'BOOKING_CANCELLED'
  | 'REFUND_PROCESSED'
  | 'EVENT_REMINDER';

export interface NotificationDto {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedBookingId: string | null;
  isRead: boolean;
  createdAt: string;
  readAt: string | null;
}

export type EmailJobStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';

export interface EmailJobDto {
  id: string;
  userId: string | null;
  bookingId: string | null;
  recipientEmail: string;
  emailType: string;
  subject: string;
  status: EmailJobStatus;
  transportMode: 'smtp' | 'local_capture';
  retryCount: number;
  maxRetries: number;
  nextRetryAt: string;
  lastError: string | null;
  providerMessageId: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizerInquiryDto {
  id: string;
  organizerName: string;
  email: string;
  organization: string | null;
  eventTitle: string;
  estimatedCapacity: number | null;
  message: string;
  status: string;
  createdAt: string;
}
