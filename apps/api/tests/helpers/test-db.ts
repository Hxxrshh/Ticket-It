import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';
import type { Pool as PgPool } from 'pg';
import { runMigrations } from '../../src/db/migrate.js';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadEnvFiles(): void {
  const apiEnvPath = path.resolve(__dirname, '../../.env');
  const rootEnvPath = path.resolve(__dirname, '../../../../.env');
  dotenv.config({ path: apiEnvPath, override: false });
  dotenv.config({ path: rootEnvPath, override: false });
}

let testPool: PgPool | null = null;
let schemaInitialized = false;

export function getTestDatabaseUrl(): string {
  loadEnvFiles();
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is required for integration tests');
  }
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run integration tests against non-test database "${dbName}"`);
  }
  return url;
}

export function getTestPool(): PgPool {
  if (!testPool) {
    testPool = new Pool({
      connectionString: getTestDatabaseUrl(),
      max: 10,
    });
  }
  return testPool;
}

export async function ensureTestSchema(): Promise<void> {
  if (schemaInitialized) {
    return;
  }
  const pool = getTestPool();
  await runMigrations(pool);
  schemaInitialized = true;
}

export async function resetTestDb(): Promise<void> {
  await ensureTestSchema();
  const pool = getTestPool();
  await pool.query(
    'TRUNCATE TABLE tickets, payment_orders, seat_reservations, event_seats, venue_seats, venue_sections, venues, bookings, events, users RESTART IDENTITY CASCADE',
  );
}

export async function closeTestPool(): Promise<void> {
  if (testPool) {
    await testPool.end();
    testPool = null;
    schemaInitialized = false;
  }
}
