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
