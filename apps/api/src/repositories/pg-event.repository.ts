import type { Pool as PgPool } from 'pg';
import { isPgErrorCode } from '../db/pool.js';
import type { EventEntity } from '../domain/entities.js';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import type {
  CreateEventRecord,
  EventSearchFilters,
  IEventRepository,
  PaginatedEventEntities,
  UpdateEventRecord,
} from '../domain/ports.js';

export interface EventRow {
  id: string;
  event_code: string;
  name: string;
  venue: string;
  category: string;
  starts_at: Date;
  ticket_price: string | number;
  seats_available: number;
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
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

const EVENT_COLUMNS = `id, event_code, name, venue, category, starts_at, ticket_price, seats_available, created_at, updated_at`;

export class PgEventRepository implements IEventRepository {
  constructor(private readonly pool: PgPool) {}

  async create(input: CreateEventRecord): Promise<EventEntity> {
    try {
      const res = await this.pool.query<EventRow>(
        `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${EVENT_COLUMNS}`,
        [
          input.eventCode,
          input.name,
          input.venue,
          input.category,
          input.startsAt,
          input.ticketPrice,
          input.seatsAvailable,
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
      throw error;
    }
  }

  async findById(id: string): Promise<EventEntity | null> {
    const res = await this.pool.query<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapEventRow(res.rows[0]) : null;
  }

  async update(id: string, input: UpdateEventRecord): Promise<EventEntity> {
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

    sets.push('updated_at = NOW()');
    params.push(id);

    try {
      const res = await this.pool.query<EventRow>(
        `UPDATE events
         SET ${sets.join(', ')}
         WHERE id = $${params.length}
         RETURNING ${EVENT_COLUMNS}`,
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
          'Cannot delete an event with existing bookings',
          'EVENT_HAS_BOOKINGS',
        );
      }
      throw error;
    }
  }

  async addSeats(id: string, seats: number): Promise<EventEntity> {
    const res = await this.pool.query<EventRow>(
      `UPDATE events
       SET seats_available = seats_available + $1, updated_at = NOW()
       WHERE id = $2
       RETURNING ${EVENT_COLUMNS}`,
      [seats, id],
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }
    return mapEventRow(res.rows[0]);
  }

  async listUpcoming(
    now: Date,
    page: number,
    pageSize: number,
  ): Promise<PaginatedEventEntities> {
    return this.executePaginatedQuery('starts_at >= $1', [now], page, pageSize);
  }

  async search(filters: EventSearchFilters): Promise<PaginatedEventEntities> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters.name) {
      params.push(`%${escapeLikePattern(filters.name)}%`);
      conditions.push(`name ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (filters.venue) {
      params.push(`%${escapeLikePattern(filters.venue)}%`);
      conditions.push(`venue ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (filters.category) {
      params.push(filters.category);
      conditions.push(`LOWER(category) = LOWER($${params.length})`);
    }
    if (filters.from) {
      params.push(filters.from);
      conditions.push(`starts_at >= $${params.length}`);
    }
    if (filters.to) {
      params.push(filters.to);
      conditions.push(`starts_at <= $${params.length}`);
    }
    if (filters.minPrice !== undefined) {
      params.push(filters.minPrice);
      conditions.push(`ticket_price >= $${params.length}`);
    }
    if (filters.maxPrice !== undefined) {
      params.push(filters.maxPrice);
      conditions.push(`ticket_price <= $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? conditions.join(' AND ') : 'TRUE';
    return this.executePaginatedQuery(whereClause, params, filters.page, filters.pageSize);
  }

  private async executePaginatedQuery(
    whereClause: string,
    params: unknown[],
    page: number,
    pageSize: number,
  ): Promise<PaginatedEventEntities> {
    const countRes = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM events WHERE ${whereClause}`,
      params,
    );
    const total = Number(countRes.rows[0]?.total ?? 0);
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    const offset = (page - 1) * pageSize;

    const listParams = [...params, pageSize, offset];
    const rowsRes = await this.pool.query<EventRow>(
      `SELECT ${EVENT_COLUMNS}
       FROM events
       WHERE ${whereClause}
       ORDER BY starts_at ASC, created_at ASC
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
