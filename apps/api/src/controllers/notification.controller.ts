import type { NextFunction, Request, Response } from 'express';
import type { EmailJobStatus } from '../repositories/pg-notification.repository.js';
import type { NotificationService } from '../services/notification.service.js';

export class NotificationController {
  constructor(private readonly notificationService: NotificationService) {}

  listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = (req.validated?.query ?? req.query) as {
        unreadOnly?: boolean;
        page?: number;
        pageSize?: number;
      };
      const result = await this.notificationService.listMyNotifications({
        userId: req.user!.id,
        unreadOnly: query.unreadOnly,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  unreadCount = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.notificationService.getUnreadCount(req.user!.id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  markRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.notificationService.markRead({
        id,
        userId: req.user!.id,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  markAllRead = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.notificationService.markAllRead(req.user!.id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  deleteMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      await this.notificationService.deleteNotification({
        id,
        userId: req.user!.id,
      });
      res.status(200).json({ deleted: true });
    } catch (error) {
      next(error);
    }
  };

  listEmailJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const query = (req.validated?.query ?? req.query) as {
        status?: EmailJobStatus;
        page?: number;
        pageSize?: number;
      };
      const result = await this.notificationService.listEmailJobsForAdmin({
        status: query.status,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 25,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  retryEmailJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = ((req.validated?.params ?? req.params) as { id: string }).id;
      const result = await this.notificationService.retryEmailJob(id);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  submitOrganizerInquiry = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as {
        organizerName: string;
        email: string;
        organization?: string;
        eventTitle: string;
        estimatedCapacity?: number;
        message: string;
      };
      const result = await this.notificationService.submitOrganizerInquiry(body);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  listOrganizerInquiries = async (
    _req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const result = await this.notificationService.listOrganizerInquiries();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
