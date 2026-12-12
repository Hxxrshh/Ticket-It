export interface EmailSeatLine {
  sectionName: string | null;
  rowLabel: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  price: number;
  currency: string;
}

export interface EmailPdfAttachment {
  filename: string;
  content: Buffer;
}

export interface BookingConfirmationEmailPayload {
  to: string;
  customerName: string | null;
  bookingId: string;
  eventName: string;
  startsAt: string;
  venue: string;
  location?: string | null;
  seats: EmailSeatLine[];
  ticketCount: number;
  totalAmount: number;
  currency: string;
  paymentStatus: string;
  paymentReference: string | null;
  bookingStatus: string;
  ticketCodes: string[];
  ticketDownloadUrls: Array<{ ticketCode: string; url: string }>;
  appBaseUrl: string;
  pdfAttachments?: EmailPdfAttachment[];
}

export interface TicketDeliveryEmailPayload {
  to: string;
  holderName: string | null;
  eventName: string;
  startsAt: string;
  venue: string;
  bookingId: string;
  tickets: Array<{
    ticketId: string;
    ticketCode: string;
    sectionName: string | null;
    rowLabel: string | null;
    seatLabel: string | null;
    pdfDownloadUrl: string;
  }>;
  appBaseUrl: string;
  pdfAttachments?: EmailPdfAttachment[];
}

export interface PaymentFailureEmailPayload {
  to: string;
  customerName: string | null;
  bookingId: string;
  eventName: string;
  startsAt: string;
  venue: string;
  paymentStatus: string;
  failureReason: string;
  canRetry: boolean;
  retryUrl: string;
}

export interface BookingCancellationEmailPayload {
  to: string;
  customerName: string | null;
  bookingId: string;
  eventName: string;
  startsAt?: string | null;
  venue?: string | null;
  cancelledSeats: string[];
  cancellationReason?: string | null;
  refundStatus: string;
  refundNote?: string | null;
  appBaseUrl: string;
}

export interface TicketEmailPayload {
  to: string;
  holderName: string | null;
  eventName: string;
  startsAt: string;
  venue: string;
  bookingId: string;
  ticketCodes: string[];
  pdfAttachments?: EmailPdfAttachment[];
}

export interface CancellationEmailPayload {
  to: string;
  holderName: string | null;
  eventName: string;
  bookingId: string;
}

export interface EmailSendResult {
  delivered: boolean;
  transportMode: 'smtp' | 'local_capture';
  messageId?: string;
}

export interface IEmailService {
  isSmtpConfigured(): boolean;
  sendBookingConfirmationEmail(payload: BookingConfirmationEmailPayload): Promise<EmailSendResult>;
  sendTicketDeliveryEmail(payload: TicketDeliveryEmailPayload): Promise<EmailSendResult>;
  sendPaymentFailureEmail(payload: PaymentFailureEmailPayload): Promise<EmailSendResult>;
  sendBookingCancellationEmail(payload: BookingCancellationEmailPayload): Promise<EmailSendResult>;
  // Backward-compatible aliases
  sendBookingTicketsEmail(payload: TicketEmailPayload): Promise<{ delivered: boolean; messageId?: string }>;
  sendBookingCancelledEmail(payload: CancellationEmailPayload): Promise<{ delivered: boolean; messageId?: string }>;
}
