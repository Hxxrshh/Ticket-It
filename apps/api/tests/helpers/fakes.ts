import { randomUUID } from 'node:crypto';
import type { AuthTokenPayload, User } from '../../src/domain/entities.js';
import { ConflictError, UnauthorizedError } from '../../src/domain/errors.js';
import type {
  CreateUserRecord,
  IClock,
  IPasswordHasher,
  ITokenService,
  IUserRepository,
} from '../../src/domain/ports.js';

export class InMemoryUserRepository implements IUserRepository {
  private readonly usersById = new Map<string, User>();

  async findByEmail(email: string): Promise<User | null> {
    const normalized = email.trim().toLowerCase();
    for (const user of this.usersById.values()) {
      if (user.email === normalized) {
        return user;
      }
    }
    return null;
  }

  async findById(id: string): Promise<User | null> {
    return this.usersById.get(id) ?? null;
  }

  async findByGoogleSub(googleSub: string): Promise<User | null> {
    for (const user of this.usersById.values()) {
      if (user.googleSub === googleSub) return user;
    }
    return null;
  }

  async linkGoogleAccount(
    userId: string,
    googleSub: string,
    name: string | null,
  ): Promise<User> {
    const existing = this.usersById.get(userId);
    if (!existing) throw new Error('User not found');
    const updated: User = {
      ...existing,
      googleSub,
      authProvider: existing.passwordHash ? 'hybrid' : 'google',
      name: existing.name ?? name,
    };
    this.usersById.set(userId, updated);
    return updated;
  }

  async create(input: CreateUserRecord): Promise<User> {
    const existing = await this.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
    }
    const user: User = {
      id: randomUUID(),
      email: input.email.trim().toLowerCase(),
      name: input.name,
      passwordHash: input.passwordHash,
      role: input.role,
      authProvider: input.authProvider ?? 'local',
      googleSub: input.googleSub ?? null,
      createdAt: new Date(),
    };
    this.usersById.set(user.id, user);
    return user;
  }
}

export class FakePasswordHasher implements IPasswordHasher {
  async hash(plainText: string): Promise<string> {
    return `hashed:${plainText}`;
  }

  async verify(plainText: string, passwordHash: string): Promise<boolean> {
    return passwordHash === `hashed:${plainText}`;
  }
}

export class FakeTokenService implements ITokenService {
  sign(payload: AuthTokenPayload): string {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  }

  verify(token: string): AuthTokenPayload {
    try {
      const decoded = JSON.parse(
        Buffer.from(token, 'base64url').toString('utf8'),
      ) as Partial<AuthTokenPayload>;
      if (
        typeof decoded.sub !== 'string' ||
        typeof decoded.email !== 'string' ||
        (decoded.role !== 'customer' && decoded.role !== 'admin')
      ) {
        throw new Error('Invalid claims');
      }
      return {
        sub: decoded.sub,
        email: decoded.email,
        role: decoded.role,
      };
    } catch {
      throw new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN');
    }
  }
}

export class FixedClock implements IClock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  setNow(next: Date): void {
    this.current = new Date(next.getTime());
  }
}
