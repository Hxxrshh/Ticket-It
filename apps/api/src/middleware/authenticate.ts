import type { RequestHandler } from 'express';
import { UnauthorizedError } from '../domain/errors.js';
import type { ITokenService } from '../domain/ports.js';

export function createAuthenticate(tokenService: ITokenService): RequestHandler {
  return (req, _res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
      return;
    }

    const claims = tokenService.verify(token);
    req.user = {
      id: claims.sub,
      email: claims.email,
      role: claims.role,
    };
    next();
  };
}
