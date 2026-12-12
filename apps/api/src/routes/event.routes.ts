import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller.js';
import type { EventController } from '../controllers/event.controller.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { bookTicketsSchema } from '../validators/booking.schemas.js';
import { uuidParamSchema } from '../validators/common.schemas.js';
import {
  addSeatsSchema,
  createEventSchema,
  eventListQuerySchema,
  eventSearchQuerySchema,
  updateEventSchema,
} from '../validators/event.schemas.js';

export function createEventRouter(deps: {
  eventController: EventController;
  bookingController: BookingController;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}): Router {
  const router = Router();
  const requireAdmin = authorize('admin');
  const withOptionalAuth: RequestHandler = deps.optionalAuthenticate ?? ((_req, _res, next) => next());

  // Public event discovery & seat availability (no login required)
  router.get(
    '/',
    withOptionalAuth,
    validate({ query: eventListQuerySchema }),
    deps.eventController.listUpcoming,
  );
  router.get(
    '/search',
    withOptionalAuth,
    validate({ query: eventSearchQuerySchema }),
    deps.eventController.search,
  );
  router.get(
    '/:id',
    withOptionalAuth,
    validate({ params: uuidParamSchema }),
    deps.eventController.getDetail,
  );
  router.get(
    '/:id/seats',
    withOptionalAuth,
    validate({ params: uuidParamSchema }),
    deps.eventController.getSeats,
  );

  // Authenticated & Admin-protected endpoints
  router.post(
    '/',
    deps.authenticate,
    requireAdmin,
    validate({ body: createEventSchema }),
    deps.eventController.create,
  );
  router.put(
    '/:id',
    deps.authenticate,
    requireAdmin,
    validate({ params: uuidParamSchema, body: updateEventSchema }),
    deps.eventController.update,
  );
  router.delete(
    '/:id',
    deps.authenticate,
    requireAdmin,
    validate({ params: uuidParamSchema }),
    deps.eventController.remove,
  );
  router.post(
    '/:id/add-seats',
    deps.authenticate,
    requireAdmin,
    validate({ params: uuidParamSchema, body: addSeatsSchema }),
    deps.eventController.addSeats,
  );
  router.post(
    '/:id/book',
    deps.authenticate,
    validate({ params: uuidParamSchema, body: bookTicketsSchema }),
    deps.bookingController.book,
  );

  return router;
}
