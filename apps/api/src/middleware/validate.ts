import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ValidationError } from '../domain/errors.js';
import { formatZodError } from './error-handler.js';

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    req.validated = req.validated ?? {};

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        next(new ValidationError(formatZodError(result.error)));
        return;
      }
      req.validated.params = result.data;
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        next(new ValidationError(formatZodError(result.error)));
        return;
      }
      // Store parsed query in req.validated without reassigning Express 5 getter-only req.query
      req.validated.query = result.data;
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body ?? {});
      if (!result.success) {
        next(new ValidationError(formatZodError(result.error)));
        return;
      }
      req.validated.body = result.data;
      req.body = result.data;
    }

    next();
  };
}
