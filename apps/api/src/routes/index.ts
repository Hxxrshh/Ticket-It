import { Router } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { createAuthRouter } from './auth.routes.js';

export interface ApiRouterDeps {
  authController: AuthController;
}

export function createApiRouter(deps: ApiRouterDeps): Router {
  const router = Router();

  router.use('/auth', createAuthRouter(deps.authController));

  return router;
}
