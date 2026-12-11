import { normalizeEmail, type SafeUser, toSafeUser } from '../domain/entities.js';
import { ConflictError, UnauthorizedError } from '../domain/errors.js';
import type { IPasswordHasher, ITokenService, IUserRepository } from '../domain/ports.js';

const DUMMY_PASSWORD_HASH =
  '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uW7rH0nZ2q3hU0oV8Q7rZ6y4vW5zS';

export interface RegisterCommand {
  email: string;
  password: string;
  name?: string | null;
}

export interface LoginCommand {
  email: string;
  password: string;
}

export class AuthService {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly passwordHasher: IPasswordHasher,
    private readonly tokenService: ITokenService,
  ) {}

  async register(input: RegisterCommand): Promise<{ user: SafeUser }> {
    const email = normalizeEmail(input.email);
    const trimmedName = typeof input.name === 'string' ? input.name.trim() : '';
    const name = trimmedName.length > 0 ? trimmedName : null;

    const existing = await this.userRepository.findByEmail(email);
    if (existing) {
      throw new ConflictError('An account with this email already exists', 'EMAIL_ALREADY_EXISTS');
    }

    const passwordHash = await this.passwordHasher.hash(input.password);
    const created = await this.userRepository.create({
      email,
      name,
      passwordHash,
      role: 'customer',
    });

    return { user: toSafeUser(created) };
  }

  async login(input: LoginCommand): Promise<{ token: string; user: SafeUser }> {
    const email = normalizeEmail(input.email);
    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      await this.passwordHasher.verify(input.password, DUMMY_PASSWORD_HASH);
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const valid = await this.passwordHasher.verify(input.password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const token = this.tokenService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return { token, user: toSafeUser(user) };
  }
}
