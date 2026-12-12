import type { NextFunction, Request, Response } from 'express';
import type {
  AllocateSectionPriceInput,
  CreateEventRecord,
  EventSearchFilters,
  EventSortOption,
  UpdateEventRecord,
} from '../domain/ports.js';
import type { EventService } from '../services/event.service.js';

export class EventController {
  constructor(private readonly eventService: EventService) {}

  listUpcoming = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { page, pageSize, sort, includeAll } = (req.validated?.query ??
        req.query) as unknown as {
        page: number;
        pageSize: number;
        sort?: EventSortOption;
        includeAll?: boolean;
      };
      const isAdmin = req.user?.role === 'admin';
      const result = await this.eventService.listUpcoming(page, pageSize, {
        sort,
        includeAll: isAdmin && Boolean(includeAll),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  search = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const filters = (req.validated?.query ?? req.query) as unknown as EventSearchFilters;
      const isAdmin = req.user?.role === 'admin';
      const result = await this.eventService.searchEvents({
        ...filters,
        includeAll: isAdmin && Boolean(filters.includeAll),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const isAdmin = req.user?.role === 'admin';
      const result = await this.eventService.getEventDetail(id, isAdmin);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getSeats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const isAdmin = req.user?.role === 'admin';
      const result = await this.eventService.getEventSeats(id, isAdmin);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as CreateEventRecord;
      const result = await this.eventService.createEvent(body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const body = (req.validated?.body ?? req.body) as UpdateEventRecord;
      const result = await this.eventService.updateEvent(id, body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.eventService.deleteEvent(id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  addSeats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const { seats } = (req.validated?.body ?? req.body) as { seats: number };
      const result = await this.eventService.addSeats(id, seats);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  allocateSeats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const eventId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const body = (req.validated?.body ?? req.body) as {
        venueId: string;
        sectionPrices: AllocateSectionPriceInput[];
        currency?: string;
      };
      const result = await this.eventService.allocateSeats(eventId, body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
