import { apiClient, ApiClientError } from '../api/client';
import type { BookingDto } from '../types/api';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

export async function startServerBackedCheckout(params: {
  token: string;
  bookingId: string;
  eventName: string;
  onConfirmed: (booking: BookingDto) => void;
  onError: (message: string) => void;
}): Promise<void> {
  try {
    const { order } = await apiClient.createPaymentOrder(params.token, {
      bookingId: params.bookingId,
    });

    if (!order.keyId) {
      params.onError(
        'Payment order created, but Razorpay checkout key is not configured on the server.',
      );
      return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      params.onError(
        `Payment order ${order.orderId} created (${order.currency} ${order.amount}), but Razorpay Checkout SDK could not be loaded in this environment.`,
      );
      return;
    }

    const rzp = new window.Razorpay({
      key: order.keyId,
      amount: Math.round(order.amount * 100),
      currency: order.currency,
      name: 'Ticket-It',
      description: params.eventName,
      order_id: order.orderId,
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        try {
          const verified = await apiClient.verifyPayment(params.token, {
            bookingId: params.bookingId,
            orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id,
            signature: response.razorpay_signature,
          });
          params.onConfirmed(verified.booking);
        } catch (err) {
          params.onError(
            err instanceof ApiClientError
              ? err.message
              : 'Payment signature verification failed.',
          );
        }
      },
    });
    rzp.open();
  } catch (err) {
    params.onError(
      err instanceof ApiClientError
        ? err.message
        : 'Unable to initiate payment right now.',
    );
  }
}
