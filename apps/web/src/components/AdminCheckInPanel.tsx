import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, QrCode, RefreshCw, ScanLine, XCircle } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import type { EventCheckInSummaryDto, EventDto, TicketDto } from '../types/api';
import { formatFullDateTime } from '../utils/format';

interface AdminCheckInPanelProps {
  token: string;
  events: EventDto[];
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function AdminCheckInPanel({ token, events, onNotify }: AdminCheckInPanelProps) {
  const [selectedEventId, setSelectedEventId] = useState<string>(events[0]?.id ?? '');
  const [scanInput, setScanInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [lastResult, setLastResult] = useState<{
    ok: boolean;
    message: string;
    ticket?: TicketDto;
  } | null>(null);
  const [summary, setSummary] = useState<EventCheckInSummaryDto | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);

  const loadSummary = useCallback(
    async (eventId: string) => {
      if (!eventId) {
        setSummary(null);
        return;
      }
      setLoadingSummary(true);
      try {
        const res = await apiClient.getEventCheckIns(token, eventId);
        setSummary(res);
      } catch {
        setSummary(null);
      } finally {
        setLoadingSummary(false);
      }
    },
    [token],
  );

  useEffect(() => {
    if (!selectedEventId && events[0]?.id) {
      setSelectedEventId(events[0].id);
    }
  }, [events, selectedEventId]);

  useEffect(() => {
    if (selectedEventId) {
      void loadSummary(selectedEventId);
    }
  }, [selectedEventId, loadSummary]);

  const handleScanSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const raw = scanInput.trim();
    if (!raw) return;

    setScanning(true);
    setLastResult(null);

    const payload = raw.startsWith('TKT1.')
      ? { qrToken: raw, ...(selectedEventId ? { eventId: selectedEventId } : {}) }
      : { ticketCode: raw, ...(selectedEventId ? { eventId: selectedEventId } : {}) };

    try {
      const res = await apiClient.scanTicket(token, payload);
      setLastResult({
        ok: true,
        message: `Checked in ${res.ticket.ticketCode} (${res.ticket.sectionName || 'GA'} ${res.ticket.seatLabel || ''})`,
        ticket: res.ticket,
      });
      setScanInput('');
      onNotify('success', `Checked in ${res.ticket.ticketCode}`);
      if (selectedEventId) {
        void loadSummary(selectedEventId);
      }
    } catch (err) {
      const message =
        err instanceof ApiClientError ? err.message : 'Ticket scan verification failed.';
      setLastResult({ ok: false, message });
      onNotify('error', message);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Scanner Input */}
      <div className="lg:col-span-5 bg-white border-2 border-slate-900 rounded-2xl p-6 shadow-[4px_4px_0px_#0f172a] space-y-4">
        <div className="flex items-center gap-2">
          <ScanLine className="w-5 h-5 text-indigo-600" />
          <h2 className="font-display text-xl font-bold text-slate-950">
            Gate QR Check-In Scanner
          </h2>
        </div>

        <div>
          <label
            htmlFor="checkin-event-select"
            className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1"
          >
            Event Gate Filter
          </label>
          <select
            id="checkin-event-select"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm bg-white"
          >
            <option value="">All Events</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.name} ({ev.eventCode})
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleScanSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="qr-scan-input"
              className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1"
            >
              QR Token or Ticket Code
            </label>
            <input
              id="qr-scan-input"
              type="text"
              placeholder="Paste TKT1.<id>.<sig> or TKT-XXXXXXXX"
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border-2 border-slate-900 font-mono-code text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <button
            type="submit"
            disabled={scanning || !scanInput.trim()}
            className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <QrCode className="w-4 h-4" />
            <span>{scanning ? 'Verifying...' : 'Verify & Check In'}</span>
          </button>
        </form>

        {lastResult && (
          <div
            role="status"
            className={`p-4 rounded-xl border-2 text-sm flex items-start gap-2.5 ${
              lastResult.ok
                ? 'bg-emerald-50 border-emerald-600 text-emerald-950'
                : 'bg-rose-50 border-rose-600 text-rose-950'
            }`}
          >
            {lastResult.ok ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 min-w-0">
              <div className="font-bold">{lastResult.ok ? 'Check-In Approved' : 'Entry Denied'}</div>
              <p className="text-xs break-words">{lastResult.message}</p>
              {lastResult.ticket && (
                <p className="text-xs font-mono-code">
                  Holder: {lastResult.ticket.holderName || lastResult.ticket.holderEmail}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Event Check-In Summary */}
      <div className="lg:col-span-7 bg-white border-2 border-slate-900 rounded-2xl p-6 shadow-[4px_4px_0px_#0f172a] space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-xl font-bold text-slate-950">Check-In Telemetry</h3>
          {selectedEventId && (
            <button
              type="button"
              onClick={() => void loadSummary(selectedEventId)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border-2 border-slate-300 text-xs font-bold hover:border-slate-900 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          )}
        </div>

        {!selectedEventId ? (
          <p className="text-sm text-slate-600">Select an event to inspect gate check-in counts.</p>
        ) : loadingSummary && !summary ? (
          <div className="h-32 bg-slate-100 rounded-xl animate-pulse" />
        ) : summary ? (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-[#FAF9F6] border border-slate-200">
                <div className="text-[10px] font-bold uppercase text-slate-500">Total Issued</div>
                <div className="font-display text-2xl font-bold text-slate-950">
                  {summary.totalIssued}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] font-bold uppercase text-emerald-700">Checked In</div>
                <div className="font-display text-2xl font-bold text-emerald-900">
                  {summary.checkedIn}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                <div className="text-[10px] font-bold uppercase text-rose-700">Cancelled</div>
                <div className="font-display text-2xl font-bold text-rose-900">
                  {summary.cancelled}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Recent Check-Ins
              </div>
              {summary.recentCheckIns.length === 0 ? (
                <p className="text-sm text-slate-500">No attendees checked in yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                  {summary.recentCheckIns.map((t) => (
                    <div
                      key={t.id}
                      className="p-3 flex items-center justify-between gap-2 text-xs bg-white"
                    >
                      <div>
                        <span className="font-mono-code font-bold text-slate-950">
                          {t.ticketCode}
                        </span>{' '}
                        <span className="text-slate-600">
                          · {t.holderName || t.holderEmail} ({t.seatLabel || 'GA'})
                        </span>
                      </div>
                      <span className="text-slate-500 font-mono-code">
                        {t.checkedInAt ? formatFullDateTime(t.checkedInAt) : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">Unable to load check-in summary.</p>
        )}
      </div>
    </div>
  );
}
