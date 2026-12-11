import type { RequestHandler } from 'express';
import type { UserRole } from '../domain/entities.js';
import { ForbiddenError, UnauthorizedError } from '../domain/errors.js';

export function authorize(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient permissions', 'FORBIDDEN'));
      return;
    }

    next();
  };
}
