import type {
  BookingDto,
  BookingHoldResponse,
  BookingWithEventDto,
  CreateEventPayload,
  EmailJobDto,
  EmailJobStatus,
  EventCheckInSummaryDto,
  EventDetailDto,
  EventDto,
  EventSeatDto,
  EventSearchParams,
  NotificationDto,
  OrganizerInquiryDto,
  PaginatedEventsResponse,
  PaginationMeta,
  SafeUser,
  TicketDto,
  UpdateEventPayload,
  VenueDto,
  VenueLayoutDto,
  VenueSeatDto,
  VenueSectionDto,
} from '../types/api';

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined)?.trim() || '/api').replace(
  /\/+$/,
  '',
);

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

let unauthorizedListener: (() => void) | null = null;

export function setUnauthorizedListener(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  token?: string | null;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = `${API_BASE}${normalizedPath}`;
  if (!query) {
    return fullPath;
  }
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') {
      params.set(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(buildUrl(path, options.query), {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && options.token && unauthorizedListener) {
      unauthorizedListener();
    }
    const errBody = parsed as { error?: { code?: string; message?: string } } | null;
    const code = errBody?.error?.code ?? 'REQUEST_FAILED';
    const message = errBody?.error?.message ?? `Request failed (${response.status})`;
    throw new ApiClientError(message, response.status, code);
  }

  return parsed as T;
}

export const apiClient = {
  getAuthConfig(): Promise<{ googleEnabled: boolean; googleClientId: string | null }> {
    return request('/auth/config');
  },

  register(payload: { email: string; password: string; name?: string }): Promise<{ user: SafeUser }> {
    return request('/auth/register', { method: 'POST', body: payload });
  },

  login(payload: { email: string; password: string }): Promise<{ token: string; user: SafeUser }> {
    return request('/auth/login', { method: 'POST', body: payload });
  },

  loginWithGoogle(idToken: string): Promise<{ token: string; user: SafeUser }> {
    return request('/auth/google', { method: 'POST', body: { idToken } });
  },

  listEvents(
    token?: string | null,
    params: { page?: number; pageSize?: number; sort?: string; includeAll?: boolean } = {},
  ): Promise<PaginatedEventsResponse> {
    return request('/events', {
      token,
      query: {
        page: params.page,
        pageSize: params.pageSize,
        sort: params.sort,
        includeAll: params.includeAll,
      },
    });
  },

  searchEvents(
    token: string | null | undefined,
    params: EventSearchParams,
  ): Promise<PaginatedEventsResponse> {
    return request('/events/search', {
      token,
      query: {
        name: params.name,
        venue: params.venue,
        location: params.location,
        category: params.category,
        from: params.from,
        to: params.to,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        onlyAvailable: params.onlyAvailable,
        sort: params.sort,
        includeAll: params.includeAll,
        includePast: params.includePast,
        page: params.page,
        pageSize: params.pageSize,
      },
    });
  },

  getEventDetail(eventId: string, token?: string | null): Promise<EventDetailDto> {
    return request(`/events/${eventId}`, { token });
  },

  getEventSeats(
    eventId: string,
    token?: string | null,
  ): Promise<{ eventId: string; seats: EventSeatDto[] }> {
    return request(`/events/${eventId}/seats`, { token });
  },

  createEvent(token: string, payload: CreateEventPayload): Promise<{ event: EventDto }> {
    return request('/events', { method: 'POST', token, body: payload });
  },

  updateEvent(
    token: string,
    eventId: string,
    payload: UpdateEventPayload,
  ): Promise<{ event: EventDto }> {
    return request(`/events/${eventId}`, { method: 'PUT', token, body: payload });
  },

  deleteEvent(token: string, eventId: string): Promise<{ deleted: boolean; id: string }> {
    return request(`/events/${eventId}`, { method: 'DELETE', token });
  },

  addSeats(token: string, eventId: string, seats: number): Promise<{ event: EventDto }> {
    return request(`/events/${eventId}/add-seats`, { method: 'POST', token, body: { seats } });
  },

  bookTickets(token: string, eventId: string, tickets: number): Promise<{ booking: BookingDto }> {
    return request(`/events/${eventId}/book`, { method: 'POST', token, body: { tickets } });
  },

  createHold(
    token: string,
    payload: { eventId: string; seatIds: string[]; idempotencyKey: string },
  ): Promise<BookingHoldResponse> {
    return request('/bookings/holds', { method: 'POST', token, body: payload });
  },

  releaseHold(token: string, bookingId: string): Promise<{ booking: BookingDto }> {
    return request(`/bookings/${bookingId}/hold`, { method: 'DELETE', token });
  },

  getBookingById(token: string, bookingId: string): Promise<{ booking: BookingWithEventDto }> {
    return request(`/bookings/${bookingId}`, { token });
  },

  getMyBookings(
    token: string,
    params: { page?: number; pageSize?: number; status?: string } = {},
  ): Promise<{ bookings: BookingWithEventDto[]; pagination?: PaginationMeta }> {
    return request('/bookings/me', {
      token,
      query: {
        page: params.page,
        pageSize: params.pageSize,
        status: params.status,
      },
    });
  },

  cancelBooking(token: string, bookingId: string): Promise<{ booking: BookingDto }> {
    return request(`/bookings/${bookingId}/cancel`, { method: 'POST', token });
  },

  createPaymentOrder(
    token: string,
    payload: { bookingId: string; idempotencyKey?: string },
  ): Promise<{
    order: {
      orderId: string;
      bookingId: string;
      provider: string;
      amount: number;
      currency: string;
      keyId: string | null;
      status: string;
    };
  }> {
    return request('/payments/orders', { method: 'POST', token, body: payload });
  },

  verifyPayment(
    token: string,
    payload: { bookingId: string; orderId: string; paymentId: string; signature: string },
  ): Promise<{ booking: BookingDto; idempotentReplay: boolean }> {
    return request('/payments/verify', { method: 'POST', token, body: payload });
  },

  reportPaymentFailure(
    token: string,
    payload: { bookingId: string; orderId: string; paymentId?: string; reason: string },
  ): Promise<{ booking: BookingDto; canRetry: boolean }> {
    return request('/payments/fail', { method: 'POST', token, body: payload });
  },

  listMyTickets(token: string): Promise<{ tickets: TicketDto[] }> {
    return request('/tickets/me', { token });
  },

  async downloadTicketPdf(token: string, ticketId: string): Promise<Blob> {
    const response = await fetch(`${API_BASE}/tickets/${ticketId}/pdf`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new ApiClientError('Failed to download PDF ticket', response.status, 'PDF_ERROR');
    }
    return response.blob();
  },

  scanTicket(
    token: string,
    payload: { qrToken?: string; ticketCode?: string; eventId?: string },
  ): Promise<{ ticket: TicketDto }> {
    return request('/admin/tickets/scan', { method: 'POST', token, body: payload });
  },

  getEventCheckIns(token: string, eventId: string): Promise<EventCheckInSummaryDto> {
    return request(`/admin/events/${eventId}/check-ins`, { token });
  },

  listVenues(token: string): Promise<{ venues: VenueDto[] }> {
    return request('/admin/venues', { token });
  },

  createVenue(
    token: string,
    payload: {
      name: string;
      address: string;
      city: string;
      state: string;
      country: string;
      timezone: string;
      venueType?: 'standard' | 'theater' | 'stadium' | 'arena';
      layoutConfig?: Record<string, unknown>;
    },
  ): Promise<{ venue: VenueDto }> {
    return request('/admin/venues', { method: 'POST', token, body: payload });
  },

  updateVenue(
    token: string,
    venueId: string,
    payload: Partial<{
      name: string;
      address: string;
      city: string;
      state: string;
      country: string;
      timezone: string;
    }>,
  ): Promise<{ venue: VenueDto }> {
    return request(`/admin/venues/${venueId}`, { method: 'PUT', token, body: payload });
  },

  getVenueLayout(token: string, venueId: string): Promise<VenueLayoutDto> {
    return request(`/admin/venues/${venueId}/layout`, { token });
  },

  createVenueSection(
    token: string,
    venueId: string,
    payload: {
      name: string;
      description?: string;
      sortOrder?: number;
      standName?: string;
      tier?: string;
      category?: string;
      colorHex?: string;
      geometryConfig?: Record<string, unknown>;
    },
  ): Promise<{ section: VenueSectionDto }> {
    return request(`/admin/venues/${venueId}/sections`, { method: 'POST', token, body: payload });
  },

  bulkCreateVenueSeats(
    token: string,
    venueId: string,
    payload: {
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
    },
  ): Promise<{ seats: VenueSeatDto[]; createdCount: number }> {
    return request(`/admin/venues/${venueId}/seats/bulk`, { method: 'POST', token, body: payload });
  },

  allocateEventSeats(
    token: string,
    eventId: string,
    payload: {
      venueId: string;
      sectionPrices: Array<{ sectionId: string; price: number; currency?: string }>;
      currency?: string;
    },
  ): Promise<{ eventId: string; allocatedCount: number; currency: string }> {
    return request(`/admin/events/${eventId}/allocate-seats`, {
      method: 'POST',
      token,
      body: payload,
    });
  },

  listNotifications(
    token: string,
    params?: { unreadOnly?: boolean; page?: number; pageSize?: number },
  ): Promise<{
    notifications: NotificationDto[];
    unreadCount: number;
    pagination: PaginationMeta;
  }> {
    const query = new URLSearchParams();
    if (params?.unreadOnly) query.set('unreadOnly', 'true');
    if (params?.page) query.set('page', String(params.page));
    if (params?.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return request(`/notifications${qs ? `?${qs}` : ''}`, { token });
  },

  getUnreadNotificationCount(token: string): Promise<{ unreadCount: number }> {
    return request('/notifications/unread-count', { token });
  },

  markNotificationRead(token: string, id: string): Promise<{ notification: NotificationDto }> {
    return request(`/notifications/${id}/read`, { method: 'PATCH', token });
  },

  markAllNotificationsRead(token: string): Promise<{ updatedCount: number }> {
    return request('/notifications/read-all', { method: 'PATCH', token });
  },

  deleteNotification(token: string, id: string): Promise<{ deleted: boolean }> {
    return request(`/notifications/${id}`, { method: 'DELETE', token });
  },

  listAdminEmailJobs(
    token: string,
    params?: { status?: EmailJobStatus; page?: number; pageSize?: number },
  ): Promise<{
    jobs: EmailJobDto[];
    summary: { pending: number; processing: number; sent: number; failed: number };
    pagination: PaginationMeta;
  }> {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.page) query.set('page', String(params.page));
    if (params?.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return request(`/admin/email-jobs${qs ? `?${qs}` : ''}`, { token });
  },

  retryAdminEmailJob(token: string, id: string): Promise<{ job: EmailJobDto }> {
    return request(`/admin/email-jobs/${id}/retry`, { method: 'POST', token });
  },

  submitOrganizerInquiry(payload: {
    organizerName: string;
    email: string;
    organization?: string;
    eventTitle: string;
    estimatedCapacity?: number;
    message: string;
  }): Promise<{ inquiry: { id: string; status: string; createdAt: string } }> {
    return request('/organizer-inquiries', { method: 'POST', body: payload });
  },

  listAdminOrganizerInquiries(
    token: string,
  ): Promise<{ inquiries: OrganizerInquiryDto[] }> {
    return request('/admin/organizer-inquiries', { token });
  },
};
