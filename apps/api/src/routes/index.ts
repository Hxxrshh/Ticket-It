import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import type { BookingController } from '../controllers/booking.controller.js';
import type { EventController } from '../controllers/event.controller.js';
import { createAuthRouter } from './auth.routes.js';
import { createBookingRouter } from './booking.routes.js';
import { createEventRouter } from './event.routes.js';

export interface ApiRouterDeps {
  authController: AuthController;
  eventController: EventController;
  bookingController: BookingController;
  authenticate: RequestHandler;
  authRateLimiter?: RequestHandler;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.use('/auth', createAuthRouter(deps.authController, deps.authRateLimiter));
  router.use(
    '/events',
    createEventRouter({
      eventController: deps.eventController,
      bookingController: deps.bookingController,
      authenticate: deps.authenticate,
    }),
  );
  router.use(
    '/bookings',
    createBookingRouter({
      bookingController: deps.bookingController,
      authenticate: deps.authenticate,
    }),
  );

  return router;
}
