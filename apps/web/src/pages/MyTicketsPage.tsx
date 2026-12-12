import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  MapPin,
  QrCode,
  Ticket,
  XCircle,
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { TicketDto, TicketStatus } from '../types/api';
import { formatFullDateTime } from '../utils/format';

interface MyTicketsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function MyTicketsPage({ onNotify }: MyTicketsPageProps) {
  const { token } = useAuth();
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchTickets = useCallback(async () => {
    if (!token) return { tickets: [] };
    return apiClient.listMyTickets(token);
  }, [token]);

  const { data, loading, error, refetch } = useResource(fetchTickets, [fetchTickets]);

  const tickets: TicketDto[] = data?.tickets ?? [];

  const filteredTickets = useMemo(() => {
    if (statusFilter === 'all') return tickets;
    return tickets.filter((t) => t.status === statusFilter);
  }, [tickets, statusFilter]);

  const handleDownloadPdf = async (ticket: TicketDto) => {
    if (!token) return;
    setDownloadingId(ticket.id);
    try {
      const blob = await apiClient.downloadTicketPdf(token, ticket.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ticket-${ticket.ticketCode}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('success', `Downloaded ${ticket.ticketCode}.pdf`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Unable to download PDF ticket.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCopyToken = async (ticket: TicketDto) => {
    try {
      await navigator.clipboard?.writeText(ticket.qrToken);
      setCopiedId(ticket.id);
      onNotify('success', `Copied QR pass token for ${ticket.ticketCode}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === ticket.id ? null : prev)), 2000);
    } catch {
      onNotify('error', 'Clipboard unavailable in this browser.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F3EF] bg-paper-grain pb-16">
      <section className="bg-[#FFE600] bg-halftone border-b-2 border-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-slate-950 leading-none">
              My Tickets
            </h1>
            <p className="text-sm sm:text-base font-medium text-slate-900 mt-2">
              Signed QR entry passes &amp; downloadable PDF tickets issued for confirmed bookings.
            </p>
          </div>
          <div className="bg-white border-2 border-slate-900 rounded-xl px-4 py-2 shadow-[3px_3px_0px_#0f172a]">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Active Passes
            </div>
            <div className="font-display text-xl font-bold text-slate-950">
              {tickets.filter((t) => t.status === 'issued').length}
            </div>
          </div>
        </div>
      </section>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        {error && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 flex items-center justify-between gap-3"
          >
            <span className="text-sm font-semibold text-rose-900">{error}</span>
            <button
              type="button"
              onClick={() => void refetch()}
              className="px-3.5 py-1.5 rounded-lg border-2 border-slate-900 bg-white text-sm font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { id: 'all' as const, label: `All (${tickets.length})` },
            {
              id: 'issued' as const,
              label: `Issued (${tickets.filter((t) => t.status === 'issued').length})`,
            },
            {
              id: 'checked_in' as const,
              label: `Checked In (${tickets.filter((t) => t.status === 'checked_in').length})`,
            },
            {
              id: 'cancelled' as const,
              label: `Cancelled (${tickets.filter((t) => t.status === 'cancelled').length})`,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl border-2 text-xs font-bold cursor-pointer transition-colors ${
                statusFilter === tab.id
                  ? 'bg-slate-950 text-[#FFE600] border-slate-950'
                  : 'bg-white text-slate-700 border-slate-300 hover:border-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {Array.from({ length: 2 }).map((_, i) => (
              <div
                key={i}
                className="h-56 rounded-2xl border-2 border-slate-300 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center shadow-[4px_4px_0px_#0f172a]">
            <Ticket className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h2 className="font-display text-2xl font-bold text-slate-950">No tickets found</h2>
            <p className="text-sm text-slate-600 mt-1">
              Confirmed bookings automatically issue QR and PDF passes here.
            </p>
            <Link
              to="/events"
              className="inline-block mt-5 px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold"
            >
              Browse Events
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {filteredTickets.map((ticket) => {
              const isIssued = ticket.status === 'issued';
              const isCheckedIn = ticket.status === 'checked_in';
              return (
                <article
                  key={ticket.id}
                  className={`bg-white border-2 border-slate-900 rounded-2xl shadow-[5px_5px_0px_#0f172a] overflow-hidden flex flex-col sm:flex-row ${
                    ticket.status === 'cancelled' ? 'opacity-75' : ''
                  }`}
                >
                  {/* QR Column */}
                  <div className="sm:w-44 p-4 bg-[#FAF9F6] border-b-2 sm:border-b-0 sm:border-r-2 border-dashed border-slate-400 flex flex-col items-center justify-center gap-2">
                    {ticket.qrDataUrl ? (
                      <img
                        src={ticket.qrDataUrl}
                        alt={`QR code for ${ticket.ticketCode}`}
                        className="w-32 h-32 rounded-lg border-2 border-slate-900 bg-white p-1"
                      />
                    ) : (
                      <div className="w-32 h-32 rounded-lg border-2 border-slate-300 bg-white flex items-center justify-center">
                        <QrCode className="w-12 h-12 text-slate-400" />
                      </div>
                    )}
                    <span className="font-mono-code text-xs font-extrabold text-slate-950">
                      {ticket.ticketCode}
                    </span>
                  </div>

                  {/* Ticket Details */}
                  <div className="flex-1 p-5 flex flex-col justify-between gap-4 min-w-0">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-mono-code text-xs font-bold text-slate-500">
                          {ticket.event.eventCode}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold uppercase ${
                            isIssued
                              ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                              : isCheckedIn
                                ? 'bg-indigo-100 text-indigo-900 border border-indigo-300'
                                : 'bg-slate-200 text-slate-700 border border-slate-300'
                          }`}
                        >
                          {isIssued || isCheckedIn ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5" />
                          )}
                          <span>{ticket.status.replace('_', ' ')}</span>
                        </span>
                      </div>

                      <h2 className="font-display text-xl font-bold text-slate-950 break-words">
                        {ticket.event.name}
                      </h2>

                      <div className="text-xs text-slate-600 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{ticket.event.venue}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatFullDateTime(ticket.event.startsAt)}</span>
                        </div>
                      </div>

                      <div className="inline-block px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-950 font-mono-code text-xs font-bold">
                        {ticket.sectionName && ticket.seatLabel
                          ? `${ticket.sectionName} · ${ticket.seatLabel}`
                          : ticket.seatLabel || 'General Admission'}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={downloadingId === ticket.id}
                        onClick={() => void handleDownloadPdf(ticket)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-xs font-bold hover:brightness-95 cursor-pointer disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingId === ticket.id ? 'Generating...' : 'Download PDF'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyToken(ticket)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 border-slate-300 bg-white text-slate-800 text-xs font-bold hover:border-slate-900 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{copiedId === ticket.id ? 'Copied QR!' : 'Copy QR Token'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
