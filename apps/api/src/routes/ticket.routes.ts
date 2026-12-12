import { Router, type RequestHandler } from 'express';
import type { TicketController } from '../controllers/ticket.controller.js';
import { validate } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/common.schemas.js';

export function createTicketRouter(deps: {
  ticketController: TicketController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.use(deps.authenticate);

  router.get('/me', deps.ticketController.listMine);
  router.get('/:id', validate({ params: uuidParamSchema }), deps.ticketController.getById);
  router.get('/:id/pdf', validate({ params: uuidParamSchema }), deps.ticketController.downloadPdf);

  return router;
}
