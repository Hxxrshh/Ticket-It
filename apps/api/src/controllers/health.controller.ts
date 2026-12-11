import type { RequestHandler } from 'express';
import { ServiceUnavailableError } from '../domain/errors.js';
import type { IHealthChecker } from '../domain/ports.js';

export class HealthController {
  constructor(private readonly healthChecker: IHealthChecker) {}

  healthz: RequestHandler = (_req, res) => {
    res.status(200).json({ status: 'ok' });
  };

  readyz: RequestHandler = async (_req, res) => {
    const ready = await this.healthChecker.isDatabaseReady();
    if (!ready) {
      throw new ServiceUnavailableError('Database unavailable', 'SERVICE_UNAVAILABLE');
    }
    res.status(200).json({ status: 'ready', database: 'up' });
  };
}
