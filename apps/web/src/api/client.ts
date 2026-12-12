import type {
  BookingDto,
  BookingWithEventDto,
  CreateEventPayload,
  EventDto,
  EventSearchParams,
  PaginatedEventsResponse,
  SafeUser,
  UpdateEventPayload,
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
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  token?: string | null;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
}

function buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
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
  register(payload: { email: string; password: string; name?: string }): Promise<{ user: SafeUser }> {
    return request('/auth/register', { method: 'POST', body: payload });
  },

  login(payload: { email: string; password: string }): Promise<{ token: string; user: SafeUser }> {
    return request('/auth/login', { method: 'POST', body: payload });
  },

  listEvents(
    token: string,
    params: { page?: number; pageSize?: number } = {},
  ): Promise<PaginatedEventsResponse> {
    return request('/events', {
      token,
      query: { page: params.page, pageSize: params.pageSize },
    });
  },

  searchEvents(token: string, params: EventSearchParams): Promise<PaginatedEventsResponse> {
    return request('/events/search', {
      token,
      query: {
        name: params.name,
        venue: params.venue,
        category: params.category,
        from: params.from,
        to: params.to,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        page: params.page,
        pageSize: params.pageSize,
      },
    });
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

  getMyBookings(token: string): Promise<{ bookings: BookingWithEventDto[] }> {
    return request('/bookings/me', { token });
  },

  cancelBooking(token: string, bookingId: string): Promise<{ booking: BookingDto }> {
    return request(`/bookings/${bookingId}/cancel`, { method: 'POST', token });
  },
};
