import type { RequestHandler } from 'express';
import { ServiceUnavailableError } from '../domain/errors.js';
import type { IHealthChecker } from '../domain/ports.js';
import type { AppMetrics, DbPoolStats } from '../telemetry/metrics.js';

export class HealthController {
  constructor(
    private readonly healthChecker: IHealthChecker,
    private readonly telemetry?: {
      metrics: AppMetrics;
      getPoolStats: () => DbPoolStats;
    },
  ) {}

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

  metrics: RequestHandler = (_req, res) => {
    if (!this.telemetry) {
      res.status(404).end();
      return;
    }
    const payload = this.telemetry.metrics.render(this.telemetry.getPoolStats());
    res.status(200).setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8').send(payload);
  };
}
