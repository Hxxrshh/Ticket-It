import nodemailer, { type Transporter } from 'nodemailer';

export interface TicketEmailPayload {
  to: string;
  holderName: string | null;
  eventName: string;
  startsAt: string;
  venue: string;
  bookingId: string;
  ticketCodes: string[];
  pdfAttachments?: Array<{ filename: string; content: Buffer }>;
}

export interface CancellationEmailPayload {
  to: string;
  holderName: string | null;
  eventName: string;
  bookingId: string;
}

export interface IEmailService {
  sendBookingTicketsEmail(payload: TicketEmailPayload): Promise<{ delivered: boolean; messageId?: string }>;
  sendBookingCancelledEmail(payload: CancellationEmailPayload): Promise<{ delivered: boolean; messageId?: string }>;
}

export class NodemailerEmailService implements IEmailService {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor(config: {
    host?: string;
    port?: number;
    user?: string;
    pass?: string;
    from: string;
  }) {
    this.fromAddress = config.from;
    if (config.host) {
      this.transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port ?? 587,
        secure: (config.port ?? 587) === 465,
        ...(config.user && config.pass
          ? { auth: { user: config.user, pass: config.pass } }
          : {}),
      });
    } else {
      // Structured JSON transport in dev/test when SMTP_HOST is not configured
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
    }
  }

  async sendBookingTicketsEmail(
    payload: TicketEmailPayload,
  ): Promise<{ delivered: boolean; messageId?: string }> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: `Your Ticket-It Passes for ${payload.eventName}`,
      text: [
        `Hi ${payload.holderName || 'there'},`,
        '',
        `Your booking (${payload.bookingId}) for ${payload.eventName} is confirmed!`,
        `Venue: ${payload.venue}`,
        `Date: ${new Date(payload.startsAt).toUTCString()}`,
        `Tickets: ${payload.ticketCodes.join(', ')}`,
        '',
        'Your PDF tickets are attached and also available in My Tickets.',
      ].join('\n'),
      attachments: (payload.pdfAttachments ?? []).map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: 'application/pdf',
      })),
    });

    return { delivered: true, messageId: info.messageId };
  }

  async sendBookingCancelledEmail(
    payload: CancellationEmailPayload,
  ): Promise<{ delivered: boolean; messageId?: string }> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: `Booking Cancelled: ${payload.eventName}`,
      text: [
        `Hi ${payload.holderName || 'there'},`,
        '',
        `Your booking (${payload.bookingId}) for ${payload.eventName} has been cancelled and its tickets are no longer valid for entry.`,
      ].join('\n'),
    });

    return { delivered: true, messageId: info.messageId };
  }
}
