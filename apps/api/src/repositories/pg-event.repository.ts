import type { Pool as PgPool } from 'pg';
import { isPgErrorCode, withTransaction } from '../db/pool.js';
import {
  toEventDto,
  toVenueDto,
  type EventDetailDto,
  type EventEntity,
  type EventLifecycleStatus,
  type EventSeatDto,
  type EventSectionSummaryDto,
} from '../domain/entities.js';
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors.js';
import type {
  AllocateEventSeatsResult,
  AllocateSectionPriceInput,
  CreateEventRecord,
  EventSearchFilters,
  EventSortOption,
  IEventRepository,
  PaginatedEventEntities,
  UpdateEventRecord,
} from '../domain/ports.js';
import { mapVenueRow } from './pg-venue.repository.js';

export interface EventRow {
  id: string;
  event_code: string;
  name: string;
  venue: string;
  category: string;
  starts_at: Date;
  ticket_price: string | number;
  seats_available: number;
  venue_id?: string | null;
  description?: string;
  image_url?: string | null;
  status?: EventLifecycleStatus;
  currency?: string;
  created_at: Date;
  updated_at: Date;
}

export function mapEventRow(row: EventRow): EventEntity {
  return {
    id: row.id,
    eventCode: row.event_code,
    name: row.name,
    venue: row.venue,
    category: row.category,
    startsAt: new Date(row.starts_at),
    ticketPrice: Number(row.ticket_price),
    seatsAvailable: Number(row.seats_available),
    venueId: row.venue_id ?? null,
    description: row.description ?? '',
    imageUrl: row.image_url ?? null,
    status: row.status ?? 'published',
    currency: row.currency ?? 'INR',
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function buildOrderBy(sort?: EventSortOption): string {
  switch (sort) {
    case 'price_asc':
      return 'e.ticket_price ASC, e.starts_at ASC';
    case 'price_desc':
      return 'e.ticket_price DESC, e.starts_at ASC';
    case 'seats_desc':
      return 'e.seats_available DESC, e.starts_at ASC';
    case 'soonest':
    default:
      return 'e.starts_at ASC, e.created_at ASC';
  }
}

export const EVENT_COLUMNS = `e.id, e.event_code, e.name, e.venue, e.category, e.starts_at, e.ticket_price, e.seats_available, e.venue_id, e.description, e.image_url, e.status, e.currency, e.created_at, e.updated_at`;

const RETURNING_EVENT_COLUMNS = `id, event_code, name, venue, category, starts_at, ticket_price, seats_available, venue_id, description, image_url, status, currency, created_at, updated_at`;

export class PgEventRepository implements IEventRepository {
  constructor(private readonly pool: PgPool) {}

  async create(input: CreateEventRecord): Promise<EventEntity> {
    try {
      const res = await this.pool.query<EventRow>(
        `INSERT INTO events (
           event_code, name, venue, category, starts_at, ticket_price, seats_available,
           venue_id, description, image_url, status, currency
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING ${RETURNING_EVENT_COLUMNS}`,
        [
          input.eventCode,
          input.name,
          input.venue,
          input.category,
          input.startsAt,
          input.ticketPrice,
          input.seatsAvailable,
          input.venueId ?? null,
          input.description ?? '',
          input.imageUrl ?? null,
          input.status ?? 'published',
          input.currency ?? 'INR',
        ],
      );
      return mapEventRow(res.rows[0]);
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ConflictError(
          'An event with this event code already exists',
          'EVENT_CODE_EXISTS',
        );
      }
      if (isPgErrorCode(error, '23503')) {
        throw new NotFoundError('Referenced venue not found', 'VENUE_NOT_FOUND');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<EventEntity | null> {
    const res = await this.pool.query<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapEventRow(res.rows[0]) : null;
  }

  async findDetailById(id: string, includeUnpublished = false): Promise<EventDetailDto | null> {
    const event = await this.findById(id);
    if (!event) return null;
    if (!includeUnpublished && (event.status ?? 'published') !== 'published') {
      return null;
    }

    let venueDetails = null;
    const sectionMetaMap = new Map<
      string,
      { colorHex: string; geometryConfig: Record<string, unknown>; standName: string; tier: string; category: string }
    >();
    if (event.venueId) {
      const venueRes = await this.pool.query(
        `SELECT id, name, address, city, state, country, timezone, venue_type, layout_config, created_at, updated_at
         FROM venues WHERE id = $1 LIMIT 1`,
        [event.venueId],
      );
      if (venueRes.rows[0]) {
        venueDetails = toVenueDto(mapVenueRow(venueRes.rows[0]));
      }
      const vSecRes = await this.pool.query<{
        name: string;
        stand_name: string;
        tier: string;
        category: string;
        color_hex: string;
        geometry_config: Record<string, unknown>;
      }>(
        `SELECT name, stand_name, tier, category, color_hex, geometry_config
         FROM venue_sections WHERE venue_id = $1`,
        [event.venueId],
      );
      for (const sec of vSecRes.rows) {
        sectionMetaMap.set(sec.name, {
          standName: sec.stand_name ?? '',
          tier: sec.tier ?? 'main',
          category: sec.category ?? 'standard',
          colorHex: sec.color_hex ?? '#3B82F6',
          geometryConfig: sec.geometry_config ?? {},
        });
      }
    }

    const seats = await this.getEventSeats(id);
    const sectionMap = new Map<string, EventSectionSummaryDto>();

    for (const s of seats) {
      const existing = sectionMap.get(s.sectionName);
      const isAvail = s.status === 'available' ? 1 : 0;
      const meta = sectionMetaMap.get(s.sectionName);
      if (!existing) {
        sectionMap.set(s.sectionName, {
          sectionName: s.sectionName,
          standName: s.standName || meta?.standName || '',
          tier: s.tier || meta?.tier || 'main',
          category: s.sectionCategory || meta?.category || 'standard',
          colorHex: meta?.colorHex ?? '#3B82F6',
          geometryConfig: (meta?.geometryConfig ?? {}) as EventSectionSummaryDto['geometryConfig'],
          price: s.price,
          currency: s.currency,
          totalSeats: 1,
          availableSeats: isAvail,
        });
      } else {
        existing.totalSeats += 1;
        existing.availableSeats += isAvail;
        if (s.price < existing.price) {
          existing.price = s.price;
        }
      }
    }

    const sections = Array.from(sectionMap.values());
    const availableAssignedSeats = seats.filter((s) => s.status === 'available').length;
    const startingPrice =
      seats.length > 0 ? Math.min(...seats.map((s) => s.price)) : event.ticketPrice;

    return {
      event: toEventDto(event),
      venueDetails,
      sections,
      totalAssignedSeats: seats.length,
      availableAssignedSeats,
      startingPrice,
    };
  }

  async update(id: string, input: UpdateEventRecord): Promise<EventEntity> {
    if (input.seatsAvailable !== undefined) {
      const assignedCheck = await this.pool.query<{ is_assigned: boolean }>(
        `SELECT (e.venue_id IS NOT NULL OR EXISTS(SELECT 1 FROM event_seats es WHERE es.event_id = e.id)) AS is_assigned
         FROM events e WHERE e.id = $1 LIMIT 1`,
        [id],
      );
      if (assignedCheck.rows[0]?.is_assigned) {
        throw new ConflictError(
          'Cannot manually edit seatsAvailable for an assigned-seat event; manage seats via venue allocation',
          'ASSIGNED_SEATING_MANAGED',
        );
      }
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    const pushField = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };

    if (input.eventCode !== undefined) pushField('event_code', input.eventCode);
    if (input.name !== undefined) pushField('name', input.name);
    if (input.venue !== undefined) pushField('venue', input.venue);
    if (input.category !== undefined) pushField('category', input.category);
    if (input.startsAt !== undefined) pushField('starts_at', input.startsAt);
    if (input.ticketPrice !== undefined) pushField('ticket_price', input.ticketPrice);
    if (input.seatsAvailable !== undefined) pushField('seats_available', input.seatsAvailable);
    if (input.venueId !== undefined) pushField('venue_id', input.venueId);
    if (input.description !== undefined) pushField('description', input.description);
    if (input.imageUrl !== undefined) pushField('image_url', input.imageUrl);
    if (input.status !== undefined) pushField('status', input.status);
    if (input.currency !== undefined) pushField('currency', input.currency);

    if (sets.length === 0) {
      const existing = await this.findById(id);
      if (!existing) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
      return existing;
    }

    sets.push('updated_at = NOW()');
    params.push(id);

    try {
      const res = await this.pool.query<EventRow>(
        `UPDATE events
         SET ${sets.join(', ')}
         WHERE id = $${params.length}
         RETURNING ${RETURNING_EVENT_COLUMNS}`,
        params,
      );
      if (res.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
      return mapEventRow(res.rows[0]);
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ConflictError(
          'An event with this event code already exists',
          'EVENT_CODE_EXISTS',
        );
      }
      if (isPgErrorCode(error, '23503')) {
        throw new NotFoundError('Referenced venue not found', 'VENUE_NOT_FOUND');
      }
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    try {
      const res = await this.pool.query('DELETE FROM events WHERE id = $1 RETURNING id', [id]);
      if (res.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
    } catch (error) {
      if (isPgErrorCode(error, '23503')) {
        throw new ConflictError(
          'Cannot delete event because bookings exist for it',
          'EVENT_HAS_BOOKINGS',
        );
      }
      throw error;
    }
  }

  async addSeats(id: string, seats: number): Promise<EventEntity> {
    return withTransaction(this.pool, async (client) => {
      const lockRes = await client.query<{ id: string; is_assigned: boolean }>(
        `SELECT e.id,
                (e.venue_id IS NOT NULL OR EXISTS(SELECT 1 FROM event_seats es WHERE es.event_id = e.id)) AS is_assigned
         FROM events e
         WHERE e.id = $1
         FOR UPDATE`,
        [id],
      );
      if (lockRes.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }
      if (lockRes.rows[0].is_assigned) {
        throw new ConflictError(
          'Cannot manually add seats to an assigned-seat event; manage seats via venue allocation',
          'ASSIGNED_SEATING_MANAGED',
        );
      }

      const res = await client.query<EventRow>(
        `UPDATE events
         SET seats_available = seats_available + $1, updated_at = NOW()
         WHERE id = $2
         RETURNING ${RETURNING_EVENT_COLUMNS}`,
        [seats, id],
      );
      return mapEventRow(res.rows[0]);
    });
  }

  async listUpcoming(
    now: Date,
    page: number,
    pageSize: number,
    options?: { includeAll?: boolean; sort?: EventSortOption },
  ): Promise<PaginatedEventEntities> {
    const conditions = ['e.starts_at >= $1'];
    if (!options?.includeAll) {
      conditions.push(`e.status = 'published'`);
    }
    return this.executePaginatedQuery(
      conditions.join(' AND '),
      [now],
      page,
      pageSize,
      options?.sort,
    );
  }

  async search(filters: EventSearchFilters): Promise<PaginatedEventEntities> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!filters.includePast) {
      params.push(filters.now ?? new Date());
      conditions.push(`e.starts_at >= $${params.length}`);
    }
    if (!filters.includeAll) {
      conditions.push(`e.status = 'published'`);
    }
    if (filters.name) {
      params.push(`%${escapeLikePattern(filters.name)}%`);
      conditions.push(`e.name ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (filters.venue) {
      params.push(`%${escapeLikePattern(filters.venue)}%`);
      conditions.push(`e.venue ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (filters.location) {
      params.push(`%${escapeLikePattern(filters.location)}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(e.venue ILIKE ${p} ESCAPE '\\' OR COALESCE(v.city, '') ILIKE ${p} ESCAPE '\\' OR COALESCE(v.address, '') ILIKE ${p} ESCAPE '\\')`,
      );
    }
    if (filters.category) {
      params.push(filters.category);
      conditions.push(`LOWER(e.category) = LOWER($${params.length})`);
    }
    if (filters.from) {
      params.push(filters.from);
      conditions.push(`e.starts_at >= $${params.length}`);
    }
    if (filters.to) {
      params.push(filters.to);
      conditions.push(`e.starts_at <= $${params.length}`);
    }
    if (filters.minPrice !== undefined) {
      params.push(filters.minPrice);
      conditions.push(`e.ticket_price >= $${params.length}`);
    }
    if (filters.maxPrice !== undefined) {
      params.push(filters.maxPrice);
      conditions.push(`e.ticket_price <= $${params.length}`);
    }
    if (filters.onlyAvailable) {
      conditions.push(`e.seats_available > 0`);
    }

    const whereClause = conditions.length > 0 ? conditions.join(' AND ') : 'TRUE';
    return this.executePaginatedQuery(
      whereClause,
      params,
      filters.page,
      filters.pageSize,
      filters.sort,
    );
  }

  async allocateSeats(
    eventId: string,
    input: { venueId: string; sectionPrices: AllocateSectionPriceInput[]; currency?: string },
  ): Promise<AllocateEventSeatsResult> {
    return withTransaction(this.pool, async (client) => {
      const evRes = await client.query<EventRow>(
        `SELECT ${EVENT_COLUMNS} FROM events e WHERE e.id = $1 FOR UPDATE`,
        [eventId],
      );
      if (evRes.rows.length === 0) {
        throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
      }

      const venueRes = await client.query<{ id: string; name: string }>(
        'SELECT id, name FROM venues WHERE id = $1 LIMIT 1',
        [input.venueId],
      );
      if (venueRes.rows.length === 0) {
        throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
      }

      // Guard against converting events with active general-admission bookings
      const gaRes = await client.query<{ id: string }>(
        `SELECT b.id
         FROM bookings b
         WHERE b.event_id = $1
           AND b.booking_status IN ('confirmed', 'pending_payment')
           AND NOT EXISTS (SELECT 1 FROM seat_reservations sr WHERE sr.booking_id = b.id)
         LIMIT 1`,
        [eventId],
      );
      if (gaRes.rows.length > 0) {
        throw new ConflictError(
          'Cannot allocate assigned seats to an event with active general-admission bookings',
          'EVENT_HAS_GENERAL_BOOKINGS',
        );
      }

      // Guard against overwriting seats that have active holds or confirmed reservations
      const activeRes = await client.query<{ id: string }>(
        `SELECT sr.id
         FROM seat_reservations sr
         JOIN event_seats es ON es.id = sr.event_seat_id
         WHERE es.event_id = $1 AND sr.status IN ('held', 'confirmed')
         LIMIT 1`,
        [eventId],
      );
      if (activeRes.rows.length > 0) {
        throw new ConflictError(
          'Cannot reallocate seats while active holds or confirmed reservations exist for this event',
          'SEATS_HAVE_ACTIVE_RESERVATIONS',
        );
      }

      const eventCurrency = (evRes.rows[0].currency ?? 'INR').toUpperCase();
      const targetCurrency = (input.currency ?? eventCurrency).toUpperCase();

      if (targetCurrency !== eventCurrency) {
        const existingBookings = await client.query<{ id: string }>(
          'SELECT id FROM bookings WHERE event_id = $1 LIMIT 1',
          [eventId],
        );
        if (existingBookings.rows.length > 0) {
          throw new ConflictError(
            'Cannot change event currency after bookings exist',
            'CURRENCY_MISMATCH',
          );
        }
      }

      for (const sp of input.sectionPrices) {
        if (sp.currency && sp.currency.toUpperCase() !== targetCurrency) {
          throw new ValidationError(
            `All section prices must match the event currency (${targetCurrency})`,
            'CURRENCY_MISMATCH',
          );
        }
      }

      // Remove any historical unreserved event_seats before clean allocation
      await client.query('DELETE FROM event_seats WHERE event_id = $1', [eventId]);

      const sectionIds = input.sectionPrices.map((sp) => sp.sectionId);
      const priceMap = new Map(input.sectionPrices.map((sp) => [sp.sectionId, sp]));

      const seatsRes = await client.query<{
        id: string;
        section_id: string;
        section_name: string;
        stand_name: string;
        tier: string;
        category: string;
        row_label: string;
        seat_number: number;
        seat_label: string;
        x_position: number;
        y_position: number;
        seat_type: string;
        is_accessible: boolean;
      }>(
        `SELECT vs.id, vs.section_id, sec.name AS section_name, sec.stand_name, sec.tier, sec.category,
                vs.row_label, vs.seat_number, vs.seat_label, vs.x_position, vs.y_position,
                vs.seat_type, vs.is_accessible
         FROM venue_seats vs
         JOIN venue_sections sec ON sec.id = vs.section_id
         WHERE sec.venue_id = $1 AND vs.section_id = ANY($2::uuid[])
         ORDER BY sec.sort_order ASC, vs.row_label ASC, vs.seat_number ASC`,
        [input.venueId, sectionIds],
      );

      if (seatsRes.rows.length === 0) {
        throw new ValidationError(
          'No venue seats found for the selected sections',
          'NO_VENUE_SEATS',
        );
      }

      const defaultCurrency = targetCurrency;
      const values: unknown[] = [];
      const placeholders: string[] = [];
      let minPrice = Number.POSITIVE_INFINITY;

      for (const s of seatsRes.rows) {
        const sp = priceMap.get(s.section_id);
        if (!sp) continue;
        const curr = defaultCurrency;
        if (sp.price < minPrice) minPrice = sp.price;
        const base = values.length;
        values.push(
          eventId,
          s.id,
          s.section_name,
          s.row_label,
          s.seat_number,
          s.seat_label,
          s.x_position,
          s.y_position,
          s.seat_type,
          s.is_accessible,
          sp.price,
          curr,
          s.stand_name ?? '',
          s.tier ?? 'main',
          s.category ?? 'standard',
        );
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13}, $${base + 14}, $${base + 15})`,
        );
      }

      await client.query(
        `INSERT INTO event_seats (
           event_id, venue_seat_id, section_name_snapshot, row_label_snapshot,
           seat_number_snapshot, seat_label_snapshot, x_position_snapshot,
           y_position_snapshot, seat_type_snapshot, is_accessible_snapshot,
           price, currency, stand_name_snapshot, tier_snapshot, section_category_snapshot
         ) VALUES ${placeholders.join(', ')}`,
        values,
      );

      const updatedEventRes = await client.query<EventRow>(
        `UPDATE events
         SET venue_id = $1,
             seats_available = $2,
             ticket_price = $3,
             currency = $4,
             updated_at = NOW()
         WHERE id = $5
         RETURNING ${RETURNING_EVENT_COLUMNS}`,
        [
          input.venueId,
          seatsRes.rows.length,
          Number.isFinite(minPrice) ? minPrice : evRes.rows[0].ticket_price,
          defaultCurrency,
          eventId,
        ],
      );

      return {
        event: mapEventRow(updatedEventRes.rows[0]),
        allocatedCount: seatsRes.rows.length,
      };
    });
  }

  async getEventSeats(eventId: string): Promise<EventSeatDto[]> {
    return withTransaction(this.pool, async (client) => {
      // Expire stale held reservations using database NOW() so expired holds never block availability
      const expiredRes = await client.query<{ booking_id: string }>(
        `UPDATE seat_reservations sr
         SET status = 'released', updated_at = NOW()
         FROM event_seats es
         WHERE sr.event_seat_id = es.id
           AND es.event_id = $1
           AND sr.status = 'held'
           AND sr.expires_at <= NOW()
         RETURNING sr.booking_id`,
        [eventId],
      );

      if (expiredRes.rows.length > 0) {
        const bookingIds = Array.from(new Set(expiredRes.rows.map((r) => r.booking_id)));
        await client.query(
          `UPDATE bookings
           SET booking_status = 'expired', status = 'expired', updated_at = NOW()
           WHERE id = ANY($1::uuid[]) AND booking_status = 'pending_payment'`,
          [bookingIds],
        );

        // Sync seats_available for assigned-seat events
        await client.query(
          `UPDATE events e
           SET seats_available = (
             SELECT COUNT(*)::int
             FROM event_seats es
             LEFT JOIN seat_reservations sr
               ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
             WHERE es.event_id = e.id AND sr.id IS NULL
           ),
           updated_at = NOW()
           WHERE e.id = $1 AND EXISTS (SELECT 1 FROM event_seats WHERE event_id = $1)`,
          [eventId],
        );
      }

      const seatsRes = await client.query<{
        id: string;
        event_id: string;
        venue_seat_id: string | null;
        section_name_snapshot: string;
        stand_name_snapshot: string;
        tier_snapshot: string;
        section_category_snapshot: string;
        row_label_snapshot: string;
        seat_number_snapshot: number;
        seat_label_snapshot: string;
        x_position_snapshot: number;
        y_position_snapshot: number;
        seat_type_snapshot: string;
        is_accessible_snapshot: boolean;
        price: string | number;
        currency: string;
        reservation_status: 'held' | 'confirmed' | null;
        held_expires_at: Date | null;
      }>(
        `SELECT es.id, es.event_id, es.venue_seat_id,
                es.section_name_snapshot, es.stand_name_snapshot, es.tier_snapshot, es.section_category_snapshot,
                es.row_label_snapshot, es.seat_number_snapshot,
                es.seat_label_snapshot, es.x_position_snapshot, es.y_position_snapshot,
                es.seat_type_snapshot, es.is_accessible_snapshot, es.price, es.currency,
                sr.status AS reservation_status,
                sr.expires_at AS held_expires_at
         FROM event_seats es
         LEFT JOIN seat_reservations sr
           ON sr.event_seat_id = es.id AND sr.status IN ('held', 'confirmed')
         WHERE es.event_id = $1
         ORDER BY es.section_name_snapshot ASC, es.row_label_snapshot ASC, es.seat_number_snapshot ASC`,
        [eventId],
      );

      return seatsRes.rows.map((row) => ({
        id: row.id,
        eventId: row.event_id,
        venueSeatId: row.venue_seat_id,
        sectionName: row.section_name_snapshot,
        standName: row.stand_name_snapshot ?? '',
        tier: row.tier_snapshot ?? 'main',
        sectionCategory: row.section_category_snapshot ?? 'standard',
        rowLabel: row.row_label_snapshot,
        seatNumber: Number(row.seat_number_snapshot),
        seatLabel: row.seat_label_snapshot,
        xPosition: Number(row.x_position_snapshot),
        yPosition: Number(row.y_position_snapshot),
        seatType: row.seat_type_snapshot,
        isAccessible: Boolean(row.is_accessible_snapshot),
        price: Number(row.price),
        currency: row.currency,
        status:
          row.reservation_status === 'confirmed'
            ? 'sold'
            : row.reservation_status === 'held'
              ? 'held'
              : 'available',
        heldExpiresAt: row.held_expires_at ? new Date(row.held_expires_at).toISOString() : null,
      }));
    });
  }

  private async executePaginatedQuery(
    whereClause: string,
    params: unknown[],
    page: number,
    pageSize: number,
    sort?: EventSortOption,
  ): Promise<PaginatedEventEntities> {
    const countRes = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    const offset = (page - 1) * pageSize;

    const listParams = [...params, pageSize, offset];
    const orderBy = buildOrderBy(sort);
    const rowsRes = await this.pool.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
       FROM events e
       LEFT JOIN venues v ON v.id = e.venue_id
       WHERE ${whereClause}
       ORDER BY ${orderBy}
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    );

    return {
      events: rowsRes.rows.map(mapEventRow),
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
      },
    };
  }
}
