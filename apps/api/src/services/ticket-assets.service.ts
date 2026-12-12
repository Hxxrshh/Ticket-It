import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface TicketPdfInput {
  ticketCode: string;
  eventName: string;
  eventCode: string;
  venue: string;
  startsAt: string;
  sectionName: string | null;
  seatLabel: string | null;
  holderName: string | null;
  holderEmail: string;
  bookingId: string;
  qrToken: string;
  status: string;
}

export function signQrToken(
  input: { ticketId: string; bookingId: string; eventId: string },
  secret: string,
): string {
  const payload = `${input.ticketId}:${input.bookingId}:${input.eventId}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `TKT1.${input.ticketId}.${sig}`;
}

export function parseQrToken(token: string): { ticketId: string; signature: string } | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'TKT1' || !parts[1] || !parts[2]) {
    return null;
  }
  return { ticketId: parts[1], signature: parts[2] };
}

export function verifyQrTokenSignature(
  input: { token: string; ticketId: string; bookingId: string; eventId: string },
  secret: string,
): boolean {
  const parsed = parseQrToken(input.token);
  if (!parsed || parsed.ticketId !== input.ticketId) {
    return false;
  }
  const expectedToken = signQrToken(
    { ticketId: input.ticketId, bookingId: input.bookingId, eventId: input.eventId },
    secret,
  );
  const expectedSig = expectedToken.split('.')[2];
  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(parsed.signature.trim().toLowerCase(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function generateQrDataUrl(qrToken: string): Promise<string> {
  return QRCode.toDataURL(qrToken, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

export async function generateQrPngBuffer(qrToken: string): Promise<Buffer> {
  return QRCode.toBuffer(qrToken, {
    width: 220,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
}

export async function generateTicketPdfBuffer(ticket: TicketPdfInput): Promise<Buffer> {
  const qrBuffer = await generateQrPngBuffer(ticket.qrToken);

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 36 });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    // Header Band
    doc.rect(0, 0, doc.page.width, 72).fill('#0f172a');
    doc
      .fillColor('#FFE600')
      .fontSize(20)
      .font('Helvetica-Bold')
      .text('TICKET-IT', 36, 22);
    doc
      .fillColor('#ffffff')
      .fontSize(10)
      .font('Helvetica')
      .text(`OFFICIAL E-TICKET  •  ${ticket.ticketCode}`, 36, 46);

    doc.moveDown(2.2);

    // Event Title
    doc.fillColor('#0f172a').fontSize(18).font('Helvetica-Bold').text(ticket.eventName, 36, 94);
    doc
      .fontSize(10)
      .font('Helvetica')
      .fillColor('#475569')
      .text(`Event Code: ${ticket.eventCode}   •   Status: ${ticket.status.toUpperCase()}`);

    doc.moveDown(1);

    // Details Box
    const boxTop = doc.y;
    doc
      .roundedRect(36, boxTop, doc.page.width - 72, 130, 8)
      .lineWidth(1.5)
      .strokeColor('#0f172a')
      .stroke();

    const seatDisplay =
      ticket.sectionName && ticket.seatLabel
        ? `${ticket.sectionName}  •  Seat ${ticket.seatLabel}`
        : ticket.seatLabel || 'General Admission';

    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#64748b')
      .text('DATE & TIME', 50, boxTop + 14)
      .fontSize(11)
      .font('Helvetica-Bold')
      .fillColor('#0f172a')
      .text(new Date(ticket.startsAt).toUTCString(), 50, boxTop + 26);

    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#64748b')
      .text('VENUE', 50, boxTop + 50)
      .fontSize(11)
      .font('Helvetica-Bold')
      .fillColor('#0f172a')
      .text(ticket.venue, 50, boxTop + 62);

    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#64748b')
      .text('SEAT ASSIGNMENT', 50, boxTop + 86)
      .fontSize(12)
      .font('Helvetica-Bold')
      .fillColor('#4338ca')
      .text(seatDisplay, 50, boxTop + 98);

    // Holder + QR
    const qrTop = boxTop + 150;
    doc.image(qrBuffer, 36, qrTop, { width: 130, height: 130 });

    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#64748b')
      .text('TICKET HOLDER', 184, qrTop + 12)
      .fontSize(11)
      .font('Helvetica-Bold')
      .fillColor('#0f172a')
      .text(ticket.holderName || ticket.holderEmail, 184, qrTop + 25, { width: 195 })
      .fontSize(9)
      .font('Helvetica')
      .fillColor('#475569')
      .text(ticket.holderEmail, 184, doc.y + 2, { width: 195 });

    doc
      .fontSize(9)
      .font('Helvetica-Bold')
      .fillColor('#64748b')
      .text('BOOKING REFERENCE', 184, qrTop + 82)
      .fontSize(9)
      .font('Helvetica')
      .fillColor('#0f172a')
      .text(ticket.bookingId, 184, qrTop + 95, { width: 195 });

    doc
      .fontSize(8)
      .fillColor('#64748b')
      .text(
        'Present this QR code at the venue entrance for single-use scan verification.',
        36,
        qrTop + 145,
        { align: 'center', width: doc.page.width - 72 },
      );

    doc.end();
  });
}
