import nodemailer, { type Transporter } from 'nodemailer';
import { buildSafeAppUrl, type EmailServiceConfig } from './email.config.js';
import {
  renderBookingCancellationEmail,
  renderBookingConfirmationEmail,
  renderPaymentFailureEmail,
  renderTicketDeliveryEmail,
} from './email.templates.js';
import type {
  BookingCancellationEmailPayload,
  BookingConfirmationEmailPayload,
  CancellationEmailPayload,
  EmailSendResult,
  IEmailService,
  PaymentFailureEmailPayload,
  TicketDeliveryEmailPayload,
  TicketEmailPayload,
} from './email.types.js';

export class NodemailerEmailService implements IEmailService {
  private readonly transporter: Transporter;
  private readonly fromAddress: string;
  private readonly appBaseUrl: string;
  private readonly smtpConfigured: boolean;

  constructor(config: Partial<EmailServiceConfig> & { from: string }) {
    this.fromAddress = config.from;
    this.appBaseUrl = config.appBaseUrl ?? 'http://localhost:5174';
    this.smtpConfigured = Boolean(config.host);

    if (config.host) {
      const port = config.port ?? 587;
      this.transporter = nodemailer.createTransport({
        host: config.host,
        port,
        secure: config.secure ?? port === 465,
        ...(config.user && config.pass
          ? { auth: { user: config.user, pass: config.pass } }
          : {}),
      });
    } else {
      // Development/test capture transport: captures structured MIME/JSON locally without pretending SMTP delivery occurred
      this.transporter = nodemailer.createTransport({ jsonTransport: true });
    }
  }

  isSmtpConfigured(): boolean {
    return this.smtpConfigured;
  }

  private getTransportMode(): 'smtp' | 'local_capture' {
    return this.smtpConfigured ? 'smtp' : 'local_capture';
  }

  async sendBookingConfirmationEmail(
    payload: BookingConfirmationEmailPayload,
  ): Promise<EmailSendResult> {
    const rendered = renderBookingConfirmationEmail({
      ...payload,
      appBaseUrl: payload.appBaseUrl || this.appBaseUrl,
    });
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: (payload.pdfAttachments ?? []).map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: 'application/pdf',
      })),
    });

    return {
      delivered: this.smtpConfigured,
      transportMode: this.getTransportMode(),
      messageId: info.messageId,
    };
  }

  async sendTicketDeliveryEmail(payload: TicketDeliveryEmailPayload): Promise<EmailSendResult> {
    const rendered = renderTicketDeliveryEmail({
      ...payload,
      appBaseUrl: payload.appBaseUrl || this.appBaseUrl,
    });
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      attachments: (payload.pdfAttachments ?? []).map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: 'application/pdf',
      })),
    });

    return {
      delivered: this.smtpConfigured,
      transportMode: this.getTransportMode(),
      messageId: info.messageId,
    };
  }

  async sendPaymentFailureEmail(payload: PaymentFailureEmailPayload): Promise<EmailSendResult> {
    const rendered = renderPaymentFailureEmail(payload);
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    return {
      delivered: this.smtpConfigured,
      transportMode: this.getTransportMode(),
      messageId: info.messageId,
    };
  }

  async sendBookingCancellationEmail(
    payload: BookingCancellationEmailPayload,
  ): Promise<EmailSendResult> {
    const rendered = renderBookingCancellationEmail({
      ...payload,
      appBaseUrl: payload.appBaseUrl || this.appBaseUrl,
    });
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: payload.to,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    });

    return {
      delivered: this.smtpConfigured,
      transportMode: this.getTransportMode(),
      messageId: info.messageId,
    };
  }

  async sendBookingTicketsEmail(
    payload: TicketEmailPayload,
  ): Promise<{ delivered: boolean; messageId?: string }> {
    const res = await this.sendBookingConfirmationEmail({
      to: payload.to,
      customerName: payload.holderName,
      bookingId: payload.bookingId,
      eventName: payload.eventName,
      startsAt: payload.startsAt,
      venue: payload.venue,
      seats: [],
      ticketCount: payload.ticketCodes.length,
      totalAmount: 0,
      currency: 'INR',
      paymentStatus: 'paid',
      paymentReference: null,
      bookingStatus: 'confirmed',
      ticketCodes: payload.ticketCodes,
      ticketDownloadUrls: payload.ticketCodes.map((code) => ({
        ticketCode: code,
        url: buildSafeAppUrl(this.appBaseUrl, '/my-tickets'),
      })),
      appBaseUrl: this.appBaseUrl,
      pdfAttachments: payload.pdfAttachments,
    });
    return { delivered: res.delivered, messageId: res.messageId };
  }

  async sendBookingCancelledEmail(
    payload: CancellationEmailPayload,
  ): Promise<{ delivered: boolean; messageId?: string }> {
    const res = await this.sendBookingCancellationEmail({
      to: payload.to,
      customerName: payload.holderName,
      bookingId: payload.bookingId,
      eventName: payload.eventName,
      cancelledSeats: [],
      refundStatus: 'Cancelled',
      appBaseUrl: this.appBaseUrl,
    });
    return { delivered: res.delivered, messageId: res.messageId };
  }
}

export * from './email.types.js';
export * from './email.templates.js';
export * from './email.config.js';
