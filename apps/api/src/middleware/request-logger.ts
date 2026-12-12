import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import type { AppMetrics } from '../telemetry/metrics.js';

const SAFE_REQUEST_ID = /^[a-zA-Z0-9._-]{1,64}$/;

export interface RequestLoggerOptions {
  metrics?: AppMetrics;
  onLog?: (entry: Record<string, unknown>) => void;
}

export function createRequestLogger(options: RequestLoggerOptions = {}): RequestHandler {
  const shouldEmitDefaultLog = () => process.env.NODE_ENV !== 'test';

  return (req, res, next) => {
    const incoming = req.header('x-request-id')?.trim();
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
    const startNs = process.hrtime.bigint();

    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      options.metrics?.recordHttpRequest(req.method, res.statusCode);

      if (options.onLog || shouldEmitDefaultLog()) {
        const entry = {
          timestamp: new Date().toISOString(),
          level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          requestId,
          method: req.method,
          path: req.originalUrl || req.url,
          status: res.statusCode,
          durationMs: Number(durationMs.toFixed(2)),
        };
        if (options.onLog) {
          options.onLog(entry);
        } else {
          console.log(JSON.stringify(entry));
        }
      }
    });

    next();
  };
}
