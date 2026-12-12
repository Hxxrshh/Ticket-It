import { Router, type RequestHandler } from 'express';
import type { BookingController } from '../controllers/booking.controller.js';
import { validate } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/common.schemas.js';

export function createBookingRouter(deps: {
  bookingController: BookingController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.use(deps.authenticate);

  router.get('/me', deps.bookingController.myBookings);
  router.post(
    '/:id/cancel',
    validate({ params: uuidParamSchema }),
    deps.bookingController.cancel,
  );

  return router;
}
