import { ForbiddenError, NotFoundError } from '../domain/errors.js';
import type {
  PgTicketRepository,
  TicketStatus,
  TicketWithEventRecord,
} from '../repositories/pg-ticket.repository.js';
import type { IEmailService } from './email.service.js';
import {
  generateQrDataUrl,
  generateTicketPdfBuffer,
} from './ticket-assets.service.js';

export interface TicketDto {
  id: string;
  ticketCode: string;
  bookingId: string;
  eventId: string;
  userId: string;
  eventSeatId: string | null;
  sectionName: string | null;
  rowLabel: string | null;
  seatNumber: number | null;
  seatLabel: string | null;
  holderName: string | null;
  holderEmail: string;
  qrToken: string;
  qrDataUrl?: string;
  status: TicketStatus;
  issuedAt: string;
  checkedInAt: string | null;
  cancelledAt: string | null;
  event: {
    id: string;
    name: string;
    eventCode: string;
    venue: string;
    category: string;
    startsAt: string;
  };
}

function toTicketDto(record: TicketWithEventRecord, qrDataUrl?: string): TicketDto {
  return {
    id: record.id,
    ticketCode: record.ticketCode,
    bookingId: record.bookingId,
    eventId: record.eventId,
    userId: record.userId,
    eventSeatId: record.eventSeatId,
    sectionName: record.sectionName,
    rowLabel: record.rowLabel,
    seatNumber: record.seatNumber,
    seatLabel: record.seatLabel,
    holderName: record.holderName,
    holderEmail: record.holderEmail,
    qrToken: record.qrToken,
    ...(qrDataUrl ? { qrDataUrl } : {}),
    status: record.status,
    issuedAt: record.issuedAt.toISOString(),
    checkedInAt: record.checkedInAt ? record.checkedInAt.toISOString() : null,
    cancelledAt: record.cancelledAt ? record.cancelledAt.toISOString() : null,
    event: {
      id: record.eventId,
      name: record.eventName,
      eventCode: record.eventCode,
      venue: record.venue,
      category: record.category,
      startsAt: record.startsAt.toISOString(),
    },
  };
}

export class TicketService {
  constructor(
    private readonly ticketRepository: PgTicketRepository,
    private readonly qrSecret: string,
    private readonly emailService?: IEmailService,
  ) {}

  async issueForConfirmedBooking(
    bookingId: string,
    options?: { sendEmail?: boolean },
  ): Promise<TicketDto[]> {
    const records = await this.ticketRepository.issueTicketsForBooking(bookingId, this.qrSecret);
    if (records.length === 0) return [];

    if (options?.sendEmail && this.emailService) {
      const first = records[0];
      try {
        const pdfBuffers = await Promise.all(
          records.map(async (r) => ({
            filename: `${r.ticketCode}.pdf`,
            content: await generateTicketPdfBuffer({
              ticketCode: r.ticketCode,
              eventName: r.eventName,
              eventCode: r.eventCode,
              venue: r.venue,
              startsAt: r.startsAt.toISOString(),
              sectionName: r.sectionName,
              seatLabel: r.seatLabel,
              holderName: r.holderName,
              holderEmail: r.holderEmail,
              bookingId: r.bookingId,
              qrToken: r.qrToken,
              status: r.status,
            }),
          })),
        );
        await this.emailService.sendBookingTicketsEmail({
          to: first.holderEmail,
          holderName: first.holderName,
          eventName: first.eventName,
          startsAt: first.startsAt.toISOString(),
          venue: first.venue,
          bookingId: first.bookingId,
          ticketCodes: records.map((r) => r.ticketCode),
          pdfAttachments: pdfBuffers,
        });
      } catch {
        // Never fail confirmed booking issuance if SMTP transport is temporarily unavailable
      }
    }

    return records.map((r) => toTicketDto(r));
  }

  async cancelForBooking(bookingId: string, options?: { sendEmail?: boolean }): Promise<void> {
    const existing =
      options?.sendEmail && this.emailService
        ? await this.ticketRepository.listByBookingId(bookingId).catch(() => [])
        : [];
    await this.ticketRepository.cancelTicketsForBooking(bookingId);
    if (options?.sendEmail && this.emailService && existing[0]) {
      try {
        await this.emailService.sendBookingCancelledEmail({
          to: existing[0].holderEmail,
          holderName: existing[0].holderName,
          eventName: existing[0].eventName,
          bookingId,
        });
      } catch {
        // Non-blocking notification
      }
    }
  }

  async listMyTickets(userId: string): Promise<{ tickets: TicketDto[] }> {
    const rows = await this.ticketRepository.listByUserId(userId);
    const tickets = await Promise.all(
      rows.map(async (row) => toTicketDto(row, await generateQrDataUrl(row.qrToken))),
    );
    return { tickets };
  }

  async getTicketById(input: {
    ticketId: string;
    userId: string;
    isAdmin?: boolean;
  }): Promise<{ ticket: TicketDto }> {
    const row = await this.ticketRepository.findById(input.ticketId);
    if (!row) {
      throw new NotFoundError('Ticket not found', 'TICKET_NOT_FOUND');
    }
    if (!input.isAdmin && row.userId !== input.userId) {
      throw new ForbiddenError('You are not allowed to access this ticket', 'TICKET_FORBIDDEN');
    }
    const qrDataUrl = await generateQrDataUrl(row.qrToken);
    return { ticket: toTicketDto(row, qrDataUrl) };
  }

  async getTicketPdf(input: {
    ticketId: string;
    userId: string;
    isAdmin?: boolean;
  }): Promise<{ filename: string; buffer: Buffer }> {
    const row = await this.ticketRepository.findById(input.ticketId);
    if (!row) {
      throw new NotFoundError('Ticket not found', 'TICKET_NOT_FOUND');
    }
    if (!input.isAdmin && row.userId !== input.userId) {
      throw new ForbiddenError('You are not allowed to download this ticket', 'TICKET_FORBIDDEN');
    }
    const buffer = await generateTicketPdfBuffer({
      ticketCode: row.ticketCode,
      eventName: row.eventName,
      eventCode: row.eventCode,
      venue: row.venue,
      startsAt: row.startsAt.toISOString(),
      sectionName: row.sectionName,
      seatLabel: row.seatLabel,
      holderName: row.holderName,
      holderEmail: row.holderEmail,
      bookingId: row.bookingId,
      qrToken: row.qrToken,
      status: row.status,
    });
    return { filename: `ticket-${row.ticketCode}.pdf`, buffer };
  }

  async scanAndCheckIn(input: {
    qrToken?: string;
    ticketCode?: string;
    eventId?: string;
    adminUserId: string;
  }): Promise<{ ticket: TicketDto }> {
    const updated = await this.ticketRepository.scanAndCheckIn({
      qrToken: input.qrToken,
      ticketCode: input.ticketCode,
      eventId: input.eventId,
      adminUserId: input.adminUserId,
      qrSecret: this.qrSecret,
    });
    return { ticket: toTicketDto(updated) };
  }

  async getEventCheckInSummary(eventId: string): Promise<{
    eventId: string;
    totalIssued: number;
    checkedIn: number;
    cancelled: number;
    recentCheckIns: TicketDto[];
  }> {
    const summary = await this.ticketRepository.getEventCheckInSummary(eventId);
    return {
      ...summary,
      recentCheckIns: summary.recentCheckIns.map((r) => toTicketDto(r)),
    };
  }
}
