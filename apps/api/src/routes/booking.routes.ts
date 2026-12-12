import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller.js';
import { validate } from '../middleware/validate.js';
import { bookingListQuerySchema, createHoldSchema } from '../validators/booking.schemas.js';
import { uuidParamSchema } from '../validators/common.schemas.js';

export function createBookingRouter(deps: {
  bookingController: BookingController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.use(deps.authenticate);

  router.get('/me', validate({ query: bookingListQuerySchema }), deps.bookingController.myBookings);
  router.post('/holds', validate({ body: createHoldSchema }), deps.bookingController.createHold);
  router.get('/:id', validate({ params: uuidParamSchema }), deps.bookingController.getById);
  router.delete('/:id/hold', validate({ params: uuidParamSchema }), deps.bookingController.releaseHold);
  router.post(
    '/:id/cancel',
    validate({ params: uuidParamSchema }),
    deps.bookingController.cancel,
  );

  return router;
}
