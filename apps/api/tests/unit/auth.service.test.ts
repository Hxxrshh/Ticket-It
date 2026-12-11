import { describe, expect, it } from 'vitest';
import { ConflictError, UnauthorizedError } from '../../src/domain/errors.js';
import { AuthService } from '../../src/services/auth.service.js';
import { FakePasswordHasher, FakeTokenService, InMemoryUserRepository } from '../helpers/fakes.js';

describe('AuthService (unit)', () => {
  function setup() {
    const userRepo = new InMemoryUserRepository();
    const passwordHasher = new FakePasswordHasher();
    const tokenService = new FakeTokenService();
    const authService = new AuthService(userRepo, passwordHasher, tokenService);
    return { userRepo, passwordHasher, tokenService, authService };
  }

  it('registers a customer, normalizes email, hashes password, and strips passwordHash', async () => {
    const { authService, userRepo } = setup();

    const result = await authService.register({
      email: '  Jane.Doe@Example.COM ',
      password: 'StrongPassword123!',
      name: '  Jane Doe ',
    });

    expect(result.user.email).toBe('jane.doe@example.com');
    expect(result.user.name).toBe('Jane Doe');
    expect(result.user.role).toBe('customer');
    expect('passwordHash' in result.user).toBe(false);

    const stored = await userRepo.findByEmail('jane.doe@example.com');
    expect(stored?.passwordHash).toBe('hashed:StrongPassword123!');
  });

  it('rejects duplicate email registration (case-insensitive) with ConflictError', async () => {
    const { authService } = setup();

    await authService.register({
      email: 'duplicate@example.com',
      password: 'StrongPassword123!',
    });

    await expect(
      authService.register({
        email: '  DUPLICATE@Example.COM ',
        password: 'AnotherPassword123!',
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'EMAIL_ALREADY_EXISTS',
    });
  });

  it('logs in valid user and returns signed token plus SafeUser', async () => {
    const { authService, tokenService } = setup();

    await authService.register({
      email: 'customer@example.com',
      password: 'Password123!',
      name: 'Customer',
    });

    const loginResult = await authService.login({
      email: ' CUSTOMER@Example.COM ',
      password: 'Password123!',
    });

    expect(loginResult.user.email).toBe('customer@example.com');
    expect(loginResult.user.role).toBe('customer');
    expect('passwordHash' in loginResult.user).toBe(false);

    const claims = tokenService.verify(loginResult.token);
    expect(claims).toEqual({
      sub: loginResult.user.id,
      email: 'customer@example.com',
      role: 'customer',
    });
  });

  it('returns identical generic 401 UnauthorizedError for unknown email and wrong password', async () => {
    const { authService } = setup();

    await authService.register({
      email: 'real@example.com',
      password: 'CorrectPassword123!',
    });

    let unknownErr: unknown;
    try {
      await authService.login({ email: 'missing@example.com', password: 'CorrectPassword123!' });
    } catch (err) {
      unknownErr = err;
    }

    let wrongPassErr: unknown;
    try {
      await authService.login({ email: 'real@example.com', password: 'WrongPassword123!' });
    } catch (err) {
      wrongPassErr = err;
    }

    expect(unknownErr).toBeInstanceOf(UnauthorizedError);
    expect(wrongPassErr).toBeInstanceOf(UnauthorizedError);
    expect((unknownErr as UnauthorizedError).code).toBe('INVALID_CREDENTIALS');
    expect((wrongPassErr as UnauthorizedError).code).toBe('INVALID_CREDENTIALS');
    expect((unknownErr as UnauthorizedError).message).toBe(
      (wrongPassErr as UnauthorizedError).message,
    );
  });

  it('keeps ConflictError distinct when repository raises duplicate conflict', async () => {
    const { userRepo, passwordHasher, tokenService } = setup();
    await userRepo.create({
      email: 'race@example.com',
      name: null,
      passwordHash: 'hashed:Password123!',
      role: 'customer',
    });

    const authService = new AuthService(userRepo, passwordHasher, tokenService);
    await expect(
      authService.register({ email: 'race@example.com', password: 'Password123!' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
