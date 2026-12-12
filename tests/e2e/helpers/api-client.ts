import crypto from 'node:crypto';
import { APIRequestContext, APIResponse, expect } from '@playwright/test';
import { ADMIN_EMAIL, ADMIN_PASSWORD, apiUrl } from './env';

export type UserRole = 'customer' | 'admin';

export interface UserDto {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  createdAt: string;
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
  createdAt?: string;
  updatedAt?: string;
}

export interface PaginationDto {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface BookingDto {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPriceAtBooking: number;
  totalPrice: number;
  status: 'confirmed' | 'cancelled';
  bookedAt: string;
  cancelledAt: string | null;
  event?: EventDto;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  ok: boolean;
  headers: Record<string, string>;
  body: T;
  rawText: string;
}

export interface CreateEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: number;
  seatsAvailable: number;
}

export interface SearchEventsQuery {
  name?: string;
  venue?: string;
  category?: string;
  from?: string;
  to?: string;
  minPrice?: number | string;
  maxPrice?: number | string;
  page?: number | string;
  pageSize?: number | string;
}

export function normalizeEvent(raw: Record<string, unknown>): EventDto {
  return {
    id: String(raw.id),
    eventCode: String(raw.eventCode),
    name: String(raw.name),
    venue: String(raw.venue),
    category: String(raw.category),
    startsAt: String(raw.startsAt),
    ticketPrice: Number(raw.ticketPrice),
    seatsAvailable: Number(raw.seatsAvailable),
    createdAt: raw.createdAt !== undefined ? String(raw.createdAt) : undefined,
    updatedAt: raw.updatedAt !== undefined ? String(raw.updatedAt) : undefined,
  };
}

export function normalizeBooking(raw: Record<string, unknown>): BookingDto {
  const nestedEvent =
    raw.event && typeof raw.event === 'object'
      ? normalizeEvent(raw.event as Record<string, unknown>)
      : undefined;

  return {
    id: String(raw.id),
    userId: String(raw.userId),
    eventId: String(raw.eventId),
    tickets: Number(raw.tickets),
    unitPriceAtBooking: Number(raw.unitPriceAtBooking),
    totalPrice: Number(raw.totalPrice),
    status: raw.status as 'confirmed' | 'cancelled',
    bookedAt: String(raw.bookedAt),
    cancelledAt: raw.cancelledAt === null || raw.cancelledAt === undefined ? null : String(raw.cancelledAt),
    ...(nestedEvent ? { event: nestedEvent } : {}),
  };
}

export function assertErrorEnvelope(body: unknown, expectedCode?: string): ErrorEnvelope {
  expect(body).toBeTruthy();
  expect(typeof body).toBe('object');
  const envelope = body as Partial<ErrorEnvelope>;
  expect(envelope.error).toBeTruthy();
  expect(typeof envelope.error).toBe('object');
  expect(typeof envelope.error?.code).toBe('string');
  expect((envelope.error?.code ?? '').length).toBeGreaterThan(0);
  expect(typeof envelope.error?.message).toBe('string');
  expect((envelope.error?.message ?? '').length).toBeGreaterThan(0);
  if (expectedCode !== undefined) {
    expect(envelope.error?.code).toBe(expectedCode);
  }
  return envelope as ErrorEnvelope;
}

export function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error(`Invalid JWT structure: expected 3 segments, got ${parts.length}`);
  }
  const base64Url = parts[1];
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const json = Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(json) as Record<string, unknown>;
}

