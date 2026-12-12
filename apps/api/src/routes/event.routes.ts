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
}): Router {
  const router = Router();
  const requireAdmin = authorize('admin');

  router.use(deps.authenticate);

  router.get('/', validate({ query: eventListQuerySchema }), deps.eventController.listUpcoming);
  router.get('/search', validate({ query: eventSearchQuerySchema }), deps.eventController.search);

  router.post(
    '/',
    requireAdmin,
    validate({ body: createEventSchema }),
    deps.eventController.create,
  );
  router.put(
    '/:id',
    requireAdmin,
    validate({ params: uuidParamSchema, body: updateEventSchema }),
    deps.eventController.update,
  );
  router.delete(
    '/:id',
    requireAdmin,
    validate({ params: uuidParamSchema }),
    deps.eventController.remove,
  );
  router.post(
    '/:id/add-seats',
    requireAdmin,
    validate({ params: uuidParamSchema, body: addSeatsSchema }),
    deps.eventController.addSeats,
  );
  router.post(
    '/:id/book',
    validate({ params: uuidParamSchema, body: bookTicketsSchema }),
    deps.bookingController.book,
  );

  return router;
}
