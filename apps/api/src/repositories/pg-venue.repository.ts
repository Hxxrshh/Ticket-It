import type { Pool as PgPool } from 'pg';
import { isPgErrorCode, withTransaction } from '../db/pool.js';
import {
  type SectionGeometryConfig,
  type VenueEntity,
  type VenueLayoutConfig,
  type VenueLayoutDto,
  type VenueSeatEntity,
  type VenueSectionEntity,
  type VenueSectionWithSeatsDto,
  type VenueType,
  toVenueDto,
} from '../domain/entities.js';
import { ConflictError, NotFoundError } from '../domain/errors.js';
import type {
  BulkSeatGenerationInput,
  CreateSectionRecord,
  CreateVenueRecord,
  IVenueRepository,
  UpdateVenueRecord,
} from '../domain/ports.js';

interface VenueRow {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  venue_type?: VenueType;
  layout_config?: VenueLayoutConfig;
  created_at: Date;
  updated_at: Date;
}

interface SectionRow {
  id: string;
  venue_id: string;
  name: string;
  description: string;
  sort_order: number;
  stand_name?: string;
  tier?: string;
  category?: string;
  color_hex?: string;
  geometry_config?: SectionGeometryConfig;
}

interface SeatRow {
  id: string;
  section_id: string;
  row_label: string;
  seat_number: number;
  seat_label: string;
  x_position: number;
  y_position: number;
  seat_type: string;
  is_accessible: boolean;
}

