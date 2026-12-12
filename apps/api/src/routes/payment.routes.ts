import { Router, type RequestHandler } from 'express';
import type { PaymentController } from '../controllers/payment.controller.js';
import { validate } from '../middleware/validate.js';
import {
  createPaymentOrderSchema,
  failPaymentSchema,
  verifyPaymentSchema,
} from '../validators/payment.schemas.js';

export function createPaymentRouter(deps: {
  paymentController: PaymentController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.post(
    '/orders',
    deps.authenticate,
    validate({ body: createPaymentOrderSchema }),
    deps.paymentController.createOrder,
  );

  router.post(
    '/verify',
    deps.authenticate,
    validate({ body: verifyPaymentSchema }),
    deps.paymentController.verifyPayment,
  );

  router.post(
    '/fail',
    deps.authenticate,
    validate({ body: failPaymentSchema }),
    deps.paymentController.failPayment,
  );

  router.post('/webhook', deps.paymentController.webhook);

  return router;
}
