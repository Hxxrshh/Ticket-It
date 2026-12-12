import type { NextFunction, Request, Response } from 'express';
import type { TicketService } from '../services/ticket.service.js';

export class TicketController {
  constructor(private readonly ticketService: TicketService) {}

  listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.ticketService.listMyTickets(req.user!.id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.ticketService.getTicketById({
        ticketId: id,
        userId: req.user!.id,
        isAdmin: req.user?.role === 'admin',
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  downloadPdf = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const { filename, buffer } = await this.ticketService.getTicketPdf({
        ticketId: id,
        userId: req.user!.id,
        isAdmin: req.user?.role === 'admin',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(buffer.length));
      res.status(200).send(buffer);
    } catch (error) {
      next(error);
    }
  };

  scan = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as {
        qrToken?: string;
        ticketCode?: string;
        eventId?: string;
      };
      const result = await this.ticketService.scanAndCheckIn({
        ...body,
        adminUserId: req.user!.id,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  checkInSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.ticketService.getEventCheckInSummary(id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