export function mapVenueRow(row: VenueRow): VenueEntity {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    city: row.city,
    state: row.state,
    country: row.country,
    timezone: row.timezone,
    venueType: row.venue_type ?? 'standard',
    layoutConfig: row.layout_config ?? {},
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapSectionRow(row: SectionRow): VenueSectionEntity {
  return {
    id: row.id,
    venueId: row.venue_id,
    name: row.name,
    description: row.description,
    sortOrder: Number(row.sort_order),
    standName: row.stand_name ?? '',
    tier: row.tier ?? 'main',
    category: row.category ?? 'standard',
    colorHex: row.color_hex ?? '#3B82F6',
    geometryConfig: row.geometry_config ?? {},
  };
}

function mapSeatRow(row: SeatRow): VenueSeatEntity {
  return {
    id: row.id,
    sectionId: row.section_id,
    rowLabel: row.row_label,
    seatNumber: Number(row.seat_number),
    seatLabel: row.seat_label,
    xPosition: Number(row.x_position),
    yPosition: Number(row.y_position),
    seatType: row.seat_type,
    isAccessible: Boolean(row.is_accessible),
  };
}

const VENUE_COLUMNS = `id, name, address, city, state, country, timezone, venue_type, layout_config, created_at, updated_at`;

export class PgVenueRepository implements IVenueRepository {
  constructor(private readonly pool: PgPool) {}

  async createVenue(input: CreateVenueRecord): Promise<VenueEntity> {
    const res = await this.pool.query<VenueRow>(
      `INSERT INTO venues (name, address, city, state, country, timezone, venue_type, layout_config)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING ${VENUE_COLUMNS}`,
      [
        input.name,
        input.address,
        input.city,
        input.state ?? '',
        input.country ?? '',
        input.timezone ?? 'UTC',
        input.venueType ?? 'standard',
        JSON.stringify(input.layoutConfig ?? {}),
      ],
    );
    return mapVenueRow(res.rows[0]);
  }

  async listVenues(): Promise<VenueEntity[]> {
    const res = await this.pool.query<VenueRow>(
      `SELECT ${VENUE_COLUMNS} FROM venues ORDER BY name ASC, created_at DESC`,
    );
    return res.rows.map(mapVenueRow);
  }

  async findVenueById(id: string): Promise<VenueEntity | null> {
    const res = await this.pool.query<VenueRow>(
      `SELECT ${VENUE_COLUMNS} FROM venues WHERE id = $1 LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapVenueRow(res.rows[0]) : null;
  }

  async updateVenue(id: string, input: UpdateVenueRecord): Promise<VenueEntity> {
    const sets: string[] = [];
    const params: unknown[] = [];

    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };

    if (input.name !== undefined) push('name', input.name);
    if (input.address !== undefined) push('address', input.address);
    if (input.city !== undefined) push('city', input.city);
    if (input.state !== undefined) push('state', input.state);
    if (input.country !== undefined) push('country', input.country);
    if (input.timezone !== undefined) push('timezone', input.timezone);
    if (input.venueType !== undefined) push('venue_type', input.venueType);
    if (input.layoutConfig !== undefined) {
      push('layout_config', JSON.stringify(input.layoutConfig));
    }

    if (sets.length === 0) {
      const existing = await this.findVenueById(id);
      if (!existing) throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
      return existing;
    }

    sets.push('updated_at = NOW()');
    params.push(id);

    const res = await this.pool.query<VenueRow>(
      `UPDATE venues SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING ${VENUE_COLUMNS}`,
      params,
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
    }
    return mapVenueRow(res.rows[0]);
  }

  async createSection(input: CreateSectionRecord): Promise<VenueSectionEntity> {
    const venue = await this.findVenueById(input.venueId);
    if (!venue) {
      throw new NotFoundError('Venue not found', 'VENUE_NOT_FOUND');
    }

    try {
      const res = await this.pool.query<SectionRow>(
        `INSERT INTO venue_sections (
           venue_id, name, description, sort_order, stand_name, tier, category, color_hex, geometry_config
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
         RETURNING id, venue_id, name, description, sort_order, stand_name, tier, category, color_hex, geometry_config`,
        [
          input.venueId,
          input.name,
          input.description ?? '',
          input.sortOrder ?? 0,
          input.standName ?? '',
          input.tier ?? 'main',
          input.category ?? 'standard',
          input.colorHex ?? '#3B82F6',
          JSON.stringify(input.geometryConfig ?? {}),
        ],
      );
      return mapSectionRow(res.rows[0]);
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ConflictError(
          'A section with this name already exists in this venue',
          'SECTION_EXISTS',
        );
      }
      throw error;
    }
  }

  async bulkCreateSeats(input: BulkSeatGenerationInput): Promise<VenueSeatEntity[]> {
    return withTransaction(this.pool, async (client) => {
      const secRes = await client.query<SectionRow>(
        `SELECT id, venue_id, name, description, sort_order
         FROM venue_sections
         WHERE id = $1 AND venue_id = $2
         LIMIT 1`,
        [input.sectionId, input.venueId],
      );
      if (secRes.rows.length === 0) {
        throw new NotFoundError('Venue section not found', 'SECTION_NOT_FOUND');
      }

      const startX = input.startX ?? 0;
      const startY = input.startY ?? 0;
      const xStep = input.xStep ?? 44;
      const yStep = input.yStep ?? 44;
      const seatType = input.seatType ?? 'standard';
      const accessibleRows = new Set((input.accessibleRows ?? []).map((r) => r.trim().toUpperCase()));
      const accessibleNums = new Set(input.accessibleSeatNumbers ?? []);

      const values: unknown[] = [];
      const placeholders: string[] = [];

      input.rows.forEach((rawRow, rowIdx) => {
        const rowLabel = rawRow.trim();
        for (let seatNum = 1; seatNum <= input.seatsPerRow; seatNum += 1) {
          const seatLabel = `${rowLabel}-${seatNum}`;
          const xPos = startX + (seatNum - 1) * xStep;
          const yPos = startY + rowIdx * yStep;
          const isAccessible =
            accessibleRows.has(rowLabel.toUpperCase()) || accessibleNums.has(seatNum);

          const base = values.length;
          values.push(
            input.sectionId,
            rowLabel,
            seatNum,
            seatLabel,
            xPos,
            yPos,
            isAccessible ? 'accessible' : seatType,
            isAccessible,
          );
          placeholders.push(
            `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`,
          );
        }
      });

      if (placeholders.length === 0) {
        return [];
      }

      try {
        const res = await client.query<SeatRow>(
          `INSERT INTO venue_seats (
             section_id, row_label, seat_number, seat_label,
             x_position, y_position, seat_type, is_accessible
           )
           VALUES ${placeholders.join(', ')}
           RETURNING id, section_id, row_label, seat_number, seat_label, x_position, y_position, seat_type, is_accessible`,
          values,
        );
        return res.rows.map(mapSeatRow);
      } catch (error) {
        if (isPgErrorCode(error, '23505')) {
          throw new ConflictError(
            'One or more seat positions already exist in this section',
            'SEAT_ALREADY_EXISTS',
          );
        }
        throw error;
      }
    });
  }

  async getVenueLayout(venueId: string): Promise<VenueLayoutDto | null> {
    const venue = await this.findVenueById(venueId);
    if (!venue) return null;

    const sectionsRes = await this.pool.query<SectionRow>(
      `SELECT id, venue_id, name, description, sort_order, stand_name, tier, category, color_hex, geometry_config
       FROM venue_sections
       WHERE venue_id = $1
       ORDER BY sort_order ASC, name ASC`,
      [venueId],
    );

    const seatsRes = await this.pool.query<SeatRow>(
      `SELECT vs.id, vs.section_id, vs.row_label, vs.seat_number, vs.seat_label,
              vs.x_position, vs.y_position, vs.seat_type, vs.is_accessible
       FROM venue_seats vs
       JOIN venue_sections sec ON sec.id = vs.section_id
       WHERE sec.venue_id = $1
       ORDER BY sec.sort_order ASC, vs.row_label ASC, vs.seat_number ASC`,
      [venueId],
    );

    const seatsBySection = new Map<string, VenueSeatEntity[]>();
    for (const row of seatsRes.rows) {
      const seat = mapSeatRow(row);
      const list = seatsBySection.get(seat.sectionId) ?? [];
      list.push(seat);
      seatsBySection.set(seat.sectionId, list);
    }

    const sections: VenueSectionWithSeatsDto[] = sectionsRes.rows.map((secRow) => {
      const sec = mapSectionRow(secRow);
      return {
        id: sec.id,
        venueId: sec.venueId,
        name: sec.name,
        description: sec.description,
        sortOrder: sec.sortOrder,
        standName: sec.standName ?? '',
        tier: sec.tier ?? 'main',
        category: sec.category ?? 'standard',
        colorHex: sec.colorHex ?? '#3B82F6',
        geometryConfig: sec.geometryConfig ?? {},
        seats: seatsBySection.get(sec.id) ?? [],
      };
    });

    return {
      venue: toVenueDto(venue),
      sections,
    };
  }
}
