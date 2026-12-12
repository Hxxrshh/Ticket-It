import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import type { BookingController } from '../controllers/booking.controller.js';
import type { EventController } from '../controllers/event.controller.js';
import type { NotificationController } from '../controllers/notification.controller.js';
import type { PaymentController } from '../controllers/payment.controller.js';
import type { TicketController } from '../controllers/ticket.controller.js';
import type { VenueController } from '../controllers/venue.controller.js';
import { createAdminRouter } from './admin.routes.js';
import { createAuthRouter } from './auth.routes.js';
import { createBookingRouter } from './booking.routes.js';
import { createEventRouter } from './event.routes.js';
import { createNotificationRouter } from './notification.routes.js';
import { createPaymentRouter } from './payment.routes.js';
import { createTicketRouter } from './ticket.routes.js';
import { validate } from '../middleware/validate.js';
import { createOrganizerInquirySchema } from '../validators/notification.schemas.js';

export interface ApiRouterDeps {
  authController: AuthController;
  eventController: EventController;
  bookingController: BookingController;
  paymentController?: PaymentController;
  ticketController?: TicketController;
  venueController?: VenueController;
  notificationController?: NotificationController;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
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
      optionalAuthenticate: deps.optionalAuthenticate,
    }),
  );
  router.use(
    '/bookings',
    createBookingRouter({
      bookingController: deps.bookingController,
      authenticate: deps.authenticate,
    }),
  );
  if (deps.paymentController) {
    router.use(
      '/payments',
      createPaymentRouter({
        paymentController: deps.paymentController,
        authenticate: deps.authenticate,
      }),
    );
  }
  if (deps.ticketController) {
    router.use(
      '/tickets',
      createTicketRouter({
        ticketController: deps.ticketController,
        authenticate: deps.authenticate,
      }),
    );
  }
  if (deps.notificationController) {
    router.post(
      '/organizer-inquiries',
      validate({ body: createOrganizerInquirySchema }),
      deps.notificationController.submitOrganizerInquiry,
    );
    router.use(
      '/notifications',
      createNotificationRouter({
        notificationController: deps.notificationController,
        authenticate: deps.authenticate,
      }),
    );
  }
  if (deps.venueController) {
    router.use(
      '/admin',
      createAdminRouter({
        venueController: deps.venueController,
        eventController: deps.eventController,
        ticketController: deps.ticketController,
        notificationController: deps.notificationController,
        authenticate: deps.authenticate,
      }),
    );
  }

  return router;
}
