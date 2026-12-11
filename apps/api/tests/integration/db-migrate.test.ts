import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { withTransaction } from '../../src/db/pool.js';
import { seedDatabase } from '../../src/db/seed.js';
import { closeTestPool, getTestPool, resetTestDb } from '../helpers/test-db.js';

describe('PostgreSQL migrations, constraints, and seeding', () => {
  beforeAll(async () => {
    await runMigrations(getTestPool());
  });

  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await closeTestPool();
  });

  it('creates users, events, bookings, and schema_migrations and is idempotent', async () => {
    const pool = getTestPool();
    const tablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
       ORDER BY table_name`,
    );
    const tableNames = tablesRes.rows.map((row) => row.table_name);
    expect(tableNames).toEqual(
      expect.arrayContaining(['bookings', 'events', 'schema_migrations', 'users']),
    );

    const appliedMigrations = await pool.query<{ filename: string }>(
      'SELECT filename FROM schema_migrations ORDER BY filename',
    );
    expect(appliedMigrations.rows.map((row) => row.filename)).toContain('001_init.sql');

    const secondRun = await runMigrations(pool);
    expect(secondRun).toEqual([]);
  });

  it('rolls back a failing migration cleanly without recording it', async () => {
    const pool = getTestPool();
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ticket-it-mig-'));
    try {
      await fs.writeFile(
        path.join(tempDir, '999_broken_migration.sql'),
        'CREATE TABLE broken_temp_table (id INT); SELECT * FROM definitely_missing_table;',
        'utf8',
      );

      await expect(runMigrations(pool, tempDir)).rejects.toThrow();

      const tableRes = await pool.query<{ exists: string | null }>(
        `SELECT to_regclass('public.broken_temp_table') AS exists`,
      );
      expect(tableRes.rows[0]?.exists).toBeNull();

      const migRes = await pool.query<{ filename: string }>(
        `SELECT filename FROM schema_migrations WHERE filename = '999_broken_migration.sql'`,
      );
      expect(migRes.rows).toHaveLength(0);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('seeds admin and sample events idempotently', async () => {
    const pool = getTestPool();
    const first = await seedDatabase(pool, {
      adminEmail: 'Admin@Example.com',
      adminPassword: 'AdminPassword123!',
    });
    expect(first.adminEmail).toBe('admin@example.com');
    expect(first.seededEvents).toBeGreaterThanOrEqual(1);

    const second = await seedDatabase(pool, {
      adminEmail: 'admin@example.com',
      adminPassword: 'AdminPassword123!',
    });
    expect(second.adminEmail).toBe('admin@example.com');

    const usersRes = await pool.query<{ email: string; role: string }>(
      'SELECT email, role FROM users WHERE email = $1',
      ['admin@example.com'],
    );
    expect(usersRes.rows).toEqual([{ email: 'admin@example.com', role: 'admin' }]);
  });

  it('enforces PostgreSQL CHECK, UNIQUE, and ON DELETE RESTRICT constraints', async () => {
    const pool = getTestPool();

    const userRes = await pool.query<{ id: string }>(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ('alice@example.com', 'Alice', 'hashed', 'customer')
       RETURNING id`,
    );
    const userId = userRes.rows[0].id;

    // Duplicate user email
    await expect(
      pool.query(
        `INSERT INTO users (email, password_hash, role) VALUES ('alice@example.com', 'h', 'customer')`,
      ),
    ).rejects.toMatchObject({ code: '23505' });

    // Invalid user role CHECK
    await expect(
      pool.query(
        `INSERT INTO users (email, password_hash, role) VALUES ('bob@example.com', 'h', 'superadmin')`,
      ),
    ).rejects.toMatchObject({ code: '23514' });

    const eventRes = await pool.query<{ id: string }>(
      `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
       VALUES ('EVT-100', 'Rock Fest', 'Arena', 'Music', NOW() + INTERVAL '5 days', 50.00, 10)
       RETURNING id`,
    );
    const eventId = eventRes.rows[0].id;

    // Duplicate event_code
    await expect(
      pool.query(
        `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
         VALUES ('EVT-100', 'Other', 'Hall', 'Music', NOW() + INTERVAL '6 days', 20.00, 5)`,
      ),
    ).rejects.toMatchObject({ code: '23505' });

    // Negative ticket_price & seats_available CHECK
    await expect(
      pool.query(
        `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
         VALUES ('EVT-101', 'Bad Price', 'Hall', 'Music', NOW() + INTERVAL '6 days', -1, 5)`,
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expect(
      pool.query(
        `INSERT INTO events (event_code, name, venue, category, starts_at, ticket_price, seats_available)
         VALUES ('EVT-102', 'Bad Seats', 'Hall', 'Music', NOW() + INTERVAL '6 days', 10, -1)`,
      ),
    ).rejects.toMatchObject({ code: '23514' });

    // Invalid tickets CHECK & booking status CHECK
    await expect(
      pool.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_at_booking, total_price, status)
         VALUES ($1, $2, 0, 50.00, 0, 'confirmed')`,
        [userId, eventId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_at_booking, total_price, status)
         VALUES ($1, $2, 1, 50.00, 50.00, 'pending')`,
        [userId, eventId],
      ),
    ).rejects.toMatchObject({ code: '23514' });

    // Insert valid booking inside transaction, then verify ON DELETE RESTRICT
    await withTransaction(pool, async (client) => {
      await client.query(
        `INSERT INTO bookings (user_id, event_id, tickets, unit_price_at_booking, total_price, status)
         VALUES ($1, $2, 2, 50.00, 100.00, 'confirmed')`,
        [userId, eventId],
      );
    });

    await expect(pool.query('DELETE FROM events WHERE id = $1', [eventId])).rejects.toMatchObject({
      code: '23503',
    });
  });
});
