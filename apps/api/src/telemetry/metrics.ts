export interface DbPoolStats {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
}

export class AppMetrics {
  private readonly httpRequests = new Map<string, number>();
  private readonly bookingOutcomes = new Map<string, number>();
  private readonly cancellationOutcomes = new Map<string, number>();
  private readonly startedAtMs = Date.now();

  recordHttpRequest(method: string, status: number): void {
    const cleanMethod = method.toUpperCase();
    const statusClass = `${Math.floor(status / 100)}xx`;
    const key = `${cleanMethod}|${statusClass}`;
    this.httpRequests.set(key, (this.httpRequests.get(key) ?? 0) + 1);
  }

  recordBookingOutcome(outcome: 'confirmed' | 'conflict' | 'error'): void {
    this.bookingOutcomes.set(outcome, (this.bookingOutcomes.get(outcome) ?? 0) + 1);
  }

  recordCancellationOutcome(outcome: 'cancelled' | 'conflict' | 'error'): void {
    this.cancellationOutcomes.set(outcome, (this.cancellationOutcomes.get(outcome) ?? 0) + 1);
  }

  render(poolStats?: DbPoolStats): string {
    const lines: string[] = [
      '# HELP ticket_it_http_requests_total Total HTTP requests processed by method and status class',
      '# TYPE ticket_it_http_requests_total counter',
    ];

    if (this.httpRequests.size === 0) {
      lines.push('ticket_it_http_requests_total{method="GET",status_class="2xx"} 0');
    } else {
      for (const [key, count] of this.httpRequests.entries()) {
        const [method, statusClass] = key.split('|');
        lines.push(
          `ticket_it_http_requests_total{method="${method}",status_class="${statusClass}"} ${count}`,
        );
      }
    }

    lines.push(
      '# HELP ticket_it_booking_outcomes_total Ticket booking outcomes',
      '# TYPE ticket_it_booking_outcomes_total counter',
    );
    for (const outcome of ['confirmed', 'conflict', 'error'] as const) {
      lines.push(
        `ticket_it_booking_outcomes_total{outcome="${outcome}"} ${this.bookingOutcomes.get(outcome) ?? 0}`,
      );
    }

    lines.push(
      '# HELP ticket_it_cancellation_outcomes_total Booking cancellation outcomes',
      '# TYPE ticket_it_cancellation_outcomes_total counter',
    );
    for (const outcome of ['cancelled', 'conflict', 'error'] as const) {
      lines.push(
        `ticket_it_cancellation_outcomes_total{outcome="${outcome}"} ${this.cancellationOutcomes.get(outcome) ?? 0}`,
      );
    }

    lines.push(
      '# HELP ticket_it_db_pool_connections PostgreSQL connection pool counts',
      '# TYPE ticket_it_db_pool_connections gauge',
      `ticket_it_db_pool_connections{state="total"} ${poolStats?.totalCount ?? 0}`,
      `ticket_it_db_pool_connections{state="idle"} ${poolStats?.idleCount ?? 0}`,
      `ticket_it_db_pool_connections{state="waiting"} ${poolStats?.waitingCount ?? 0}`,
      '# HELP ticket_it_process_uptime_seconds Process uptime in seconds',
      '# TYPE ticket_it_process_uptime_seconds gauge',
      `ticket_it_process_uptime_seconds ${Math.max(0, (Date.now() - this.startedAtMs) / 1000).toFixed(3)}`,
      '',
    );

    return lines.join('\n');
  }
}
