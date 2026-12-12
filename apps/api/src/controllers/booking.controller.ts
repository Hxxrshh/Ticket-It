import type { NextFunction, Request, Response } from 'express';
import { AppError, UnauthorizedError } from '../domain/errors.js';
import type { BookingService } from '../services/booking.service.js';
import type { AppMetrics } from '../telemetry/metrics.js';

export class BookingController {
  constructor(
    private readonly bookingService: BookingService,
    private readonly metrics?: AppMetrics,
  ) {}

  book = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const eventId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const { tickets } = (req.validated?.body ?? req.body) as { tickets: number };
      const result = await this.bookingService.bookTickets({
        userId: req.user.id,
        eventId,
        tickets,
      });
      this.metrics?.recordBookingOutcome('confirmed');
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409) {
        this.metrics?.recordBookingOutcome('conflict');
      } else {
        this.metrics?.recordBookingOutcome('error');
      }
      next(error);
    }
  };

  myBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const result = await this.bookingService.listMyBookings(req.user.id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  cancel = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const bookingId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.bookingService.cancelBooking({
        bookingId,
        userId: req.user.id,
      });
      this.metrics?.recordCancellationOutcome('cancelled');
      res.status(200).json(result);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409) {
        this.metrics?.recordCancellationOutcome('conflict');
      } else {
        this.metrics?.recordCancellationOutcome('error');
      }
      next(error);
    }
  };
}
