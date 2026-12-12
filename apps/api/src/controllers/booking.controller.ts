import type { NextFunction, Request, Response } from 'express';
import { UnauthorizedError } from '../domain/errors.js';
import type { BookingService } from '../services/booking.service.js';

export class BookingController {
  constructor(private readonly bookingService: BookingService) {}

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
      res.status(201).json(result);
    } catch (error) {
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
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
