import { toBookingDto, type BookingDto } from '../domain/entities.js';
import { ConflictError, UnauthorizedError, ValidationError } from '../domain/errors.js';
import type { PgPaymentRepository } from '../repositories/pg-payment.repository.js';
import type { IPaymentGateway } from './razorpay.gateway.js';
import type { NotificationService } from './notification.service.js';
import type { TicketService } from './ticket.service.js';

export interface PaymentOrderDto {
  orderId: string;
  bookingId: string;
  provider: string;
  amount: number;
  currency: string;
  keyId: string | null;
  status: string;
}

export class PaymentService {
  constructor(
    private readonly paymentRepository: PgPaymentRepository,
    private readonly paymentGateway: IPaymentGateway,
    private readonly ticketService?: TicketService,
    private readonly notificationService?: NotificationService,
  ) {}

  async createOrder(input: {
    bookingId: string;
    userId: string;
    idempotencyKey?: string;
  }): Promise<{ order: PaymentOrderDto }> {
    const prep = await this.paymentRepository.prepareOrderForBooking(input);

    if (prep.existingOrder) {
      return {
        order: {
          orderId: prep.existingOrder.providerOrderId,
          bookingId: prep.bookingId,
          provider: prep.existingOrder.provider,
          amount: prep.existingOrder.amount,
          currency: prep.existingOrder.currency,
          keyId: this.paymentGateway.getKeyId(),
          status: prep.existingOrder.status,
        },
      };
    }

    // External payment gateway call occurs strictly outside any database transaction
    const gatewayOrder = await this.paymentGateway.createOrder({
      amount: prep.amount,
      currency: prep.currency,
      receipt: prep.bookingId,
      notes: { bookingId: prep.bookingId },
    });

    const saved = await this.paymentRepository.saveOrder({
      bookingId: prep.bookingId,
      provider: gatewayOrder.provider,
      providerOrderId: gatewayOrder.orderId,
      amount: gatewayOrder.amount,
      currency: gatewayOrder.currency,
      idempotencyKey: input.idempotencyKey,
    });

    return {
      order: {
        orderId: saved.providerOrderId,
        bookingId: saved.bookingId,
        provider: saved.provider,
        amount: saved.amount,
        currency: saved.currency,
        keyId: gatewayOrder.keyId,
        status: saved.status,
      },
    };
  }

  async verifyPayment(input: {
    bookingId: string;
    userId: string;
    orderId: string;
    paymentId: string;
    signature: string;
  }): Promise<{ booking: BookingDto; idempotentReplay: boolean }> {
    const valid = this.paymentGateway.verifyPaymentSignature({
      orderId: input.orderId,
      paymentId: input.paymentId,
      signature: input.signature,
    });

    if (!valid) {
      throw new ValidationError('Invalid payment signature', 'INVALID_PAYMENT_SIGNATURE');
    }

    const result = await this.paymentRepository.confirmFromVerifiedPayment({
      bookingId: input.bookingId,
      userId: input.userId,
      orderId: input.orderId,
      paymentId: input.paymentId,
      signature: input.signature,
    });

    if (result.outcome === 'hold_expired_refund_pending') {
      throw new ConflictError(
        'Payment was received after your seat hold expired; booking marked refund_pending and seats were not confirmed',
        'HOLD_EXPIRED',
      );
    }

    if (this.ticketService) {
      await this.ticketService.issueForConfirmedBooking(result.booking.id, {
        sendEmail: !this.notificationService && result.outcome === 'confirmed',
      });
    }
    if (result.outcome === 'confirmed' && this.notificationService) {
      await this.notificationService.onBookingConfirmed(result.booking.id);
    }

    return {
      booking: toBookingDto(result.booking),
      idempotentReplay: result.outcome === 'already_confirmed',
    };
  }

  async reportFailure(input: {
    bookingId: string;
    userId: string;
    orderId: string;
    paymentId?: string;
    reason: string;
  }): Promise<{ booking: BookingDto; canRetry: boolean }> {
    // Verify booking ownership first
    await this.paymentRepository.prepareOrderForBooking({
      bookingId: input.bookingId,
      userId: input.userId,
    }).catch((err) => {
      // Allow recording failure even if expired, as long as not forbidden/missing
      if (err?.code === 'BOOKING_FORBIDDEN' || err?.code === 'BOOKING_NOT_FOUND') {
        throw err;
      }
    });

    const result = await this.paymentRepository.recordPaymentFailure({
      orderId: input.orderId,
      paymentId: input.paymentId,
      reason: input.reason,
    });

    if (this.notificationService) {
      await this.notificationService.onPaymentFailed({
        bookingId: result.booking.id,
        orderId: input.orderId,
        reason: input.reason,
      });
    }

    const canRetry =
      result.booking.bookingStatus === 'pending_payment' &&
      (!result.booking.expiresAt || result.booking.expiresAt.getTime() > Date.now());

    return {
      booking: toBookingDto(result.booking),
      canRetry,
    };
  }

  async handleWebhook(input: {
    rawBody: string;
    signature: string;
  }): Promise<{ received: true; event: string; outcome: string }> {
    if (!input.signature || !this.paymentGateway.verifyWebhookSignature(input.rawBody, input.signature)) {
      throw new UnauthorizedError('Invalid webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    let payload: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            error_description?: string;
            error_reason?: string;
          };
        };
      };
    };

    try {
      payload = JSON.parse(input.rawBody) as typeof payload;
    } catch {
      throw new ValidationError('Malformed webhook JSON payload', 'INVALID_WEBHOOK_PAYLOAD');
    }

    const eventName = payload.event ?? 'unknown';
    const paymentEntity = payload.payload?.payment?.entity;
    const orderId = paymentEntity?.order_id;
    const paymentId = paymentEntity?.id ?? '';

    if (!orderId) {
      return { received: true, event: eventName, outcome: 'ignored_missing_order_id' };
    }

    if (eventName === 'payment.captured' || eventName === 'order.paid') {
      const result = await this.paymentRepository.confirmFromVerifiedPayment({
        orderId,
        paymentId,
      });
      if (result.outcome === 'confirmed' && this.ticketService) {
        await this.ticketService.issueForConfirmedBooking(result.booking.id, {
          sendEmail: !this.notificationService,
        });
      }
      if (result.outcome === 'confirmed' && this.notificationService) {
        await this.notificationService.onBookingConfirmed(result.booking.id);
      }
      return { received: true, event: eventName, outcome: result.outcome };
    }

    if (eventName === 'payment.failed') {
      const reason =
        paymentEntity?.error_description ||
        paymentEntity?.error_reason ||
        'Payment failed at gateway';
      const failureRes = await this.paymentRepository.recordPaymentFailure({
        orderId,
        paymentId: paymentId || undefined,
        reason,
      });
      if (this.notificationService) {
        await this.notificationService.onPaymentFailed({
          bookingId: failureRes.booking.id,
          orderId,
          reason,
        });
      }
      return { received: true, event: eventName, outcome: 'failure_recorded' };
    }

    return { received: true, event: eventName, outcome: 'ignored' };
  }
}
