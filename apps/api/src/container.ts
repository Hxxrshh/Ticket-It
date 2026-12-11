import type { RequestHandler } from 'express';
import type jwt from 'jsonwebtoken';
import type { Pool as PgPool } from 'pg';
import { getEnv } from './config/env.js';
import { AuthController } from './controllers/auth.controller.js';
import { HealthController } from './controllers/health.controller.js';
import { getPool, pingDatabase } from './db/pool.js';
import type {
  IHealthChecker,
  IPasswordHasher,
  ITokenService,
  IUserRepository,
} from './domain/ports.js';
import { createAuthenticate } from './middleware/authenticate.js';
import { PgUserRepository } from './repositories/pg-user.repository.js';
import { AuthService } from './services/auth.service.js';
import { BcryptPasswordHasher, JwtTokenService } from './services/security.adapters.js';

export interface AppContainer {
  pool: PgPool;
  corsOrigins: string[];
  healthChecker: IHealthChecker;
  userRepository: IUserRepository;
  passwordHasher: IPasswordHasher;
  tokenService: ITokenService;
  authService: AuthService;
  healthController: HealthController;
  authController: AuthController;
  authenticate: RequestHandler;
}

export interface ContainerOverrides {
  pool?: PgPool;
  corsOrigins?: string[];
  healthChecker?: IHealthChecker;
  userRepository?: IUserRepository;
  passwordHasher?: IPasswordHasher;
  tokenService?: ITokenService;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const env = getEnv();
  const pool = overrides.pool ?? getPool();
  const corsOrigins = overrides.corsOrigins ?? env.CORS_ORIGINS;
  const healthChecker: IHealthChecker = overrides.healthChecker ?? {
    isDatabaseReady: () => pingDatabase(pool),
  };

  const userRepository = overrides.userRepository ?? new PgUserRepository(pool);
  const passwordHasher = overrides.passwordHasher ?? new BcryptPasswordHasher(10);
  const tokenService =
    overrides.tokenService ??
    new JwtTokenService(env.JWT_SECRET, env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn']);

  const authService = new AuthService(userRepository, passwordHasher, tokenService);
  const healthController = new HealthController(healthChecker);
  const authController = new AuthController(authService);
  const authenticate = createAuthenticate(tokenService);

  return {
    pool,
    corsOrigins,
    healthChecker,
    userRepository,
    passwordHasher,
    tokenService,
    authService,
    healthController,
    authController,
    authenticate,
  };
}
