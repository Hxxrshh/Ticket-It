import pg from 'pg';
import type { Pool as PgPool, PoolClient } from 'pg';
import { getEnv } from '../config/env.js';

const { Pool } = pg;

let sharedPool: PgPool | null = null;

export function createPool(connectionString: string, max = 10): PgPool {
  const requiresSsl = /render\.com|sslmode=require/i.test(connectionString);
  const pool = new Pool({
    connectionString,
    max,
    ...(requiresSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
  pool.on('error', (err) => {
    console.error('Idle PostgreSQL client error (pool will reconnect):', err.message);
  });
  return pool;
}

export function getPool(): PgPool {
  if (!sharedPool) {
    const env = getEnv();
    const connectionString =
      env.NODE_ENV === 'test' && env.TEST_DATABASE_URL
        ? env.TEST_DATABASE_URL
        : env.DATABASE_URL;
    sharedPool = createPool(connectionString);
  }
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    await sharedPool.end();
    sharedPool = null;
  }
}

export async function pingDatabase(pool: PgPool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}

export function isPgErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  );
}

export async function withTransaction<T>(
  pool: PgPool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore rollback errors if connection already terminated
    }
    throw error;
  } finally {
    client.release();
  }
}
