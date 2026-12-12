import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { closePool, getPool } from './db/pool.js';

const env = getEnv();
const pool = getPool();
const app = createApp({ pool, corsOrigins: env.CORS_ORIGINS });

app.locals.notificationService?.startWorker(5000);

const server = app.listen(env.PORT, () => {
  console.log(`Ticket-It API listening on http://localhost:${env.PORT}`);
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down gracefully...`);
  app.locals.notificationService?.stopWorker();
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