export function createSignedJwt(payload: Record<string, unknown>, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function tamperJwtRole(token: string, newRole: string): string {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Cannot tamper non-JWT token');
  }
  const payload = decodeJwtPayload(token);
  payload.role = newRole;
  const tamperedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${parts[0]}.${tamperedPayload}.${parts[2]}`;
}

const adminTokenCache = new Map<string, string>();
let readinessVerified = false;

async function parseResponse<T>(res: APIResponse): Promise<ApiResult<T>> {
  const rawText = await res.text();
  let body: unknown = {};
  if (rawText.trim().length > 0) {
    try {
      body = JSON.parse(rawText);
    } catch {
      body = { rawText };
    }
  }
  return {
    status: res.status(),
    ok: res.ok(),
    headers: res.headers(),
    body: body as T,
    rawText,
  };
}

export class ApiClient {
  constructor(private readonly request: APIRequestContext) {}

  async raw<T = Record<string, unknown>>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    options?: {
      token?: string;
      headers?: Record<string, string>;
      data?: unknown;
      params?: Record<string, string | number | boolean>;
    },
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = {
      ...(options?.headers ?? {}),
    };
    if (options?.token !== undefined && headers.Authorization === undefined && headers.authorization === undefined) {
      headers.Authorization = `Bearer ${options.token}`;
    }

    const res = await this.request.fetch(apiUrl(path), {
      method,
      headers,
      data: options?.data,
      params: options?.params,
    });
    return parseResponse<T>(res);
  }

  async getHealthz(): Promise<ApiResult<{ status: string }>> {
    return this.raw('GET', '/healthz');
  }

  async getReadyz(): Promise<ApiResult<{ status: string; database: string }>> {
    return this.raw('GET', '/readyz');
  }

  async register(input: { email: string; password: string; name?: string } & Record<string, unknown>): Promise<
    ApiResult<{ user?: UserDto } & Partial<ErrorEnvelope>>
  > {
    return this.raw('POST', '/api/auth/register', { data: input });
  }

  async login(input: { email: string; password: string }): Promise<
    ApiResult<{ token?: string; user?: UserDto } & Partial<ErrorEnvelope>>
  > {
    return this.raw('POST', '/api/auth/login', { data: input });
  }

  async registerAndLogin(
    email: string,
    password: string,
    name?: string,
  ): Promise<{ token: string; user: UserDto }> {
    const reg = await this.register({ email, password, ...(name !== undefined ? { name } : {}) });
    expect(reg.status, `register(${email}) failed: ${reg.rawText}`).toBe(201);
    const loginRes = await this.login({ email, password });
    expect(loginRes.status, `login(${email}) failed: ${loginRes.rawText}`).toBe(200);
    expect(typeof loginRes.body.token).toBe('string');
    return {
      token: loginRes.body.token as string,
      user: loginRes.body.user as UserDto,
    };
  }

  async loginAsAdmin(forceRefresh = false): Promise<string> {
    const cacheKey = `${apiUrl('/api/auth/login')}::${ADMIN_EMAIL}`;
    if (!forceRefresh) {
      const cached = adminTokenCache.get(cacheKey);
      if (cached) {
        return cached;
      }
    }
    const res = await this.login({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    if (res.status !== 200 || !res.body.token || res.body.user?.role !== 'admin') {
      throw new Error(
        `Admin login failed (${res.status}) for ${ADMIN_EMAIL}. Verify DB is seeded with SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD or set E2E_ADMIN_EMAIL/E2E_ADMIN_PASSWORD. Response: ${res.rawText}`,
      );
    }
    adminTokenCache.set(cacheKey, res.body.token);
    return res.body.token;
  }

  async ensureReady(): Promise<void> {
    if (readinessVerified) {
      return;
    }
    const health = await this.getHealthz();
    if (health.status !== 200) {
      throw new Error(`API health check /healthz failed with ${health.status}: ${health.rawText}`);
    }
    const ready = await this.getReadyz();
    if (ready.status !== 200) {
      throw new Error(`API readiness check /readyz failed with ${ready.status}: ${ready.rawText}`);
    }
    await this.loginAsAdmin();
    readinessVerified = true;
  }

  async createEvent(
    token: string,
    input: Partial<CreateEventInput> | Record<string, unknown>,
  ): Promise<ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ event?: Record<string, unknown> } & Partial<ErrorEnvelope>>(
      'POST',
      '/api/events',
      { token, data: input },
    );
    if (res.body.event) {
      res.body.event = normalizeEvent(res.body.event) as unknown as Record<string, unknown>;
    }
    return res as unknown as ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>;
  }

  async listEvents(
    token: string,
    query?: { page?: number | string; pageSize?: number | string },
  ): Promise<ApiResult<{ events?: EventDto[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>> {
    const params: Record<string, string | number> = {};
    if (query?.page !== undefined) params.page = query.page;
    if (query?.pageSize !== undefined) params.pageSize = query.pageSize;

    const res = await this.raw<{ events?: Record<string, unknown>[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>(
      'GET',
      '/api/events',
      { token, params },
    );
    if (Array.isArray(res.body.events)) {
      res.body.events = res.body.events.map(normalizeEvent) as unknown as Record<string, unknown>[];
    }
    return res as unknown as ApiResult<{ events?: EventDto[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>;
  }

  async searchEvents(
    token: string,
    query: SearchEventsQuery,
  ): Promise<ApiResult<{ events?: EventDto[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>> {
    const params: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        params[key] = value as string | number;
      }
    }
    const res = await this.raw<{ events?: Record<string, unknown>[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>(
      'GET',
      '/api/events/search',
      { token, params },
    );
    if (Array.isArray(res.body.events)) {
      res.body.events = res.body.events.map(normalizeEvent) as unknown as Record<string, unknown>[];
    }
    return res as unknown as ApiResult<{ events?: EventDto[]; pagination?: PaginationDto } & Partial<ErrorEnvelope>>;
  }

  async updateEvent(
    token: string,
    eventId: string,
    input: Partial<CreateEventInput> | Record<string, unknown>,
  ): Promise<ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ event?: Record<string, unknown> } & Partial<ErrorEnvelope>>(
      'PUT',
      `/api/events/${eventId}`,
      { token, data: input },
    );
    if (res.body.event) {
      res.body.event = normalizeEvent(res.body.event) as unknown as Record<string, unknown>;
    }
    return res as unknown as ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>;
  }

  async deleteEvent(
    token: string,
    eventId: string,
  ): Promise<ApiResult<{ deleted?: boolean; id?: string } & Partial<ErrorEnvelope>>> {
    return this.raw('DELETE', `/api/events/${eventId}`, { token });
  }

  async addSeats(
    token: string,
    eventId: string,
    seats: unknown,
  ): Promise<ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ event?: Record<string, unknown> } & Partial<ErrorEnvelope>>(
      'POST',
      `/api/events/${eventId}/add-seats`,
      { token, data: { seats } },
    );
    if (res.body.event) {
      res.body.event = normalizeEvent(res.body.event) as unknown as Record<string, unknown>;
    }
    return res as unknown as ApiResult<{ event?: EventDto } & Partial<ErrorEnvelope>>;
  }

  async bookTickets(
    token: string,
    eventId: string,
    tickets: unknown,
  ): Promise<ApiResult<{ booking?: BookingDto } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ booking?: Record<string, unknown> } & Partial<ErrorEnvelope>>(
      'POST',
      `/api/events/${eventId}/book`,
      { token, data: { tickets } },
    );
    if (res.body.booking) {
      res.body.booking = normalizeBooking(res.body.booking) as unknown as Record<string, unknown>;
    }
    return res as unknown as ApiResult<{ booking?: BookingDto } & Partial<ErrorEnvelope>>;
  }

  async getMyBookings(
    token: string,
  ): Promise<ApiResult<{ bookings?: BookingDto[] } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ bookings?: Record<string, unknown>[] } & Partial<ErrorEnvelope>>(
      'GET',
      '/api/bookings/me',
      { token },
    );
    if (Array.isArray(res.body.bookings)) {
      res.body.bookings = res.body.bookings.map(normalizeBooking) as unknown as Record<string, unknown>[];
    }
    return res as unknown as ApiResult<{ bookings?: BookingDto[] } & Partial<ErrorEnvelope>>;
  }

  async cancelBooking(
    token: string,
    bookingId: string,
  ): Promise<ApiResult<{ booking?: BookingDto } & Partial<ErrorEnvelope>>> {
    const res = await this.raw<{ booking?: Record<string, unknown> } & Partial<ErrorEnvelope>>(
      'POST',
      `/api/bookings/${bookingId}/cancel`,
      { token },
    );
    if (res.body.booking) {
      res.body.booking = normalizeBooking(res.body.booking) as unknown as Record<string, unknown>;
    }
    return res as unknown as ApiResult<{ booking?: BookingDto } & Partial<ErrorEnvelope>>;
  }
}
