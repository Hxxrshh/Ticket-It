import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '../../src/validators/auth.schemas.js';

describe('Auth Zod schemas', () => {
  it('normalizes email and name on registerSchema and strips extra role field', () => {
    const parsed = registerSchema.parse({
      email: '  Alex.Rivera@Example.COM  ',
      password: 'Password123!',
      name: '  Alex Rivera  ',
      role: 'admin',
    });

    expect(parsed).toEqual({
      email: 'alex.rivera@example.com',
      password: 'Password123!',
      name: 'Alex Rivera',
    });
    expect('role' in parsed).toBe(false);
  });

  it('converts blank name to null and rejects invalid registration payloads', () => {
    const parsed = registerSchema.parse({
      email: 'user@example.com',
      password: 'Password123!',
      name: '   ',
    });
    expect(parsed.name).toBeNull();

    expect(() =>
      registerSchema.parse({ email: 'not-an-email', password: 'Password123!' }),
    ).toThrow();
    expect(() =>
      registerSchema.parse({ email: 'user@example.com', password: 'short' }),
    ).toThrow();
  });

  it('normalizes email on loginSchema and rejects empty password', () => {
    const parsed = loginSchema.parse({
      email: ' USER@Example.COM ',
      password: 'Password123!',
    });

    expect(parsed).toEqual({
      email: 'user@example.com',
      password: 'Password123!',
    });

    expect(() => loginSchema.parse({ email: 'bad', password: 'Password123!' })).toThrow();
    expect(() => loginSchema.parse({ email: 'user@example.com', password: '' })).toThrow();
  });
});
