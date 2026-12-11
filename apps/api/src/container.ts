import type { Pool as PgPool } from 'pg';
import { getEnv } from './config/env.js';
import { HealthController } from './controllers/health.controller.js';
import { getPool, pingDatabase } from './db/pool.js';
import type { IHealthChecker } from './domain/ports.js';

export interface AppContainer {
  pool: PgPool;
  corsOrigins: string[];
  healthChecker: IHealthChecker;
  healthController: HealthController;
}

export interface ContainerOverrides {
  pool?: PgPool;
  corsOrigins?: string[];
  healthChecker?: IHealthChecker;
}

export function createContainer(overrides: ContainerOverrides = {}): AppContainer {
  const env = getEnv();
  const pool = overrides.pool ?? getPool();
  const corsOrigins = overrides.corsOrigins ?? env.CORS_ORIGINS;
  const healthChecker: IHealthChecker = overrides.healthChecker ?? {
    isDatabaseReady: () => pingDatabase(pool),
  };
  const healthController = new HealthController(healthChecker);

  return {
    pool,
    corsOrigins,
    healthChecker,
    healthController,
  };
}
