import type { NextFunction, Request, Response } from 'express';
import type { PaymentService } from '../services/payment.service.js';

export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  createOrder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as {
        bookingId: string;
        idempotencyKey?: string;
      };
      const result = await this.paymentService.createOrder({
        bookingId: body.bookingId,
        userId: req.user!.id,
        idempotencyKey: body.idempotencyKey,
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  };

  verifyPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as {
        bookingId: string;
        orderId: string;
        paymentId: string;
        signature: string;
      };
      const result = await this.paymentService.verifyPayment({
        bookingId: body.bookingId,
        userId: req.user!.id,
        orderId: body.orderId,
        paymentId: body.paymentId,
        signature: body.signature,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  failPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.validated?.body ?? req.body) as {
        bookingId: string;
        orderId: string;
        paymentId?: string;
        reason: string;
      };
      const result = await this.paymentService.reportFailure({
        bookingId: body.bookingId,
        userId: req.user!.id,
        orderId: body.orderId,
        paymentId: body.paymentId,
        reason: body.reason,
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  webhook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawBody =
        (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const signature = req.header('x-razorpay-signature') ?? '';
      const result = await this.paymentService.handleWebhook({ rawBody, signature });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };
}
