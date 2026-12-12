import type { NextFunction, Request, Response } from 'express';
import type {
  BulkSeatGenerationInput,
  CreateVenueRecord,
  UpdateVenueRecord,
} from '../domain/ports.js';
import type { VenueService } from '../services/venue.service.js';

export class VenueController {
  constructor(private readonly venueService: VenueService) {}

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as CreateVenueRecord;
      const result = await this.venueService.createVenue(body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  list = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.venueService.listVenues();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.venueService.getVenueById(id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const body = (req.validated?.body ?? req.body) as UpdateVenueRecord;
      const result = await this.venueService.updateVenue(id, body);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  createSection = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const venueId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const body = (req.validated?.body ?? req.body) as {
        name: string;
        description?: string;
        sortOrder?: number;
      };
      const result = await this.venueService.createSection({ venueId, ...body });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  bulkCreateSeats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const venueId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const body = (req.validated?.body ?? req.body) as Omit<BulkSeatGenerationInput, 'venueId'>;
      const result = await this.venueService.bulkCreateSeats({ venueId, ...body });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  getLayout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const venueId = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.venueService.getVenueLayout(venueId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
