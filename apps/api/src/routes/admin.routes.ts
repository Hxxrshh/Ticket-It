import { Router, type RequestHandler } from 'express';
import type { EventController } from '../controllers/event.controller.js';
import type { NotificationController } from '../controllers/notification.controller.js';
import type { TicketController } from '../controllers/ticket.controller.js';
import type { VenueController } from '../controllers/venue.controller.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { uuidParamSchema } from '../validators/common.schemas.js';
import { listEmailJobsQuerySchema } from '../validators/notification.schemas.js';
import { scanTicketSchema } from '../validators/ticket.schemas.js';
import {
  allocateSeatsSchema,
  bulkSeatsSchema,
  createSectionSchema,
  createVenueSchema,
  updateVenueSchema,
} from '../validators/venue.schemas.js';

export function createAdminRouter(deps: {
  venueController: VenueController;
  eventController: EventController;
  ticketController?: TicketController;
  notificationController?: NotificationController;
  authenticate: RequestHandler;
}): Router {
  const router = Router();

  router.use(deps.authenticate, authorize('admin'));

  router.post('/venues', validate({ body: createVenueSchema }), deps.venueController.create);
  router.get('/venues', deps.venueController.list);
  router.get('/venues/:id', validate({ params: uuidParamSchema }), deps.venueController.getById);
  router.put(
    '/venues/:id',
    validate({ params: uuidParamSchema, body: updateVenueSchema }),
    deps.venueController.update,
  );
  router.post(
    '/venues/:id/sections',
    validate({ params: uuidParamSchema, body: createSectionSchema }),
    deps.venueController.createSection,
  );
  router.post(
    '/venues/:id/seats/bulk',
    validate({ params: uuidParamSchema, body: bulkSeatsSchema }),
    deps.venueController.bulkCreateSeats,
  );
  router.get(
    '/venues/:id/layout',
    validate({ params: uuidParamSchema }),
    deps.venueController.getLayout,
  );
  router.post(
    '/events/:id/allocate-seats',
    validate({ params: uuidParamSchema, body: allocateSeatsSchema }),
    deps.eventController.allocateSeats,
  );

  if (deps.ticketController) {
    router.post(
      '/tickets/scan',
      validate({ body: scanTicketSchema }),
      deps.ticketController.scan,
    );
    router.get(
      '/events/:id/check-ins',
      validate({ params: uuidParamSchema }),
      deps.ticketController.checkInSummary,
    );
  }

  if (deps.notificationController) {
    router.get(
      '/email-jobs',
      validate({ query: listEmailJobsQuerySchema }),
      deps.notificationController.listEmailJobs,
    );
    router.post(
      '/email-jobs/:id/retry',
      validate({ params: uuidParamSchema }),
      deps.notificationController.retryEmailJob,
    );
    router.get('/organizer-inquiries', deps.notificationController.listOrganizerInquiries);
  }

  return router;
}
