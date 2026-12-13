import type { Pool as PgPool } from 'pg';
import { isPgErrorCode } from '../db/pool.js';
import { normalizeEmail, type AuthProvider, type User, type UserRole } from '../domain/entities.js';
import { ConflictError } from '../domain/errors.js';
import type { CreateUserRecord, IUserRepository } from '../domain/ports.js';

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  password_hash: string | null;
  role: UserRole;
  auth_provider: AuthProvider;
  google_sub: string | null;
  created_at: Date;
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    role: row.role,
    authProvider: row.auth_provider ?? 'local',
    googleSub: row.google_sub ?? null,
    createdAt: new Date(row.created_at),
  };
}

const USER_COLUMNS = `id, email, name, password_hash, role, auth_provider, google_sub, created_at`;

export class PgUserRepository implements IUserRepository {
  constructor(private readonly pool: PgPool) {}

  async findByEmail(email: string): Promise<User | null> {
    const normalized = normalizeEmail(email);
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS}
       FROM users
       WHERE email = $1
       LIMIT 1`,
      [normalized],
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async findById(id: string): Promise<User | null> {
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS}
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async findByGoogleSub(googleSub: string): Promise<User | null> {
    const res = await this.pool.query<UserRow>(
      `SELECT ${USER_COLUMNS}
       FROM users
       WHERE google_sub = $1
       LIMIT 1`,
      [googleSub],
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async linkGoogleAccount(
    userId: string,
    googleSub: string,
    name: string | null,
  ): Promise<User> {
    try {
      const res = await this.pool.query<UserRow>(
        `UPDATE users
         SET google_sub = $2,
             auth_provider = CASE WHEN password_hash IS NOT NULL THEN 'hybrid' ELSE 'google' END,
             name = COALESCE(name, $3)
         WHERE id = $1
         RETURNING ${USER_COLUMNS}`,
        [userId, googleSub, name],
      );
      return mapUserRow(res.rows[0]);
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ConflictError(
          'This Google account is already linked to another user',
          'GOOGLE_ACCOUNT_ALREADY_LINKED',
        );
      }
      throw error;
    }
  }

  async create(input: CreateUserRecord): Promise<User> {
    const normalizedEmail = normalizeEmail(input.email);
    try {
      const res = await this.pool.query<UserRow>(
        `INSERT INTO users (email, name, password_hash, role, auth_provider, google_sub)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${USER_COLUMNS}`,
        [
          normalizedEmail,
          input.name,
          input.passwordHash,
          input.role,
          input.authProvider ?? 'local',
          input.googleSub ?? null,
        ],
      );
      return mapUserRow(res.rows[0]);
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
      }
      throw error;
    }
  }
}
