import crypto from 'node:crypto';
import { ServiceUnavailableError } from '../domain/errors.js';

export interface CreateGatewayOrderInput {
  amount: number;
  currency: string;
  receipt: string;
  notes?: Record<string, string>;
}

export interface CreateGatewayOrderResult {
  provider: 'razorpay';
  orderId: string;
  amount: number;
  currency: string;
  keyId: string;
}

export interface IPaymentGateway {
  isConfigured(): boolean;
  getKeyId(): string | null;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  verifyPaymentSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: string, signature: string): boolean;
}

function timingSafeHexEqual(expectedHex: string, actualHex: string): boolean {
  const normalizedActual = actualHex.trim().toLowerCase();
  const normalizedExpected = expectedHex.trim().toLowerCase();
  if (
    normalizedActual.length === 0 ||
    normalizedActual.length !== normalizedExpected.length
  ) {
    return false;
  }
  const a = Buffer.from(normalizedExpected, 'utf8');
  const b = Buffer.from(normalizedActual, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class RazorpayPaymentGateway implements IPaymentGateway {
  constructor(
    private readonly config: {
      keyId?: string;
      keySecret?: string;
      webhookSecret?: string;
    },
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config.keyId && this.config.keySecret);
  }

  getKeyId(): string | null {
    return this.config.keyId ?? null;
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    if (!this.config.keyId || !this.config.keySecret) {
      throw new ServiceUnavailableError(
        'Razorpay sandbox credentials are not configured (set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET)',
        'PAYMENT_PROVIDER_NOT_CONFIGURED',
      );
    }

    const amountSubunit = Math.round(input.amount * 100);
    const authToken = Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString(
      'base64',
    );

    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountSubunit,
        currency: input.currency.toUpperCase(),
        receipt: input.receipt.slice(0, 40),
        notes: input.notes ?? {},
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new ServiceUnavailableError(
        `Payment provider order creation failed (${response.status}): ${errorText || 'upstream error'}`,
        'PAYMENT_PROVIDER_ERROR',
      );
    }

    const data = (await response.json()) as { id: string; amount: number; currency: string };
    return {
      provider: 'razorpay',
      orderId: data.id,
      amount: input.amount,
      currency: data.currency.toUpperCase(),
      keyId: this.config.keyId,
    };
  }

  verifyPaymentSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean {
    if (!this.config.keySecret) {
      return false;
    }
    const payload = `${input.orderId}|${input.paymentId}`;
    const expected = crypto
      .createHmac('sha256', this.config.keySecret)
      .update(payload)
      .digest('hex');
    return timingSafeHexEqual(expected, input.signature);
  }

  verifyWebhookSignature(rawBody: string, signature: string): boolean {
    const secret = this.config.webhookSecret ?? this.config.keySecret;
    if (!secret) {
      return false;
    }
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return timingSafeHexEqual(expected, signature);
  }
}
