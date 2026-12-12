import type { NextFunction, Request, Response } from 'express';
import type { BookingStatus } from '../domain/entities.js';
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

  createHold = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const { eventId, seatIds, idempotencyKey } = (req.validated?.body ?? req.body) as {
        eventId: string;
        seatIds: string[];
        idempotencyKey: string;
      };
      const hold = await this.bookingService.createHold({
        userId: req.user.id,
        eventId,
        seatIds,
        idempotencyKey,
      });
      this.metrics?.recordBookingOutcome('confirmed');
      res.status(201).json(hold);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409) {
        this.metrics?.recordBookingOutcome('conflict');
      } else {
        this.metrics?.recordBookingOutcome('error');
      }
      next(error);
    }
  };

  releaseHold = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const bookingId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.bookingService.releaseHold({
        bookingId,
        userId: req.user.id,
      });
      this.metrics?.recordCancellationOutcome('cancelled');
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const bookingId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.bookingService.getBookingById({
        bookingId,
        userId: req.user.id,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  myBookings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const { page, pageSize, status } = (req.validated?.query ?? req.query) as unknown as {
        page?: number;
        pageSize?: number;
        status?: BookingStatus;
      };
      const result = await this.bookingService.listMyBookingsPaginated({
        userId: req.user.id,
        page: Number(page) || 1,
        pageSize: Number(pageSize) || 20,
        status,
      });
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
