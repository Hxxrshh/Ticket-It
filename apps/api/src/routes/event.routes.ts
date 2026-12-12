import { Router, type RequestHandler } from 'express';
import type { EventController } from '../controllers/event.controller.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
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

  return router;
}
