import { Router, type RequestHandler } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { googleLoginSchema, loginSchema, registerSchema } from '../validators/auth.schemas.js';

export function createAuthRouter(
  authController: AuthController,
  rateLimiter?: RequestHandler,
): Router {
  const router = Router();

  router.get('/config', authController.config);

  if (rateLimiter) {
    router.use(rateLimiter);
  }

  router.post('/register', validate({ body: registerSchema }), authController.register);
  router.post('/login', validate({ body: loginSchema }), authController.login);
  router.post('/google', validate({ body: googleLoginSchema }), authController.googleLogin);

  return router;
}
