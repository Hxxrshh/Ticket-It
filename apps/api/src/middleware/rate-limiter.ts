import type { RequestHandler } from 'express';
import { AppError } from '../domain/errors.js';

interface Bucket {
  count: number;
  resetAtMs: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  now?: () => number;
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const buckets = new Map<string, Bucket>();
  const nowFn = options.now ?? (() => Date.now());

  const cleanupTimer = setInterval(() => {
    const now = nowFn();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAtMs <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(options.windowMs, 30_000));
  cleanupTimer.unref();

  return (req, res, next) => {
    const now = nowFn();
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    let bucket = buckets.get(clientIp);

    if (!bucket || bucket.resetAtMs <= now) {
      bucket = { count: 0, resetAtMs: now + options.windowMs };
      buckets.set(clientIp, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, options.maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAtMs - now) / 1000));

    res.setHeader('RateLimit-Limit', String(options.maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(retryAfterSec));

    if (bucket.count > options.maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));
      next(new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMIT_EXCEEDED'));
      return;
    }

    next();
  };
}
