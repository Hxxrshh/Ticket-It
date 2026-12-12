import type {
  BookingCancellationEmailPayload,
  BookingConfirmationEmailPayload,
  PaymentFailureEmailPayload,
  TicketDeliveryEmailPayload,
} from './email.types.js';
import { buildSafeAppUrl } from './email.config.js';

export function escapeHtml(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(amount: number, currency: string): string {
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${code} ${amount.toFixed(2)}`;
  }
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toUTCString();
}

function wrapHtmlLayout(title: string, badge: string, badgeColor: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#ffffff;border:2px solid #0f172a;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#fde047;border-bottom:2px solid #0f172a;padding:20px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0f172a;">Ticket-It</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;border:1.5px solid #0f172a;background-color:${badgeColor};color:#0f172a;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">
                      ${escapeHtml(badge)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f1f5f9;border-top:1px solid #cbd5e1;padding:16px 24px;font-size:12px;color:#475569;">
              Ticket-It Event Ticketing Platform &bull; Keep this email for your records. Never share private QR tokens publicly.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderBookingConfirmationEmail(payload: BookingConfirmationEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = 'Your Ticket-It booking is confirmed!';
  const name = payload.customerName || 'Valued Guest';
  const venueLine = payload.location ? `${payload.venue} (${payload.location})` : payload.venue;
  const formattedDate = formatDateTime(payload.startsAt);
  const formattedTotal = formatMoney(payload.totalAmount, payload.currency);
  const myTicketsUrl = buildSafeAppUrl(payload.appBaseUrl, '/my-tickets');
  const myBookingsUrl = buildSafeAppUrl(payload.appBaseUrl, '/my-bookings');

  const seatRowsHtml =
    payload.seats.length > 0
      ? payload.seats
          .map(
            (s) => `<tr>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;">${escapeHtml(
                s.sectionName || 'General',
              )}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;">${escapeHtml(
                s.rowLabel ? `Row ${s.rowLabel}` : '—',
              )}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;">${escapeHtml(
                s.seatLabel || (s.seatNumber ? `Seat ${s.seatNumber}` : 'GA'),
              )}</td>
              <td align="right" style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;">${escapeHtml(
                formatMoney(s.price, s.currency || payload.currency),
              )}</td>
            </tr>`,
          )
          .join('')
      : `<tr>
          <td colspan="3" style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;">General Admission (${payload.ticketCount} ticket${payload.ticketCount === 1 ? '' : 's'})</td>
          <td align="right" style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:600;">${escapeHtml(
            formattedTotal,
          )}</td>
        </tr>`;

  const ticketLinksHtml =
    payload.ticketDownloadUrls.length > 0
      ? `<div style="margin-top:18px;padding:14px;background-color:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;">
          <div style="font-size:13px;font-weight:700;color:#1e1b4b;margin-bottom:8px;">Your Digital Tickets (sign in required to download PDF):</div>
          <ul style="margin:0;padding-left:18px;font-size:13px;color:#312e81;">
            ${payload.ticketDownloadUrls
              .map(
                (t) =>
                  `<li style="margin-bottom:4px;"><strong>${escapeHtml(t.ticketCode)}</strong> &mdash; <a href="${escapeHtml(
                    t.url,
                  )}" style="color:#4338ca;text-decoration:underline;">Download PDF</a></li>`,
              )
              .join('')}
          </ul>
        </div>`
      : '';

  const bodyHtml = `
    <h1 style="margin:0 0 8px;font-size:22px;color:#0f172a;">Booking Confirmed!</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
      Hi ${escapeHtml(name)}, your payment has been verified and your seats are locked in. Your PDF tickets are attached to this email and available in your Ticket-It account.
    </p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;margin-bottom:18px;">
      <tr>
        <td style="padding:14px 16px;font-size:13px;line-height:1.6;">
          <div><strong>Event:</strong> ${escapeHtml(payload.eventName)}</div>
          <div><strong>Date &amp; Time:</strong> ${escapeHtml(formattedDate)}</div>
          <div><strong>Venue:</strong> ${escapeHtml(venueLine)}</div>
          <div><strong>Booking ID:</strong> <code style="background:#e2e8f0;padding:2px 6px;border-radius:4px;">${escapeHtml(payload.bookingId)}</code></div>
          <div><strong>Booking Status:</strong> ${escapeHtml(payload.bookingStatus)}</div>
          <div><strong>Payment Status:</strong> ${escapeHtml(payload.paymentStatus)}${
            payload.paymentReference ? ` &bull; Ref: ${escapeHtml(payload.paymentReference)}` : ''
          }</div>
          <div><strong>Tickets:</strong> ${payload.ticketCount} (${escapeHtml(payload.ticketCodes.join(', ') || 'Issued')})</div>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
      <thead>
        <tr style="background-color:#f1f5f9;">
          <th align="left" style="padding:8px 10px;font-size:12px;text-transform:uppercase;color:#475569;">Section</th>
          <th align="left" style="padding:8px 10px;font-size:12px;text-transform:uppercase;color:#475569;">Row</th>
          <th align="left" style="padding:8px 10px;font-size:12px;text-transform:uppercase;color:#475569;">Seat</th>
          <th align="right" style="padding:8px 10px;font-size:12px;text-transform:uppercase;color:#475569;">Price</th>
        </tr>
      </thead>
      <tbody>
        ${seatRowsHtml}
        <tr style="background-color:#f8fafc;">
          <td colspan="3" style="padding:10px;font-size:14px;font-weight:700;">Total Paid</td>
          <td align="right" style="padding:10px;font-size:15px;font-weight:800;color:#0f172a;">${escapeHtml(
            formattedTotal,
          )}</td>
        </tr>
      </tbody>
    </table>

    ${ticketLinksHtml}

    <div style="margin-top:22px;">
      <a href="${escapeHtml(myTicketsUrl)}" style="display:inline-block;padding:10px 18px;background-color:#4f46e5;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;border:2px solid #0f172a;margin-right:8px;">View My Tickets</a>
      <a href="${escapeHtml(myBookingsUrl)}" style="display:inline-block;padding:10px 18px;background-color:#ffffff;color:#0f172a;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;border:2px solid #0f172a;">Manage Booking</a>
    </div>
  `;

  const seatLinesText =
    payload.seats.length > 0
      ? payload.seats.map(
          (s) =>
            `  - ${s.sectionName || 'General'} | Row ${s.rowLabel || '-'} | ${s.seatLabel || s.seatNumber || 'GA'} : ${formatMoney(s.price, s.currency || payload.currency)}`,
        )
      : [`  - General Admission x ${payload.ticketCount} : ${formattedTotal}`];

  const text = [
    `Hi ${name},`,
    '',
    'Your Ticket-It booking is confirmed!',
    '',
    `Booking ID: ${payload.bookingId}`,
    `Event: ${payload.eventName}`,
    `Date & Time: ${formattedDate}`,
    `Venue: ${venueLine}`,
    `Booking Status: ${payload.bookingStatus}`,
    `Payment Status: ${payload.paymentStatus}${payload.paymentReference ? ` (Ref: ${payload.paymentReference})` : ''}`,
    `Number of Tickets: ${payload.ticketCount}`,
    `Ticket Codes: ${payload.ticketCodes.join(', ') || 'Issued'}`,
    '',
    'Seats & Pricing:',
    ...seatLinesText,
    `Total Amount: ${formattedTotal}`,
    '',
    'Download your PDF tickets (authenticated):',
    ...payload.ticketDownloadUrls.map((t) => `  - ${t.ticketCode}: ${t.url}`),
    '',
    `View My Tickets: ${myTicketsUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapHtmlLayout(subject, 'Confirmed', '#86efac', bodyHtml),
    text,
  };
}

