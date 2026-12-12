import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { Pool as PgPool } from 'pg';
import { getEnv } from '../config/env.js';
import { closePool, getPool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);

export interface SeedOptions {
  adminEmail?: string;
  adminPassword?: string;
  seedSampleEvents?: boolean;
}

export interface SeedResult {
  adminEmail: string;
  seededEvents: number;
}

interface SampleEventSeed {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  daysFromNow: number;
  ticketPrice: number;
  seatsAvailable: number;
}

const SAMPLE_EVENTS: SampleEventSeed[] = [
  {
    eventCode: 'TKT-MUSIC-101',
    name: 'Midnight Synthwave Live',
    venue: 'Neon Echo Arena',
    category: 'Music',
    daysFromNow: 7,
    ticketPrice: 59.0,
    seatsAvailable: 120,
  },
  {
    eventCode: 'TKT-TECH-202',
    name: 'Cloud & Distributed Systems Summit',
    venue: 'Horizon Convention Center',
    category: 'Conference',
    daysFromNow: 14,
    ticketPrice: 149.0,
    seatsAvailable: 80,
  },
  {
    eventCode: 'TKT-COMEDY-303',
    name: 'Late Night Stand-Up Showcase',
    venue: 'Velvet Room Theater',
    category: 'Comedy',
    daysFromNow: 21,
    ticketPrice: 35.0,
    seatsAvailable: 45,
  },
  {
    eventCode: 'TKT-SPORT-404',
    name: 'Metro Championship Finals',
    venue: 'Grand Civic Stadium',
    category: 'Sports',
    daysFromNow: 30,
    ticketPrice: 85.0,
    seatsAvailable: 200,
  },
];

