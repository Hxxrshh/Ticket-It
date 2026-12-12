import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  MapPin,
  QrCode,
  Search,
  ShieldCheck,
  Ticket,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EventArtwork } from '../components/EventArtwork';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { BookingWithEventDto } from '../types/api';
import {
  formatCurrency,
  formatFullDateTime,
  formatRemainingTime,
  getCategoryTheme,
} from '../utils/format';
import { startServerBackedCheckout } from '../utils/checkout';

interface MyBookingsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function TicketBarcode({ seed }: { seed: string }) {
  const bars = Array.from({ length: 28 }, (_, i) => {
    const code = seed.charCodeAt(i % seed.length);
    const width = (code + i) % 3 === 0 ? 3 : 1.5;
    return { x: i * 5.2, width };
  });

  return (
    <svg viewBox="0 0 148 26" className="w-36 h-6 text-slate-900" aria-hidden="true">
      {bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y="0" width={bar.width} height="26" fill="currentColor" />
      ))}
    </svg>
  );
}

export function MyBookingsPage({ onNotify }: MyBookingsPageProps) {
  const { token } = useAuth();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'upcoming' | 'pending_payment' | 'past' | 'cancelled'
  >('all');
  const [page, setPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [passTarget, setPassTarget] = useState<BookingWithEventDto | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<BookingWithEventDto | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [releasingId, setReleasingId] = useState<string | null>(null);

  const fetchBookings = useCallback(async () => {
    if (!token) return { bookings: [] };
    return apiClient.getMyBookings(token, { page, pageSize: 20 });
  }, [token, page]);

  const { data, loading, error, refetch, setData } = useResource(fetchBookings, [fetchBookings]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const bookings = data?.bookings ?? [];
  const pagination = data?.pagination;
  const confirmedCount = bookings.filter((b) => b.status === 'confirmed').length;
  const pendingCount = bookings.filter((b) => b.status === 'pending_payment').length;
  const upcomingCount = bookings.filter(
    (b) => b.status === 'confirmed' && Date.parse(b.event.startsAt) > nowMs,
  ).length;
  const pastCount = bookings.filter(
    (b) => b.status === 'confirmed' && Date.parse(b.event.startsAt) <= nowMs,
  ).length;
  const cancelledCount = bookings.filter(
    (b) => b.status === 'cancelled' || b.status === 'expired',
  ).length;
  const totalConfirmedSpend = bookings
    .filter((b) => b.status === 'confirmed')
    .reduce((sum, b) => sum + b.totalPrice, 0);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      const isUpcoming = b.status === 'confirmed' && Date.parse(b.event.startsAt) > nowMs;
      const isPast = b.status === 'confirmed' && Date.parse(b.event.startsAt) <= nowMs;
      if (statusFilter === 'upcoming' && !isUpcoming) return false;
      if (statusFilter === 'pending_payment' && b.status !== 'pending_payment') return false;
      if (statusFilter === 'past' && !isPast) return false;
      if (
        statusFilter === 'cancelled' &&
        b.status !== 'cancelled' &&
        b.status !== 'expired'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.event.name.toLowerCase().includes(q) ||
        b.event.eventCode.toLowerCase().includes(q) ||
        b.event.venue.toLowerCase().includes(q) ||
        b.id.toLowerCase().includes(q)
      );
    });
  }, [bookings, statusFilter, searchQuery, nowMs]);

  const handleReleaseHold = async (booking: BookingWithEventDto) => {
    if (!token) return;
    setReleasingId(booking.id);
    try {
      const res = await apiClient.releaseHold(token, booking.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              bookings: prev.bookings.map((b) =>
                b.id === booking.id
                  ? { ...b, status: res.booking.status, cancelledAt: res.booking.cancelledAt }
                  : b,
              ),
            }
          : prev,
      );
      onNotify('success', `Released seat hold for ${booking.event.name}.`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Unable to release hold right now.',
      );
    } finally {
      setReleasingId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!token || !cancelTarget) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await apiClient.cancelBooking(token, cancelTarget.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              bookings: prev.bookings.map((b) =>
                b.id === cancelTarget.id
                  ? {
                      ...b,
                      status: res.booking.status,
                      cancelledAt: res.booking.cancelledAt,
                    }
                  : b,
              ),
            }
          : prev,
      );
      onNotify(
        'success',
        `Cancelled ${cancelTarget.tickets} ticket(s) for ${cancelTarget.event.name}. Seats returned.`,
      );
      setCancelTarget(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCancelError(err.message);
      } else {
        setCancelError('Unable to cancel booking right now.');
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F3EF] bg-paper-grain pb-16">
      <section className="bg-[#FFE600] bg-halftone border-b-2 border-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-slate-950 leading-none">
              My Bookings
            </h1>
            <p className="text-sm sm:text-base font-medium text-slate-900 mt-2">
              Newest reservations first. Locked price snapshots stay protected; cancel anytime
              before doors open.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-white border-2 border-slate-900 rounded-xl px-4 py-2 shadow-[3px_3px_0px_#0f172a]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Active Passes
              </div>
              <div className="font-display text-xl font-bold text-slate-950">{confirmedCount}</div>
            </div>
            <div className="bg-white border-2 border-slate-900 rounded-xl px-4 py-2 shadow-[3px_3px_0px_#0f172a]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Confirmed Total
              </div>
              <div className="font-display text-xl font-bold text-slate-950">
                {formatCurrency(
                  totalConfirmedSpend,
                  bookings.find((b) => b.status === 'confirmed')?.currency ||
                    bookings[0]?.event?.currency ||
                    'INR',
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8">
        {error && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 flex items-center justify-between gap-3"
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

        {loading ? (
          <div className="space-y-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-44 rounded-2xl border-2 border-slate-300 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : bookings.length === 0 ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center shadow-[4px_4px_0px_#0f172a]">
            <Ticket className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h2 className="font-display text-2xl font-bold text-slate-950">
              You have no bookings yet
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Explore upcoming concerts, talks, and matches to reserve your first ticket stub.
            </p>
            <Link
              to="/events"
              className="inline-block mt-5 px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-sm font-bold shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700"
            >
              Browse Events
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Interactive Filter Tabs + Search Bar */}
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-3.5 shadow-[4px_4px_0px_#0f172a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { id: 'all' as const, label: `All (${bookings.length})` },
                  { id: 'upcoming' as const, label: `Upcoming (${upcomingCount})` },
                  { id: 'pending_payment' as const, label: `Pending Hold (${pendingCount})` },
                  { id: 'past' as const, label: `Past (${pastCount})` },
                  { id: 'cancelled' as const, label: `Cancelled / Expired (${cancelledCount})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl border-2 text-xs font-bold cursor-pointer transition-colors ${
                      statusFilter === tab.id
                        ? 'bg-slate-950 text-[#FFE600] border-slate-950'
                        : 'bg-[#FAF9F6] text-slate-700 border-slate-300 hover:border-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Filter bookings"
                  placeholder="Filter by code or title..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl border-2 border-slate-300 text-xs font-medium focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {filteredBookings.length === 0 ? (
              <div className="bg-white border-2 border-slate-900 rounded-2xl p-8 text-center">
                <p className="font-display text-lg font-bold text-slate-900">
                  No passes match this view
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setSearchQuery('');
                  }}
                  className="mt-3 px-4 py-1.5 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-xs font-bold cursor-pointer"
                >
                  Show all bookings
                </button>
              </div>
            ) : (
              filteredBookings.map((booking, idx) => {
              const theme = getCategoryTheme(booking.event.category);
              const isConfirmed = booking.status === 'confirmed';
              const isPendingHold = booking.status === 'pending_payment';
              const isStarted = Date.parse(booking.event.startsAt) <= nowMs;
              const canCancel = isConfirmed && !isStarted;
              const assignedSeats = booking.seats ?? [];
              const hasAssignedSeats = assignedSeats.length > 0;
              const itemCurrency = booking.currency || booking.event.currency || 'INR';
              const displayTotal = formatCurrency(
                hasAssignedSeats ? booking.totalAmount || booking.totalPrice : booking.totalPrice,
                itemCurrency,
              );

              return (
                <article
                  key={booking.id}
                  style={{ animationDelay: `${Math.min(idx, 6) * 50}ms` }}
                  className={`bg-white border-2 border-slate-900 rounded-2xl shadow-[5px_5px_0px_#0f172a] overflow-hidden grid grid-cols-1 md:grid-cols-12 animate-fade-up ${
                    !isConfirmed && !isPendingHold ? 'opacity-80' : ''
                  }`}
                >
                  {/* Artwork Strip */}
                  <div className="md:col-span-2 h-24 md:h-auto border-b-2 md:border-b-0 md:border-r-2 border-slate-900">
                    <EventArtwork
                      eventCode={booking.event.eventCode}
                      category={booking.event.category}
                    />
                  </div>

                  {/* Main Ticket Details */}
                  <div className="md:col-span-6 p-5 space-y-2.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-bold ${theme.pillBg} ${theme.pillText}`}
                      >
                        {booking.event.category}
                      </span>
                      <span className="font-mono-code text-xs font-bold text-slate-500">
                        {booking.event.eventCode}
                      </span>
                    </div>

                    <h2 className="font-display text-2xl font-bold text-slate-950 break-words">
                      <Link
                        to={`/events/${booking.event.id}`}
                        className="hover:text-indigo-700 transition-colors"
                      >
                        {booking.event.name}
                      </Link>
                    </h2>

                    <div className="grid sm:grid-cols-2 gap-2 text-sm text-slate-600 pt-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="truncate">{booking.event.venue} </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{formatFullDateTime(booking.event.startsAt)} </span>
                      </div>
                    </div>

                    {hasAssignedSeats && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {assignedSeats.map((s) => (
                          <span
                            key={s.eventSeatId}
                            className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono-code text-xs font-bold"
                          >
                            {s.sectionName} · {s.seatLabel}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="pt-2 flex items-center gap-4 text-xs text-slate-500 flex-wrap">
                      <span>
                        Admits <strong className="text-slate-900"> {booking.tickets} </strong>{' '}
                        {booking.tickets === 1 ? 'person' : 'people'}
                      </span>
                      <span>•</span>
                      <span>Booked {formatFullDateTime(booking.bookedAt)} </span>
                      {isPendingHold && booking.expiresAt && (
                        <>
                          <span>•</span>
                          <span className="font-mono-code font-bold text-rose-700">
                            Expires in {formatRemainingTime(booking.expiresAt, nowMs)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Perforated Tear Line + Right Ticket Stub */}
                  <div className="md:col-span-4 border-t-2 md:border-t-0 md:border-l-2 border-dashed border-slate-400 p-5 bg-[#FAF9F6] flex flex-col justify-between gap-4 relative">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                          {isPendingHold ? 'Payable Total' : 'Locked Total'}
                        </div>
                        <div className="font-display text-2xl font-bold text-slate-950">
                          {displayTotal}
                        </div>
                        {!hasAssignedSeats && (
                          <div className="text-xs text-slate-500">
                            {booking.tickets} × {formatCurrency(booking.unitPriceAtBooking, itemCurrency)}
                          </div>
                        )}
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold uppercase ${
                          isConfirmed
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : isPendingHold
                              ? 'bg-amber-100 text-amber-950 border border-amber-400'
                              : 'bg-slate-200 text-slate-700 border border-slate-300'
                        }`}
                      >
                        {isConfirmed ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : isPendingHold ? (
                          <Clock className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{booking.status.replace('_', ' ')}</span>
                      </span>
                    </div>

                    <div className="space-y-3">
                      <TicketBarcode seed={booking.id} />
                      <div className="font-mono-code text-[10px] text-slate-400 truncate">
                        REF {booking.id.slice(0, 8).toUpperCase()}
                      </div>

                      <div className="flex items-center gap-2">
                        {isConfirmed && (
                          <button
                            type="button"
                            onClick={() => {
                              setCopiedPass(false);
                              setPassTarget(booking);
                            }}
                            className="inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 font-bold text-xs hover:brightness-95 cursor-pointer shrink-0"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>View Pass</span>
                          </button>
                        )}

                        {isPendingHold ? (
                          <div className="flex flex-1 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!token) return;
                                void startServerBackedCheckout({
                                  token,
                                  bookingId: booking.id,
                                  eventName: booking.event.name,
                                  onConfirmed: (confirmed) => {
                                    setData((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            bookings: prev.bookings.map((b) =>
                                              b.id === booking.id
                                                ? { ...b, status: confirmed.status, bookingStatus: confirmed.status }
                                                : b,
                                            ),
                                          }
                                        : prev,
                                    );
                                    onNotify('success', `Payment verified! ${booking.event.name} confirmed.`);
                                  },
                                  onError: (msg) => onNotify('error', msg),
                                });
                              }}
                              className="flex-1 py-2 px-3 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white font-bold text-xs hover:bg-indigo-700 cursor-pointer"
                            >
                              Pay Now
                            </button>
                            <button
                              type="button"
                              disabled={releasingId === booking.id}
                              onClick={() => void handleReleaseHold(booking)}
                              className="py-2 px-3 rounded-xl border-2 border-rose-700 bg-white text-rose-700 font-bold text-xs hover:bg-rose-600 hover:text-white inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{releasingId === booking.id ? '...' : 'Release Hold'}</span>
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!canCancel}
                            onClick={() => {
                              setCancelError(null);
                              setCancelTarget(booking);
                            }}
                            className={`flex-1 py-2 px-3 rounded-xl border-2 font-bold text-sm transition-colors ${
                              canCancel
                                ? 'border-slate-900 bg-white text-rose-700 hover:bg-rose-600 hover:text-white cursor-pointer'
                                : 'border-slate-300 bg-slate-100 text-slate-400 cursor-not-allowed'
                            }`}
                          >
                            {!isConfirmed
                              ? booking.status === 'expired'
                                ? 'Expired'
                                : 'Cancelled'
                              : isStarted
                                ? 'Event Started'
                                : 'Cancel Booking'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            }))}

            {pagination && pagination.totalPages > 1 && (
              <div className="pt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-sm font-bold disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Prev
                </button>
                <span className="font-mono-code text-xs font-bold text-slate-700">
                  Page {pagination.page} of {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-sm font-bold disabled:opacity-40 cursor-pointer"
                >
                  Next
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {passTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="digital-pass-title"
            className="w-full max-w-md bg-white border-2 border-slate-900 rounded-2xl overflow-hidden shadow-[8px_8px_0px_#0f172a] animate-modal-pop"
          >
            <div className="relative h-24 border-b-2 border-slate-900">
              <EventArtwork
                eventCode={passTarget.event.eventCode}
                category={passTarget.event.category}
              />
              <button
                type="button"
                aria-label="Close digital pass"
                onClick={() => setPassTarget(null)}
                className="absolute top-3 right-3 p-1.5 rounded-lg bg-white border-2 border-slate-900 text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <span className="font-mono-code text-xs font-bold uppercase text-blue-700">
                  {passTarget.event.eventCode} • Official E-Ticket Pass
                </span>
                <h2 id="digital-pass-title" className="font-display text-2xl font-bold text-slate-950 mt-0.5">
                  {passTarget.event.name}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {passTarget.event.venue} • {formatFullDateTime(passTarget.event.startsAt)}
                </p>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF9F6] border-2 border-dashed border-slate-400 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Booking Reference
                    </div>
                    <div className="font-mono-code text-base font-bold text-slate-950">
                      REF {passTarget.id.slice(0, 8).toUpperCase()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        ?.writeText(passTarget.id.slice(0, 8).toUpperCase())
                        .catch(() => undefined);
                      setCopiedPass(true);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-900 bg-white text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedPass ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedPass ? 'Copied!' : 'Copy REF'}</span>
                  </button>
                </div>
                <TicketBarcode seed={passTarget.id} />
                <div className="flex items-center justify-between text-xs text-slate-600 pt-1 border-t border-slate-200">
                  <span>
                    Admits <strong className="text-slate-950">{passTarget.tickets}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Locked{' '}
                    {formatCurrency(
                      passTarget.totalPrice,
                      passTarget.currency || passTarget.event.currency || 'INR',
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel this booking?"
        description={
          cancelTarget
            ? `Your ${cancelTarget.tickets} ticket(s) for ${cancelTarget.event.name} will be released immediately and cannot be undone.`
            : ''
        }
        confirmLabel="Yes, Cancel Booking"
        cancelLabel="Keep Booking"
        loading={cancelling}
        error={cancelError}
        onConfirm={handleConfirmCancel}
        onClose={() => {
          setCancelError(null);
          setCancelTarget(null);
        }}
      />
    </div>
  );
}