export function renderTicketDeliveryEmail(payload: TicketDeliveryEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `Your Ticket-It Passes for ${payload.eventName}`;
  const name = payload.holderName || 'Valued Guest';
  const formattedDate = formatDateTime(payload.startsAt);
  const myTicketsUrl = buildSafeAppUrl(payload.appBaseUrl, '/my-tickets');

  const bodyHtml = `
    <h1 style="margin:0 0 8px;font-size:22px;color:#0f172a;">Your Digital Tickets</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#334155;">
      Hi ${escapeHtml(name)}, your digital passes for <strong>${escapeHtml(payload.eventName)}</strong> are ready.
    </p>
    <div style="padding:12px 16px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;line-height:1.6;margin-bottom:16px;">
      <div><strong>Booking ID:</strong> ${escapeHtml(payload.bookingId)}</div>
      <div><strong>Venue:</strong> ${escapeHtml(payload.venue)}</div>
      <div><strong>Date &amp; Time:</strong> ${escapeHtml(formattedDate)}</div>
    </div>
    <ul style="margin:0 0 18px;padding-left:18px;font-size:13px;color:#0f172a;">
      ${payload.tickets
        .map(
          (t) =>
            `<li style="margin-bottom:6px;">
              <strong>${escapeHtml(t.ticketCode)}</strong> (${escapeHtml(t.sectionName || 'GA')} ${escapeHtml(
                t.rowLabel ? `Row ${t.rowLabel}` : '',
              )} ${escapeHtml(t.seatLabel || '')}) &mdash;
              <a href="${escapeHtml(t.pdfDownloadUrl)}" style="color:#4338ca;text-decoration:underline;">PDF Download</a>
            </li>`,
        )
        .join('')}
    </ul>
    <a href="${escapeHtml(myTicketsUrl)}" style="display:inline-block;padding:10px 18px;background-color:#4f46e5;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;border:2px solid #0f172a;">Open My Tickets</a>
  `;

  const text = [
    `Hi ${name},`,
    '',
    `Your digital tickets for ${payload.eventName} (Booking: ${payload.bookingId}) are ready.`,
    `Venue: ${payload.venue}`,
    `Date & Time: ${formattedDate}`,
    '',
    ...payload.tickets.map(
      (t) =>
        `  - Ticket ${t.ticketCode} (${t.sectionName || 'GA'} ${t.rowLabel ? `Row ${t.rowLabel}` : ''} ${t.seatLabel || ''}): ${t.pdfDownloadUrl}`,
    ),
    '',
    `Open My Tickets: ${myTicketsUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapHtmlLayout(subject, 'Tickets Ready', '#a5f3fc', bodyHtml),
    text,
  };
}

export function renderPaymentFailureEmail(payload: PaymentFailureEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `Payment failed for your Ticket-It booking (${payload.eventName})`;
  const name = payload.customerName || 'there';
  const formattedDate = formatDateTime(payload.startsAt);

  const bodyHtml = `
    <h1 style="margin:0 0 8px;font-size:22px;color:#991b1b;">Payment Not Completed</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#334155;">
      Hi ${escapeHtml(name)}, we could not complete the payment for your booking. <strong>Your booking is not confirmed yet.</strong>
    </p>
    <div style="padding:14px 16px;background-color:#fef2f2;border:1px solid #fecaca;border-radius:10px;font-size:13px;line-height:1.6;margin-bottom:18px;color:#7f1d1d;">
      <div><strong>Event:</strong> ${escapeHtml(payload.eventName)}</div>
      <div><strong>Date &amp; Time:</strong> ${escapeHtml(formattedDate)}</div>
      <div><strong>Venue:</strong> ${escapeHtml(payload.venue)}</div>
      <div><strong>Booking Reference:</strong> ${escapeHtml(payload.bookingId)}</div>
      <div><strong>Payment Status:</strong> ${escapeHtml(payload.paymentStatus)}</div>
      <div><strong>Reason:</strong> ${escapeHtml(payload.failureReason)}</div>
    </div>
    <p style="margin:0 0 18px;font-size:13px;color:#334155;">
      ${
        payload.canRetry
          ? 'Your temporary seat hold is still active. You can retry payment from My Bookings before the hold expires.'
          : 'Your seat hold has expired or is no longer active. Please select seats again on the event page.'
      }
    </p>
    <a href="${escapeHtml(payload.retryUrl)}" style="display:inline-block;padding:10px 18px;background-color:#0f172a;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;">${
      payload.canRetry ? 'Retry Payment' : 'Browse Events'
    }</a>
  `;

  const text = [
    `Hi ${name},`,
    '',
    `Payment failed for your booking (${payload.bookingId}) for ${payload.eventName}.`,
    `Your booking is NOT confirmed.`,
    `Venue: ${payload.venue}`,
    `Date & Time: ${formattedDate}`,
    `Payment Status: ${payload.paymentStatus}`,
    `Reason: ${payload.failureReason}`,
    '',
    payload.canRetry
      ? `Your hold is still active. Retry payment here: ${payload.retryUrl}`
      : `Please select seats again: ${payload.retryUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapHtmlLayout(subject, 'Payment Failed', '#fca5a5', bodyHtml),
    text,
  };
}

export function renderBookingCancellationEmail(payload: BookingCancellationEmailPayload): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `Booking Cancelled: ${payload.eventName}`;
  const name = payload.customerName || 'there';
  const myBookingsUrl = buildSafeAppUrl(payload.appBaseUrl, '/my-bookings');
  const seatsText = payload.cancelledSeats.length > 0 ? payload.cancelledSeats.join(', ') : 'All booking seats';

  const bodyHtml = `
    <h1 style="margin:0 0 8px;font-size:22px;color:#0f172a;">Booking Cancelled</h1>
    <p style="margin:0 0 16px;font-size:14px;color:#334155;">
      Hi ${escapeHtml(name)}, your booking for <strong>${escapeHtml(payload.eventName)}</strong> has been cancelled and any associated tickets are no longer valid for entry.
    </p>
    <div style="padding:14px 16px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;line-height:1.6;margin-bottom:18px;">
      <div><strong>Booking ID:</strong> ${escapeHtml(payload.bookingId)}</div>
      <div><strong>Event:</strong> ${escapeHtml(payload.eventName)}</div>
      ${payload.venue ? `<div><strong>Venue:</strong> ${escapeHtml(payload.venue)}</div>` : ''}
      ${payload.startsAt ? `<div><strong>Date &amp; Time:</strong> ${escapeHtml(formatDateTime(payload.startsAt))}</div>` : ''}
      <div><strong>Cancelled Seats:</strong> ${escapeHtml(seatsText)}</div>
      ${payload.cancellationReason ? `<div><strong>Reason:</strong> ${escapeHtml(payload.cancellationReason)}</div>` : ''}
      <div><strong>Refund Status:</strong> ${escapeHtml(payload.refundStatus)}</div>
      ${payload.refundNote ? `<div><strong>Refund Info:</strong> ${escapeHtml(payload.refundNote)}</div>` : ''}
    </div>
    <a href="${escapeHtml(myBookingsUrl)}" style="display:inline-block;padding:10px 18px;background-color:#ffffff;color:#0f172a;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;border:2px solid #0f172a;">View My Bookings</a>
  `;

  const text = [
    `Hi ${name},`,
    '',
    `Your booking (${payload.bookingId}) for ${payload.eventName} has been cancelled and its tickets are no longer valid for entry.`,
    `Cancelled Seats: ${seatsText}`,
    ...(payload.cancellationReason ? [`Reason: ${payload.cancellationReason}`] : []),
    `Refund Status: ${payload.refundStatus}`,
    ...(payload.refundNote ? [`Refund Info: ${payload.refundNote}`] : []),
    '',
    `View My Bookings: ${myBookingsUrl}`,
  ].join('\n');

  return {
    subject,
    html: wrapHtmlLayout(subject, 'Cancelled', '#fed7aa', bodyHtml),
    text,
  };
}