export async function seedDatabase(
  pool: PgPool,
  options: SeedOptions = {},
): Promise<SeedResult> {
  const env = options.adminEmail && options.adminPassword ? null : getEnv();
  const adminEmail = (options.adminEmail ?? env!.SEED_ADMIN_EMAIL).trim().toLowerCase();
  const adminPassword = options.adminPassword ?? env!.SEED_ADMIN_PASSWORD;
  const seedSampleEvents = options.seedSampleEvents ?? true;

  const passwordHash = await bcrypt.hash(adminPassword, 10);

  await pool.query(
    `INSERT INTO users (email, name, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [adminEmail, 'Ticket-It Admin', passwordHash],
  );

  let seededEvents = 0;
  if (seedSampleEvents) {
    for (const event of SAMPLE_EVENTS) {
      const startsAt = new Date(Date.now() + event.daysFromNow * 24 * 60 * 60 * 1000);
      const res = await pool.query(
        `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (event_code) DO NOTHING`,
        [
          event.eventCode,
          event.name,
          event.venue,
          event.category,
          startsAt,
          event.ticketPrice,
          event.seatsAvailable,
        ],
      );
      seededEvents += res.rowCount ?? 0;
    }

    // Seed an idempotent assigned-seating venue and allocate seats to Midnight Synthwave Live
    const existingVenue = await pool.query<{ id: string }>(
      `SELECT id FROM venues WHERE name = 'Grand Lyric Theater' LIMIT 1`,
    );
    let venueId = existingVenue.rows[0]?.id;
    if (!venueId) {
      const vRes = await pool.query<{ id: string }>(
        `INSERT INTO venues (name, address, city, state, country, timezone)
         VALUES ('Grand Lyric Theater', '42 Symphony Blvd', 'Bengaluru', 'KA', 'India', 'Asia/Kolkata')
         RETURNING id`,
      );
      venueId = vRes.rows[0].id;

      const secSpecs = [
        { name: 'VIP', desc: 'Front row stage-side lounge', order: 1, rows: ['A', 'B'], cols: 6, yBase: 0, accessibleRow: 'A' },
        { name: 'Gold', desc: 'Center orchestra seating', order: 2, rows: ['C', 'D'], cols: 8, yBase: 110, accessibleRow: '' },
        { name: 'Balcony', desc: 'Elevated panoramic tier', order: 3, rows: ['E', 'F'], cols: 8, yBase: 220, accessibleRow: '' },
      ];

      for (const spec of secSpecs) {
        const sRes = await pool.query<{ id: string }>(
          `INSERT INTO venue_sections (venue_id, name, description, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (venue_id, name) DO UPDATE SET description = EXCLUDED.description
           RETURNING id`,
          [venueId, spec.name, spec.desc, spec.order],
        );
        const sectionId = sRes.rows[0].id;

        for (let rIdx = 0; rIdx < spec.rows.length; rIdx += 1) {
          const rowLabel = spec.rows[rIdx];
          for (let col = 1; col <= spec.cols; col += 1) {
            const isAccessible = spec.accessibleRow === rowLabel && (col === 1 || col === spec.cols);
            await pool.query(
              `INSERT INTO venue_seats (section_id, row_label, seat_number, seat_label, x_position, y_position, seat_type, is_accessible)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT (section_id, row_label, seat_number) DO NOTHING`,
              [
                sectionId,
                rowLabel,
                col,
                `${rowLabel}-${col}`,
                (col - 1) * 44,
                spec.yBase + rIdx * 44,
                isAccessible ? 'accessible' : 'standard',
                isAccessible,
              ],
            );
          }
        }
      }
    }

    const musicEv = await pool.query<{ id: string }>(
      `SELECT id FROM events WHERE event_code = 'TKT-MUSIC-101' LIMIT 1`,
    );
    if (musicEv.rows[0]) {
      const musicId = musicEv.rows[0].id;
      const allocatedCount = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM event_seats WHERE event_id = $1`,
        [musicId],
      );
      if (Number(allocatedCount.rows[0]?.count ?? 0) === 0) {
        const vSeats = await pool.query<{
          id: string;
          section_name: string;
          row_label: string;
          seat_number: number;
          seat_label: string;
          x_position: number;
          y_position: number;
          seat_type: string;
          is_accessible: boolean;
        }>(
          `SELECT vs.id, sec.name AS section_name, vs.row_label, vs.seat_number, vs.seat_label,
                  vs.x_position, vs.y_position, vs.seat_type, vs.is_accessible
           FROM venue_seats vs
           JOIN venue_sections sec ON sec.id = vs.section_id
           WHERE sec.venue_id = $1`,
          [venueId],
        );

        for (const vs of vSeats.rows) {
          const price = vs.section_name === 'VIP' ? 2499 : vs.section_name === 'Gold' ? 1499 : 899;
          await pool.query(
            `INSERT INTO event_seats (
               event_id, venue_seat_id, section_name_snapshot, row_label_snapshot,
               seat_number_snapshot, seat_label_snapshot, x_position_snapshot,
               y_position_snapshot, seat_type_snapshot, is_accessible_snapshot,
               price, currency
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'INR')
             ON CONFLICT (event_id, venue_seat_id) DO NOTHING`,
            [
              musicId,
              vs.id,
              vs.section_name,
              vs.row_label,
              vs.seat_number,
              vs.seat_label,
              vs.x_position,
              vs.y_position,
              vs.seat_type,
              vs.is_accessible,
              price,
            ],
          );
        }

        await pool.query(
          `UPDATE events
           SET venue_id = $1,
               venue = 'Grand Lyric Theater',
               description = 'Headline analog synthwave live concert featuring tiered VIP lounge, center orchestra, and panoramic balcony seating.',
               seats_available = $2,
               ticket_price = 899,
               currency = 'INR'
           WHERE id = $3`,
          [venueId, vSeats.rows.length, musicId],
        );
      }
    }

    // Seed Demonstration Stadium Venue + allocate to TKT-SPORT-404
    const existingStadium = await pool.query<{ id: string }>(
      `SELECT id FROM venues WHERE name = 'Grand Civic Stadium (Demo)' LIMIT 1`,
    );
    let stadiumId = existingStadium.rows[0]?.id;
    if (!stadiumId) {
      const stadiumLayout = {
        viewBoxWidth: 1200,
        viewBoxHeight: 840,
        fieldLabel: 'CENTER PITCH',
        fieldShape: 'oval',
        gates: [
          { label: 'Gate A (North)', x: 600, y: 12 },
          { label: 'Gate B (East)', x: 1185, y: 420 },
          { label: 'Gate C (South)', x: 600, y: 832 },
          { label: 'Gate D (West)', x: 15, y: 420 },
        ],
        landmarks: [
          { label: 'Main Scoreboard', x: 600, y: 255 },
          { label: 'Players Tunnel', x: 600, y: 585 },
        ],
      };

      const vRes = await pool.query<{ id: string }>(
        `INSERT INTO venues (name, address, city, state, country, timezone, venue_type, layout_config)
         VALUES ('Grand Civic Stadium (Demo)', '100 Championship Blvd', 'Mumbai', 'MH', 'India', 'Asia/Kolkata', 'stadium', $1::jsonb)
         RETURNING id`,
        [JSON.stringify(stadiumLayout)],
      );
      stadiumId = vRes.rows[0].id;

      const stadiumSections = [
        {
          name: 'North Upper',
          standName: 'North Stand',
          tier: 'upper',
          category: 'general',
          colorHex: '#0EA5E9',
          sortOrder: 1,
          geometry: { x: 260, y: 20, width: 680, height: 90, standPosition: 'north' },
          rows: ['NU1', 'NU2'],
          cols: 10,
          price: 999,
          seatType: 'standard',
          accessible: false,
        },
        {
          name: 'North Lower',
          standName: 'North Stand',
          tier: 'lower',
          category: 'premium',
          colorHex: '#2563EB',
          sortOrder: 2,
          geometry: { x: 260, y: 120, width: 680, height: 110, standPosition: 'north' },
          rows: ['NL1', 'NL2'],
          cols: 10,
          price: 1799,
          seatType: 'premium',
          accessible: false,
        },
        {
          name: 'South VIP Pavilion',
          standName: 'South Stand',
          tier: 'vip',
          category: 'vip',
          colorHex: '#D97706',
          sortOrder: 3,
          geometry: { x: 260, y: 610, width: 440, height: 110, standPosition: 'south' },
          rows: ['VIP1', 'VIP2'],
          cols: 8,
          price: 3499,
          seatType: 'vip',
          accessible: false,
        },
        {
          name: 'South Accessible Zone',
          standName: 'South Stand',
          tier: 'lower',
          category: 'accessible',
          colorHex: '#0D9488',
          sortOrder: 4,
          geometry: { x: 720, y: 610, width: 220, height: 110, standPosition: 'south' },
          rows: ['ACC1', 'ACC2'],
          cols: 4,
          price: 1299,
          seatType: 'accessible',
          accessible: true,
        },
        {
          name: 'South Upper',
          standName: 'South Stand',
          tier: 'upper',
          category: 'general',
          colorHex: '#0EA5E9',
          sortOrder: 5,
          geometry: { x: 260, y: 730, width: 680, height: 90, standPosition: 'south' },
          rows: ['SU1', 'SU2'],
          cols: 10,
          price: 999,
          seatType: 'standard',
          accessible: false,
        },
        {
          name: 'East Stand',
          standName: 'East Stand',
          tier: 'lower',
          category: 'general',
          colorHex: '#10B981',
          sortOrder: 6,
          geometry: { x: 970, y: 240, width: 200, height: 360, standPosition: 'east' },
          rows: ['E1', 'E2', 'E3', 'E4'],
          cols: 5,
          price: 1299,
          seatType: 'standard',
          accessible: false,
        },
        {
          name: 'West Stand',
          standName: 'West Stand',
          tier: 'lower',
          category: 'general',
          colorHex: '#8B5CF6',
          sortOrder: 7,
          geometry: { x: 30, y: 240, width: 200, height: 360, standPosition: 'west' },
          rows: ['W1', 'W2', 'W3', 'W4'],
          cols: 5,
          price: 1299,
          seatType: 'standard',
          accessible: false,
        },
      ];

      for (const spec of stadiumSections) {
        const sRes = await pool.query<{ id: string }>(
          `INSERT INTO venue_sections (
             venue_id, name, description, sort_order, stand_name, tier, category, color_hex, geometry_config
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
           RETURNING id`,
          [
            stadiumId,
            spec.name,
            `${spec.standName} (${spec.tier})`,
            spec.sortOrder,
            spec.standName,
            spec.tier,
            spec.category,
            spec.colorHex,
            JSON.stringify(spec.geometry),
          ],
        );
        const secId = sRes.rows[0].id;
        for (let rIdx = 0; rIdx < spec.rows.length; rIdx += 1) {
          const rowLabel = spec.rows[rIdx];
          for (let col = 1; col <= spec.cols; col += 1) {
            await pool.query(
              `INSERT INTO venue_seats (section_id, row_label, seat_number, seat_label, x_position, y_position, seat_type, is_accessible)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT DO NOTHING`,
              [
                secId,
                rowLabel,
                col,
                `${rowLabel}-${col}`,
                (col - 1) * 32,
                rIdx * 32,
                spec.seatType,
                spec.accessible,
              ],
            );
          }
        }
      }
    }

    const sportEv = await pool.query<{ id: string }>(
      `SELECT id FROM events WHERE event_code = 'TKT-SPORT-404' LIMIT 1`,
    );
    if (sportEv.rows[0] && stadiumId) {
      const sportId = sportEv.rows[0].id;
      const allocCount = await pool.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM event_seats WHERE event_id = $1`,
        [sportId],
      );
      if (Number(allocCount.rows[0]?.count ?? 0) === 0) {
        const stSeats = await pool.query<{
          id: string;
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
          `SELECT vs.id, sec.name AS section_name, sec.stand_name, sec.tier, sec.category,
                  vs.row_label, vs.seat_number, vs.seat_label, vs.x_position, vs.y_position,
                  vs.seat_type, vs.is_accessible
           FROM venue_seats vs
           JOIN venue_sections sec ON sec.id = vs.section_id
           WHERE sec.venue_id = $1`,
          [stadiumId],
        );

        const priceBySection: Record<string, number> = {
          'South VIP Pavilion': 3499,
          'North Lower': 1799,
          'East Stand': 1299,
          'West Stand': 1299,
          'South Accessible Zone': 1299,
          'North Upper': 999,
          'South Upper': 999,
        };

        for (const vs of stSeats.rows) {
          const price = priceBySection[vs.section_name] ?? 999;
          await pool.query(
            `INSERT INTO event_seats (
               event_id, venue_seat_id, section_name_snapshot, row_label_snapshot,
               seat_number_snapshot, seat_label_snapshot, x_position_snapshot,
               y_position_snapshot, seat_type_snapshot, is_accessible_snapshot,
               price, currency, stand_name_snapshot, tier_snapshot, section_category_snapshot
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'INR', $12, $13, $14)
             ON CONFLICT (event_id, venue_seat_id) DO NOTHING`,
            [
              sportId,
              vs.id,
              vs.section_name,
              vs.row_label,
              vs.seat_number,
              vs.seat_label,
              vs.x_position,
              vs.y_position,
              vs.seat_type,
              vs.is_accessible,
              price,
              vs.stand_name,
              vs.tier,
              vs.category,
            ],
          );
        }

        await pool.query(
          `UPDATE events
           SET venue_id = $1,
               venue = 'Grand Civic Stadium (Demo)',
               description = 'Championship stadium match with 4 directional stands, VIP Pavilion, upper/lower tiers, and accessible seating.',
               seats_available = $2,
               ticket_price = 999,
               currency = 'INR'
           WHERE id = $3`,
          [stadiumId, stSeats.rows.length, sportId],
        );
      }
    }
  }

  return {
    adminEmail,
    seededEvents,
  };
}

const isDirectExecution =
  typeof process.argv[1] === 'string' && path.resolve(process.argv[1]) === __filename;

if (isDirectExecution) {
  const pool = getPool();
  seedDatabase(pool)
    .then(async (result) => {
      console.log(
        `Seeded admin (${result.adminEmail}) and ${result.seededEvents} new sample event(s).`,
      );
      await closePool();
    })
    .catch(async (error: unknown) => {
      console.error('Seed failed:', error);
      await closePool();
      process.exit(1);
    });
}
