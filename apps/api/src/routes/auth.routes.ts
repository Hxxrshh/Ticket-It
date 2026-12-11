import { Router } from 'express';
import type { AuthController } from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { loginSchema, registerSchema } from '../validators/auth.schemas.js';

export function createAuthRouter(authController: AuthController): Router {
  const router = Router();

  router.post('/register', validate({ body: registerSchema }), authController.register);
  router.post('/login', validate({ body: loginSchema }), authController.login);

  return router;
}
