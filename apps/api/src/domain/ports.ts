import type { AuthTokenPayload, User, UserRole } from './entities.js';

export interface IHealthChecker {
  isDatabaseReady(): Promise<boolean>;
}

export interface CreateUserRecord {
  email: string;
  name: string | null;
  passwordHash: string;
  role: UserRole;
}

export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  create(input: CreateUserRecord): Promise<User>;
}

export interface IPasswordHasher {
  hash(plainText: string): Promise<string>;
  verify(plainText: string, passwordHash: string): Promise<boolean>;
}

export interface ITokenService {
  sign(payload: AuthTokenPayload): string;
  verify(token: string): AuthTokenPayload;
}

export interface IClock {
  now(): Date;
}
