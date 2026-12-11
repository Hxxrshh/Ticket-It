import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { AuthTokenPayload, UserRole } from '../domain/entities.js';
import { UnauthorizedError } from '../domain/errors.js';
import type { IClock, IPasswordHasher, ITokenService } from '../domain/ports.js';

function isUserRole(value: unknown): value is UserRole {
  return value === 'customer' || value === 'admin';
}

export class BcryptPasswordHasher implements IPasswordHasher {
  constructor(private readonly rounds = 10) {}

  async hash(plainText: string): Promise<string> {
    return bcrypt.hash(plainText, this.rounds);
  }

  async verify(plainText: string, passwordHash: string): Promise<boolean> {
    return bcrypt.compare(plainText, passwordHash);
  }
}

export class JwtTokenService implements ITokenService {
  constructor(
    private readonly secret: string,
    private readonly expiresIn: jwt.SignOptions['expiresIn'],
  ) {
    if (!secret || secret.length < 16) {
      throw new Error('JwtTokenService requires a secret of at least 16 characters');
    }
  }

  sign(payload: AuthTokenPayload): string {
    return jwt.sign(payload, this.secret, {
      algorithm: 'HS256',
      expiresIn: this.expiresIn,
    });
  }

  verify(token: string): AuthTokenPayload {
    try {
      const decoded = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
      });

      if (typeof decoded !== 'object' || decoded === null) {
        throw new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN');
      }

      const sub = (decoded as Record<string, unknown>).sub;
      const email = (decoded as Record<string, unknown>).email;
      const role = (decoded as Record<string, unknown>).role;

      if (typeof sub !== 'string' || typeof email !== 'string' || !isUserRole(role)) {
        throw new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN');
      }

      return { sub, email, role };
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        throw error;
      }
      throw new UnauthorizedError('Invalid or expired token', 'INVALID_TOKEN');
    }
  }
}

export class SystemClock implements IClock {
  now(): Date {
    return new Date();
  }
}
