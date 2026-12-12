import { expect } from '@playwright/test';
import { ApiClient, BookingDto, CreateEventInput, EventDto } from './api-client';

const runId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let seqCounter = 0;

export function nextSeq(): number {
  seqCounter += 1;
  return seqCounter;
}

export function uniqueTag(): string {
  return `${runId}-${nextSeq()}`;
}

export function uniqueEmail(prefix = 'e2e'): string {
  return `${prefix}.${runId}.${nextSeq()}@example.com`.toLowerCase();
}

export function uniqueEventCode(prefix = 'E2E'): string {
  return `${prefix}-${runId.toUpperCase()}-${nextSeq()}`;
}

export function uniqueEventName(label = 'Event'): string {
  return `E2E ${label} [${uniqueTag()}]`;
}

export function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

export function buildEventPayload(overrides: Partial<CreateEventInput> = {}): CreateEventInput {
  return {
    eventCode: uniqueEventCode(),
    name: uniqueEventName('Concert'),
    venue: 'Obsidian Arena',
    category: 'Music',
    startsAt: futureIso(7 * 24 * 60 * 60 * 1000),
    ticketPrice: 50,
    seatsAvailable: 20,
    ...overrides,
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitUntilTargetMs(
  targetMs: number,
  bufferMs = 700,
  serverDateHeader?: string,
): Promise<void> {
  let skewMs = 0;
  if (serverDateHeader) {
    const parsed = Date.parse(serverDateHeader);
    if (!Number.isNaN(parsed)) {
      const diff = parsed - Date.now();
      if (Math.abs(diff) > 1000) {
        skewMs = diff;
      }
    }
  }
  const effectiveNow = Date.now() + skewMs;
  const remaining = Math.max(0, targetMs + bufferMs - effectiveNow);
  if (remaining > 0) {
    await sleep(remaining);
  }
}

export async function createEventWithShortLifetime(
  api: ApiClient,
  adminToken: string,
  tracker: CleanupTracker,
  lifetimeMs = 2500,
  overrides: Partial<CreateEventInput> = {},
): Promise<{ event: EventDto; startsAtMs: number; serverDate?: string }> {
  const startsAtMs = Date.now() + lifetimeMs;
  const payload = buildEventPayload({
    ...overrides,
    startsAt: new Date(startsAtMs).toISOString(),
  });
  const res = await api.createEvent(adminToken, payload);
  expect(res.status, `Failed to create short-lived event: ${res.rawText}`).toBe(201);
  const event = res.body.event as EventDto;
  tracker.trackEvent(event.id);
  return { event, startsAtMs, serverDate: res.headers.date };
}

export async function createAndBookBeforeStart(
  api: ApiClient,
  adminToken: string,
  customerToken: string,
  tracker: CleanupTracker,
  overrides: Partial<CreateEventInput> = {},
  tickets = 1,
): Promise<{ event: EventDto; booking: BookingDto; startsAtMs: number; serverDate?: string }> {
  const attempts = [4500, 8000];
  for (let i = 0; i < attempts.length; i += 1) {
    const startsAtMs = Date.now() + attempts[i];
    const payload = buildEventPayload({
      ...overrides,
      startsAt: new Date(startsAtMs).toISOString(),
    });
    const created = await api.createEvent(adminToken, payload);
    expect(created.status, `createEvent failed: ${created.rawText}`).toBe(201);
    const event = created.body.event as EventDto;
    tracker.trackEvent(event.id);

    const booked = await api.bookTickets(customerToken, event.id, tickets);
    if (booked.status === 201 && booked.body.booking) {
      return {
        event,
        booking: booked.body.booking,
        startsAtMs,
        serverDate: created.headers.date,
      };
    }
    if (i === attempts.length - 1) {
      throw new Error(`createAndBookBeforeStart failed (${booked.status}): ${booked.rawText}`);
    }
  }
  throw new Error('Unreachable retry state');
}

export class CleanupTracker {
  private readonly eventIds = new Set<string>();

  trackEvent(id: string | undefined): void {
    if (id) {
      this.eventIds.add(id);
    }
  }

  async cleanup(api: ApiClient): Promise<void> {
    if (this.eventIds.size === 0) {
      return;
    }
    let adminToken: string;
    try {
      adminToken = await api.loginAsAdmin();
    } catch {
      return;
    }

    const ids = Array.from(this.eventIds);
    this.eventIds.clear();
    for (const id of ids) {
      try {
        const res = await api.deleteEvent(adminToken, id);
        // 200 deleted, 404 already deleted, 409 EVENT_HAS_BOOKINGS (ON DELETE RESTRICT) are all safe
        if (![200, 404, 409].includes(res.status)) {
          // Best-effort cleanup
        }
      } catch {
        // Ignore transient cleanup failure
      }
    }
  }
}
