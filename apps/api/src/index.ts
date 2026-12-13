import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { getPool } from './db/pool.js';

const env = getEnv();
const pool = getPool();
const app = createApp({ pool, corsOrigins: env.CORS_ORIGINS });

export default app;
