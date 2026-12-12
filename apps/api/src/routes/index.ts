import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import type { EventController } from '../controllers/event.controller.js';
import { createAuthRouter } from './auth.routes.js';
import { createEventRouter } from './event.routes.js';

export interface ApiRouterDeps {
  authController: AuthController;
  eventController: EventController;
  authenticate: RequestHandler;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.use('/auth', createAuthRouter(deps.authController));
  router.use(
    '/events',
    createEventRouter({
      eventController: deps.eventController,
      authenticate: deps.authenticate,
    }),
  );

  return router;
}
