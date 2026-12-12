import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Ticket,
  Trash2,
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { AssignedSeatMap } from '../components/AssignedSeatMap';
import { BookingModal } from '../components/BookingModal';
import { EventArtwork } from '../components/EventArtwork';
import { StadiumMap } from '../components/stadium/StadiumMap';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { BookingDto, BookingHoldResponse, EventSeatDto } from '../types/api';
import {
  formatCurrency,
  formatFullDateTime,
  formatRemainingTime,
  getCategoryTheme,
} from '../utils/format';
import { startServerBackedCheckout } from '../utils/checkout';

interface EventDetailPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `hold-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function EventDetailPage({ onNotify }: EventDetailPageProps) {
  const { id } = useParams<{ id: string }>();
  const { token, user } = useAuth();
  const navigate = useNavigate();

  const fetchEventData = useCallback(async () => {
    if (!id) throw new Error('Missing event ID');
    const [detail, seatsRes] = await Promise.all([
      apiClient.getEventDetail(id, token),
      apiClient.getEventSeats(id, token),
    ]);
    return { detail, seats: seatsRes.seats };
  }, [id, token]);

  const { data, loading, error, refetch } = useResource(fetchEventData, [fetchEventData]);

  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [holdSubmitting, setHoldSubmitting] = useState(false);
  const [holdError, setHoldError] = useState<string | null>(null);
  const [activeHold, setActiveHold] = useState<BookingHoldResponse | null>(null);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [confirmedHoldBooking, setConfirmedHoldBooking] = useState<BookingDto | null>(null);
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [releasingHold, setReleasingHold] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [imgFailed, setImgFailed] = useState(false);

  // Legacy quantity-booking modal state (when event has no assigned seats)
  const [legacyModalOpen, setLegacyModalOpen] = useState(false);
  const [legacySubmitting, setLegacySubmitting] = useState(false);
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [legacyConfirmed, setLegacyConfirmed] = useState<BookingDto | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Poll seat availability every 12s while viewing assigned seating so concurrent holds/bookings reconcile
  useEffect(() => {
    if (!data?.detail?.totalAssignedSeats) return;
    const poll = window.setInterval(() => {
      if (
        !holdSubmitting &&
        !checkoutSubmitting &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        void refetch();
      }
    }, 12_000);
    return () => window.clearInterval(poll);
  }, [data?.detail?.totalAssignedSeats, holdSubmitting, checkoutSubmitting, refetch]);

  // Automatically invalidate expired active hold when server expiresAt is reached
  useEffect(() => {
    if (!activeHold) return;
    const expiryMs = Date.parse(activeHold.expiresAt);
    if (!Number.isNaN(expiryMs) && nowMs >= expiryMs) {
      setActiveHold(null);
      setSelectedSeatIds([]);
      setIdempotencyKey(createIdempotencyKey());
      setExpiredNotice('Your 5-minute seat hold expired. Please select available seats again.');
      void refetch();
    }
  }, [activeHold, nowMs, refetch]);

  const seats: EventSeatDto[] = data?.seats ?? [];
  const detail = data?.detail;
  const event = detail?.event;

  const selectedSeats = useMemo(() => {
    const set = new Set(selectedSeatIds);
    return seats.filter((s) => set.has(s.id));
  }, [seats, selectedSeatIds]);

  const selectedTotal = useMemo(
    () => selectedSeats.reduce((sum, s) => sum + s.price, 0),
    [selectedSeats],
  );

  const handleToggleSeat = (seatId: string) => {
    setHoldError(null);
    setExpiredNotice(null);
    setIdempotencyKey(createIdempotencyKey());
    setSelectedSeatIds((prev) =>
      prev.includes(seatId) ? prev.filter((sid) => sid !== seatId) : [...prev, seatId],
    );
  };

  const handleCreateHold = async () => {
    if (!event || selectedSeatIds.length === 0) return;
    if (!token) {
      navigate('/login', { state: { from: `/events/${event.id}` } });
      return;
    }

    setHoldSubmitting(true);
    setHoldError(null);
    setExpiredNotice(null);

    try {
      const hold = await apiClient.createHold(token, {
        eventId: event.id,
        seatIds: selectedSeatIds,
        idempotencyKey,
      });
      setActiveHold(hold);
      setSelectedSeatIds([]);
      setIdempotencyKey(createIdempotencyKey());
      onNotify(
        'success',
        `Held ${hold.seats.length} seat(s) for ${event.name}. Complete review before timer expires.`,
      );
      await refetch();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 409) {
          setHoldError(
            `${err.message} The seat map has been refreshed to show current availability.`,
          );
          setSelectedSeatIds([]);
          setIdempotencyKey(createIdempotencyKey());
          await refetch();
        } else {
          setHoldError(err.message);
        }
      } else {
        setHoldError('Could not create seat reservation. Please try again.');
      }
    } finally {
      setHoldSubmitting(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!token || !activeHold) return;
    setReleasingHold(true);
    setHoldError(null);
    try {
      await apiClient.releaseHold(token, activeHold.bookingId);
      setActiveHold(null);
      setSelectedSeatIds([]);
      setIdempotencyKey(createIdempotencyKey());
      onNotify('success', 'Seat hold released. Seats are available again.');
      await refetch();
    } catch (err) {
      const message =
        err instanceof ApiClientError ? err.message : 'Unable to release hold right now.';
      setHoldError(message);
    } finally {
      setReleasingHold(false);
    }
  };

  const handleLegacyBook = async (eventId: string, tickets: number) => {
    if (!token) {
      navigate('/login', { state: { from: `/events/${eventId}` } });
      return;
    }
    setLegacySubmitting(true);
    setLegacyError(null);
    try {
      const res = await apiClient.bookTickets(token, eventId, tickets);
      setLegacyConfirmed(res.booking);
      onNotify('success', `Booked ${tickets} ticket(s) for ${event?.name ?? 'event'}.`);
      await refetch();
    } catch (err) {
      setLegacyError(
        err instanceof ApiClientError ? err.message : 'Unable to book tickets right now.',
      );
    } finally {
      setLegacySubmitting(false);
    }
  };

  if (loading && !detail) {
    return (
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="h-6 w-36 bg-slate-200 rounded animate-pulse" />
        <div className="h-72 bg-white border-2 border-slate-900 rounded-2xl animate-pulse" />
        <div className="h-96 bg-white border-2 border-slate-900 rounded-2xl animate-pulse" />
      </main>
    );
  }

  if (error || !detail || !event) {
    return (
      <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900 hover:text-indigo-700 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Events
        </Link>
        <div className="bg-rose-50 border-2 border-rose-700 rounded-2xl p-6 text-rose-900">
          <h1 className="font-display text-2xl font-bold">Could not load event</h1>
          <p className="text-sm mt-1">{error || 'Event not found or unavailable.'}</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-4 px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-slate-900 text-sm font-bold cursor-pointer"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  const theme = getCategoryTheme(event.category);
  const hasAssignedSeating = detail.totalAssignedSeats > 0;
  const venueLine = detail.venueDetails
    ? `${detail.venueDetails.name} — ${detail.venueDetails.address}, ${detail.venueDetails.city}, ${detail.venueDetails.state}`
    : event.venue;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/events"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 border-slate-900 bg-white text-sm font-bold text-slate-900 hover:bg-slate-100 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Events
        </Link>

        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-2 border-slate-300 bg-white text-xs font-bold text-slate-700 hover:border-slate-900 hover:text-slate-950 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh availability
        </button>
      </div>

      {/* Event Hero Card */}
      <section className="bg-white border-2 border-slate-900 rounded-3xl overflow-hidden shadow-[6px_6px_0px_#0f172a] grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-5 relative min-h-[240px] bg-slate-900 border-b-2 lg:border-b-0 lg:border-r-2 border-slate-900">
          {event.imageUrl && !imgFailed ? (
            <img
              src={event.imageUrl}
              alt={event.name}
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover min-h-[240px]"
            />
          ) : (
            <EventArtwork
              category={event.category}
              eventCode={event.eventCode || event.name}
              className="w-full h-full min-h-[240px]"
            />
          )}
          <span className="absolute top-4 left-4 px-3 py-1 rounded-full bg-white/95 border-2 border-slate-900 text-xs font-bold text-slate-950">
            {event.eventCode}
          </span>
        </div>

        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${theme.pillBg} ${theme.pillText}`}
              >
                <span className={`w-2 h-2 rounded-full ${theme.dotPrimary}`} />
                {event.category}
              </span>
              {event.status !== 'published' && (
                <span className="px-2.5 py-1 rounded-full bg-amber-100 border border-amber-400 text-amber-900 text-xs font-bold uppercase">
                  {event.status}
                </span>
              )}
              {hasAssignedSeating && (
                <span className="px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold">
                  Assigned Seating
                </span>
              )}
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-950 tracking-tight">
              {event.name}
            </h1>

            {event.description && (
              <p className="text-slate-600 text-sm sm:text-base leading-relaxed">
                {event.description}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-sm text-slate-700">
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Date & Time
                  </div>
                  <div className="font-semibold text-slate-900">
                    {formatFullDateTime(event.startsAt)}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Venue & Address
                  </div>
                  <div className="font-semibold text-slate-900">{venueLine}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Pricing & Availability Strip */}
          <div className="pt-4 border-t-2 border-slate-100 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Starting From
                </div>
                <div className="font-display text-2xl font-extrabold text-slate-950">
                  {hasAssignedSeating
                    ? formatCurrency(detail.startingPrice, event.currency || 'INR')
                    : event.ticketPrice === 0
                      ? `Free (${formatCurrency(0, event.currency || 'INR')})`
                      : formatCurrency(event.ticketPrice, event.currency || 'INR')}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Available Seats
                </div>
                <div className="font-mono-code text-lg font-bold text-emerald-700">
                  {hasAssignedSeating
                    ? `${detail.availableAssignedSeats} / ${detail.totalAssignedSeats}`
                    : `${event.seatsAvailable} left`}
                </div>
              </div>
            </div>

            {!hasAssignedSeating && (
              <button
                type="button"
                disabled={event.seatsAvailable <= 0}
                onClick={() => {
                  if (!token) {
                    navigate('/login', { state: { from: `/events/${event.id}` } });
                    return;
                  }
                  setLegacyError(null);
                  setLegacyConfirmed(null);
                  setLegacyModalOpen(true);
                }}
                className="px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-blue-600 text-white font-bold text-sm shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {event.seatsAvailable <= 0 ? 'Sold Out' : 'Book Tickets'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Section Pricing Breakdown */}
      {hasAssignedSeating && detail.sections.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {detail.sections.map((sec) => (
            <div
              key={sec.sectionName}
              className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-[3px_3px_0px_#0f172a] flex items-center justify-between gap-3"
            >
              <div>
                <div className="font-display font-bold text-slate-950">{sec.sectionName}</div>
                <div className="text-xs text-slate-600 mt-0.5">
                  {sec.availableSeats} of {sec.totalSeats} available
                </div>
              </div>
              <div className="font-mono-code text-sm font-bold px-2.5 py-1 rounded-lg bg-[#FFE600] border border-slate-900">
                {formatCurrency(sec.price, sec.currency)}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Interactive Assigned-Seat Selection & Hold Flow */}
      {hasAssignedSeating && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-slate-950">
                Choose Your Seats
              </h2>
              <p className="text-sm text-slate-600">
                Live availability from PostgreSQL. Selecting a seat does not reserve it until you
                confirm a 5-minute hold.
              </p>
            </div>

            {detail.venueDetails?.venueType === 'stadium' ||
            detail.sections.some((s) => s.geometryConfig?.x !== undefined) ? (
              <StadiumMap
                seats={seats}
                sectionsMeta={detail.sections}
                layoutConfig={detail.venueDetails?.layoutConfig}
                selectedSeatIds={selectedSeatIds}
                onToggleSeat={handleToggleSeat}
                disabled={Boolean(activeHold) || holdSubmitting}
              />
            ) : (
              <AssignedSeatMap
                seats={seats}
                selectedSeatIds={selectedSeatIds}
                onToggleSeat={handleToggleSeat}
                disabled={Boolean(activeHold) || holdSubmitting}
              />
            )}
          </div>

          {/* Right Sidebar: Hold Review & Server Countdown */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
            {expiredNotice && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-500 text-amber-950 text-sm flex items-start gap-2.5"
              >
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Hold Expired</div>
                  <p className="text-xs mt-0.5">{expiredNotice}</p>
                </div>
              </div>
            )}

            {holdError && (
              <div
                role="alert"
                className="p-4 rounded-2xl bg-rose-50 border-2 border-rose-700 text-rose-950 text-sm flex items-start gap-2.5"
              >
                <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Seat Reservation Conflict</div>
                  <p className="text-xs mt-0.5">{holdError}</p>
                </div>
              </div>
            )}

            {activeHold ? (
              <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 border border-amber-400 text-amber-950 text-xs font-bold uppercase">
                    <Clock className="w-3.5 h-3.5" />
                    Pending Payment Hold
                  </span>
                  <span
                    data-testid="hold-countdown"
                    className="font-mono-code text-lg font-extrabold text-rose-700 bg-rose-50 px-2.5 py-0.5 rounded-lg border border-rose-300"
                  >
                    {formatRemainingTime(activeHold.expiresAt, nowMs)}
                  </span>
                </div>

                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Hold Reference
                  </div>
                  <div className="font-mono-code text-xs font-bold text-slate-900 break-all">
                    {activeHold.bookingId}
                  </div>
                </div>

                <div className="space-y-1.5 border-y border-slate-200 py-3">
                  {activeHold.seats.map((s) => (
                    <div key={s.eventSeatId} className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-slate-900">
                        {s.sectionName} · {s.seatLabel}
                      </span>
                      <span className="font-mono-code font-bold text-slate-800">
                        {formatCurrency(s.price, s.currency)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-700">Server Total</span>
                  <span className="font-display text-2xl font-extrabold text-slate-950">
                    {formatCurrency(activeHold.totalAmount, activeHold.currency)}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                  <span>
                    Seats are locked in PostgreSQL until{' '}
                    <strong>{formatFullDateTime(activeHold.expiresAt)}</strong>. Confirm payment
                    before the hold expires.
                  </span>
                </div>

                {confirmedHoldBooking && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-xs text-emerald-950 font-semibold space-y-2">
                    <div>
                      Payment verified &amp; booking confirmed! Reference: {confirmedHoldBooking.id}
                    </div>
                    <Link
                      to="/my-tickets"
                      className="inline-block px-3 py-1.5 rounded-lg border border-slate-900 bg-[#FFE600] text-slate-950 font-bold"
                    >
                      View My Tickets &amp; QR Passes
                    </Link>
                  </div>
                )}

                <div className="flex flex-col gap-2">
                  {!confirmedHoldBooking && (
                    <button
                      type="button"
                      disabled={checkoutSubmitting}
                      onClick={() => {
                        if (!token || !activeHold) return;
                        setHoldError(null);
                        setCheckoutSubmitting(true);
                        void startServerBackedCheckout({
                          token,
                          bookingId: activeHold.bookingId,
                          eventName: event.name,
                          customerName: user?.name,
                          customerEmail: user?.email,
                          onConfirmed: (confirmed) => {
                            setConfirmedHoldBooking(confirmed);
                            setCheckoutSubmitting(false);
                            onNotify('success', `Booking confirmed for ${event.name}!`);
                            void refetch();
                          },
                          onError: (msg) => {
                            setHoldError(msg);
                            setCheckoutSubmitting(false);
                          },
                          onDismiss: () => {
                            setCheckoutSubmitting(false);
                          },
                        });
                      }}
                      className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                    >
                      {checkoutSubmitting ? 'Starting Checkout...' : 'Proceed to Payment'}
                    </button>
                  )}
                  <Link
                    to="/my-bookings"
                    className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-900 bg-slate-900 text-white text-sm font-bold text-center hover:bg-slate-800"
                  >
                    Review in My Bookings
                  </Link>
                  <button
                    type="button"
                    disabled={releasingHold}
                    onClick={handleReleaseHold}
                    className="w-full py-2 px-4 rounded-xl border-2 border-rose-700 bg-white text-rose-700 text-sm font-bold hover:bg-rose-50 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                    {releasingHold ? 'Releasing...' : 'Release Hold'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-4">
                <div className="flex items-center gap-2">
                  <Ticket className="w-5 h-5 text-indigo-600" />
                  <h3 className="font-display text-lg font-bold text-slate-950">
                    Booking Summary
                  </h3>
                </div>

                {selectedSeats.length === 0 ? (
                  <p className="text-sm text-slate-600">
                    Select one or more available seats on the map to create a 5-minute reservation
                    hold.
                  </p>
                ) : (
                  <div className="space-y-2 border-y border-slate-200 py-3">
                    {selectedSeats.map((s) => (
                      <div key={s.id} className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-slate-900">
                          {s.sectionName} · {s.seatLabel}
                        </span>
                        <span className="font-mono-code font-bold text-slate-800">
                          {formatCurrency(s.price, s.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-700">Estimated Total</span>
                  <span className="font-display text-2xl font-extrabold text-slate-950">
                    {formatCurrency(selectedTotal, event.currency || 'INR')}
                  </span>
                </div>

                {!token ? (
                  <Link
                    to="/login"
                    state={{ from: `/events/${event.id}` }}
                    className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-sm font-bold text-center inline-flex items-center justify-center gap-2 shadow-[2px_2px_0px_#0f172a] hover:bg-yellow-300"
                  >
                    <Lock className="w-4 h-4" />
                    Sign in to Hold Seats
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={selectedSeatIds.length === 0 || holdSubmitting}
                    onClick={handleCreateHold}
                    className="w-full py-2.5 px-4 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold shadow-[2px_2px_0px_#0f172a] hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {holdSubmitting
                      ? 'Creating 5-Min Hold...'
                      : `Hold ${selectedSeatIds.length || ''} Seat${selectedSeatIds.length === 1 ? '' : 's'} (5 min)`}
                  </button>
                )}

                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Protected by PostgreSQL row-level locking & idempotency keys</span>
                </div>
              </div>
            )}
          </aside>
        </section>
      )}

      {legacyModalOpen && (
        <BookingModal
          event={event}
          submitting={legacySubmitting}
          apiError={legacyError}
          confirmedBooking={legacyConfirmed}
          onConfirm={handleLegacyBook}
          onViewMyBookings={() => navigate('/my-bookings')}
          onClose={() => {
            setLegacyModalOpen(false);
            setLegacyError(null);
            setLegacyConfirmed(null);
          }}
        />
      )}
    </main>
  );
}
