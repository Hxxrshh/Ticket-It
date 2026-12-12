import { describe, expect, it } from 'vitest';
import {
  renderBookingCancellationEmail,
  renderBookingConfirmationEmail,
  renderPaymentFailureEmail,
  renderTicketDeliveryEmail,
} from '../../src/services/email/email.templates.js';

describe('Email templates', () => {
  it('renders booking confirmation HTML and text with escaped content and ticket details', () => {
    const rendered = renderBookingConfirmationEmail({
      to: 'guest@example.com',
      customerName: '<script>alert(1)</script>Asha',
      bookingId: 'bk-123',
      eventName: 'Rock & Roll <Live>',
      startsAt: '2026-12-20T18:30:00.000Z',
      venue: 'Grand Civic Stadium',
      location: 'Mumbai',
      seats: [
        {
          sectionName: 'VIP',
          rowLabel: 'A',
          seatNumber: 1,
          seatLabel: 'A1',
          price: 1500,
          currency: 'INR',
        },
      ],
      ticketCount: 1,
      totalAmount: 1500,
      currency: 'INR',
      paymentStatus: 'paid',
      paymentReference: 'pay_999',
      bookingStatus: 'confirmed',
      ticketCodes: ['TKT-ABC123'],
      ticketDownloadUrls: [{ ticketCode: 'TKT-ABC123', url: 'http://localhost:5174/api/tickets/t1/pdf' }],
      appBaseUrl: 'http://localhost:5174',
    });

    expect(rendered.subject).toBe('Your Ticket-It booking is confirmed!');
    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;Asha');
    expect(rendered.html).toContain('Rock &amp; Roll &lt;Live&gt;');
    expect(rendered.html).toContain('TKT-ABC123');
    expect(rendered.html).toContain('pay_999');
    expect(rendered.text).toContain('Booking ID: bk-123');
    expect(rendered.text).toContain('TKT-ABC123');
  });

  it('renders ticket delivery, payment failure, and cancellation templates', () => {
    const tkt = renderTicketDeliveryEmail({
      to: 'guest@example.com',
      holderName: 'Asha',
      eventName: 'Jazz Night',
      startsAt: '2026-12-20T18:30:00.000Z',
      venue: 'Lyric Hall',
      bookingId: 'bk-123',
      tickets: [
        {
          ticketId: 't1',
          ticketCode: 'TKT-111',
          sectionName: 'Balcony',
          rowLabel: 'B',
          seatLabel: 'B4',
          pdfDownloadUrl: 'http://localhost:5174/api/tickets/t1/pdf',
        },
      ],
      appBaseUrl: 'http://localhost:5174',
    });
    expect(tkt.html).toContain('TKT-111');
    expect(tkt.text).toContain('TKT-111');

    const fail = renderPaymentFailureEmail({
      to: 'guest@example.com',
      customerName: 'Asha',
      bookingId: 'bk-123',
      eventName: 'Jazz Night',
      startsAt: '2026-12-20T18:30:00.000Z',
      venue: 'Lyric Hall',
      paymentStatus: 'failed',
      failureReason: 'Insufficient funds',
      canRetry: true,
      retryUrl: 'http://localhost:5174/my-bookings',
    });
    expect(fail.html).toContain('Your booking is not confirmed yet');
    expect(fail.html).toContain('Insufficient funds');
    expect(fail.text).toContain('NOT confirmed');

    const cancel = renderBookingCancellationEmail({
      to: 'guest@example.com',
      customerName: 'Asha',
      bookingId: 'bk-123',
      eventName: 'Jazz Night',
      cancelledSeats: ['Balcony Row B B4'],
      cancellationReason: 'Cancelled by customer',
      refundStatus: 'No payment captured',
      appBaseUrl: 'http://localhost:5174',
    });
    expect(cancel.html).toContain('Booking Cancelled');
    expect(cancel.html).toContain('Balcony Row B B4');
    expect(cancel.text).toContain('Refund Status: No payment captured');
  });
});
