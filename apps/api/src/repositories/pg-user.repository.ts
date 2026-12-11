import type { Pool as PgPool } from 'pg';
import type { User, UserRole } from '../domain/entities.js';
import { ConflictError } from '../domain/errors.js';
import type { CreateUserRecord, IUserRepository } from '../domain/ports.js';

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  password_hash: string;
  role: UserRole;
  created_at: Date;
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: new Date(row.created_at),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === '23505';
}

export class PgUserRepository implements IUserRepository {
  constructor(private readonly pool: PgPool) {}

  async findByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    const res = await this.pool.query<UserRow>(
      `SELECT id, email, name, password_hash, role, created_at
       FROM users
       WHERE email = $1
       LIMIT 1`,
      [normalized],
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async findById(id: string): Promise<User | null> {
    const res = await this.pool.query<UserRow>(
      `SELECT id, email, name, password_hash, role, created_at
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return res.rows[0] ? mapUserRow(res.rows[0]) : null;
  }

  async create(input: CreateUserRecord): Promise<User> {
    const normalizedEmail = input.email.trim().toLowerCase();
    try {
      const res = await this.pool.query<UserRow>(
        `INSERT INTO users (email, name, password_hash, role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, name, password_hash, role, created_at`,
        [normalizedEmail, input.name, input.passwordHash, input.role],
      );
      return mapUserRow(res.rows[0]);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
      }
      throw error;
    }
  }
}
