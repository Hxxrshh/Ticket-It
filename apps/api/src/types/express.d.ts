import type { AuthenticatedUser } from '../domain/entities.js';

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}
