import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createContainer, type ContainerOverrides } from './container.js';
import { ForbiddenError } from './domain/errors.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createApiRouter } from './routes/index.js';

export function createApp(overrides: ContainerOverrides = {}): Express {
  const container = createContainer(overrides);
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(container.requestLogger);
  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        const vercelOrigins = [
          process.env.VERCEL_URL,
          process.env.VERCEL_BRANCH_URL,
          process.env.VERCEL_PROJECT_PRODUCTION_URL,
        ]
          .filter((v): v is string => Boolean(v))
          .map((v) => (v.startsWith('http') ? v : `https://${v}`));

        if (
          !origin ||
          container.corsOrigins.includes('*') ||
          container.corsOrigins.includes(origin) ||
          vercelOrigins.includes(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError('Origin not allowed by CORS', 'CORS_FORBIDDEN'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
    }),
  );
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    }),
  );

  app.get('/healthz', container.healthController.healthz);
  app.get('/readyz', container.healthController.readyz);
  app.get('/metrics', container.healthController.metrics);

  app.locals.notificationService = container.notificationService;

  app.use(
    '/api',
    createApiRouter({
      authController: container.authController,
      eventController: container.eventController,
      bookingController: container.bookingController,
      paymentController: container.paymentController,
      ticketController: container.ticketController,
      venueController: container.venueController,
      notificationController: container.notificationController,
      authenticate: container.authenticate,
      optionalAuthenticate: container.optionalAuthenticate,
      authRateLimiter: container.authRateLimiter,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
