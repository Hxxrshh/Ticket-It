import { normalizeEmail, type SafeUser, toSafeUser } from '../domain/entities.js';
import { ConflictError, ServiceUnavailableError, UnauthorizedError } from '../domain/errors.js';
import type {
  IGoogleTokenVerifier,
  IPasswordHasher,
  ITokenService,
  IUserRepository,
} from '../domain/ports.js';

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
    private readonly googleTokenVerifier?: IGoogleTokenVerifier,
  ) {}

  getAuthConfig(): { googleEnabled: boolean; googleClientId: string | null } {
    return {
      googleEnabled: Boolean(this.googleTokenVerifier?.isConfigured()),
      googleClientId: this.googleTokenVerifier?.getClientId() ?? null,
    };
  }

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
      authProvider: 'local',
    });

    return { user: toSafeUser(created) };
  }

  async login(input: LoginCommand): Promise<{ token: string; user: SafeUser }> {
    const email = normalizeEmail(input.email);
    const user = await this.userRepository.findByEmail(email);

    if (!user || !user.passwordHash) {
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

  async loginWithGoogle(input: { idToken: string }): Promise<{ token: string; user: SafeUser }> {
    if (!this.googleTokenVerifier || !this.googleTokenVerifier.isConfigured()) {
      throw new ServiceUnavailableError(
        'Google Sign-In is not configured on the server',
        'GOOGLE_AUTH_NOT_CONFIGURED',
      );
    }

    const identity = await this.googleTokenVerifier.verifyIdToken(input.idToken);
    if (!identity.emailVerified) {
      throw new UnauthorizedError(
        'Google account email address is not verified',
        'GOOGLE_EMAIL_UNVERIFIED',
      );
    }

    const normalizedEmail = normalizeEmail(identity.email);
    let user = this.userRepository.findByGoogleSub
      ? await this.userRepository.findByGoogleSub(identity.sub)
      : null;

    if (!user) {
      const existingByEmail = await this.userRepository.findByEmail(normalizedEmail);
      if (existingByEmail) {
        if (existingByEmail.googleSub && existingByEmail.googleSub !== identity.sub) {
          throw new ConflictError(
            'Email is already linked to a different Google account',
            'GOOGLE_ACCOUNT_MISMATCH',
          );
        }
        if (this.userRepository.linkGoogleAccount) {
          user = await this.userRepository.linkGoogleAccount(
            existingByEmail.id,
            identity.sub,
            identity.name,
          );
        } else {
          user = existingByEmail;
        }
      } else {
        user = await this.userRepository.create({
          email: normalizedEmail,
          name: identity.name,
          passwordHash: null,
          role: 'customer',
          authProvider: 'google',
          googleSub: identity.sub,
        });
      }
    }

    const token = this.tokenService.sign({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return { token, user: toSafeUser(user) };
  }
}
