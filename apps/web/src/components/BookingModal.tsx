import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Ticket,
  X,
} from 'lucide-react';
import type { BookingDto, EventDto } from '../types/api';
import { formatCurrency, formatFullDateTime } from '../utils/format';
import { EventArtwork } from './EventArtwork';

interface BookingModalProps {
  event: EventDto | null;
  submitting: boolean;
  apiError: string | null;
  confirmedBooking?: BookingDto | null;
  onConfirm: (eventId: string, tickets: number) => void;
  onViewMyBookings?: () => void;
  onClose: () => void;
}

const SEAT_ROWS = ['A', 'B'] as const;
const SEATS_PER_ROW = 6;
const ALL_PREVIEW_SEATS = SEAT_ROWS.flatMap((row) =>
  Array.from({ length: SEATS_PER_ROW }, (_, i) => `${row}${i + 1}`),
);

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function ModalBarcode({ seed }: { seed: string }) {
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

export function BookingModal({
  event,
  submitting,
  apiError,
  confirmedBooking = null,
  onConfirm,
  onViewMyBookings,
  onClose,
}: BookingModalProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [rawTickets, setRawTickets] = useState<string>('1');
  const [selectedSeats, setSelectedSeats] = useState<string[]>(['A1']);
  const [passMode, setPassMode] = useState<'mobile' | 'printable'>('mobile');
  const [holdSeconds, setHoldSeconds] = useState<number>(300);
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    setStep(1);
    setRawTickets('1');
    setSelectedSeats(event && event.seatsAvailable > 0 ? ['A1'] : []);
    setHoldSeconds(300);
    setCopiedRef(false);
  }, [event?.id]);

  // Live reservation hold countdown while on Step 2
  useEffect(() => {
    if (!event || confirmedBooking || step !== 2) return;
    const id = window.setInterval(() => {
      setHoldSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [event, confirmedBooking, step]);

  const parsed = Number(rawTickets);
  const isWholePositive = Number.isInteger(parsed) && parsed >= 1;
  const exceedsSeats = isWholePositive && Boolean(event) && parsed > (event?.seatsAvailable ?? 0);
  const validationError = !event
    ? null
    : !rawTickets.trim()
      ? 'Enter the number of tickets to book.'
      : !isWholePositive
        ? 'Ticket count must be a whole number of at least 1.'
        : exceedsSeats
          ? `Only ${event.seatsAvailable} seat(s) available.`
          : null;

  const visibleSeats = useMemo(() => {
    if (!event) return [];
    return ALL_PREVIEW_SEATS.slice(0, Math.min(ALL_PREVIEW_SEATS.length, event.seatsAvailable));
  }, [event]);

  if (!event) return null;

  const activeStep: 1 | 2 | 3 = confirmedBooking ? 3 : step;
  const safeCount = isWholePositive ? parsed : 0;
  const totalPrice = safeCount * event.ticketPrice;
  const remainingAfter = Math.max(0, event.seatsAvailable - safeCount);

  const syncCountAndSeats = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(event.seatsAvailable, nextCount));
    setRawTickets(String(clamped));
    setSelectedSeats(visibleSeats.slice(0, Math.min(clamped, visibleSeats.length)));
  };

  const handleNumericChange = (value: string) => {
    setRawTickets(value);
    const num = Number(value);
    if (Number.isInteger(num) && num >= 1) {
      setSelectedSeats(visibleSeats.slice(0, Math.min(num, visibleSeats.length)));
    } else if (value.trim() === '' || num <= 0) {
      setSelectedSeats([]);
    }
  };

  const toggleSeatChip = (seatLabel: string) => {
    const isSelected = selectedSeats.includes(seatLabel);
    let nextSeats: string[];
    if (isSelected) {
      nextSeats = selectedSeats.filter((s) => s !== seatLabel);
    } else {
      nextSeats = [...selectedSeats, seatLabel];
    }

    if (nextSeats.length === 0) {
      setSelectedSeats([]);
      setRawTickets('0');
      return;
    }

    // Preserve extra count beyond visible preview seats if count > preview map
    const extraGeneral = Math.max(0, safeCount - selectedSeats.length);
    const nextTotal = Math.min(event.seatsAvailable, nextSeats.length + extraGeneral);
    setSelectedSeats(nextSeats);
    setRawTickets(String(nextTotal));
  };

  const stepBy = (delta: number) => {
    const base = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
    syncCountAndSeats(base + delta);
  };

  const bookingRef = confirmedBooking ? confirmedBooking.id.slice(0, 8).toUpperCase() : '';

  const handleCopyRef = () => {
    if (!bookingRef) return;
    navigator.clipboard?.writeText(bookingRef).catch(() => undefined);
    setCopiedRef(true);
    window.setTimeout(() => setCopiedRef(false), 1800);
  };

  const seatSummary =
    selectedSeats.length > 0
      ? selectedSeats.length < safeCount
        ? `${selectedSeats.join(', ')} + ${safeCount - selectedSeats.length} general`
        : selectedSeats.join(', ')
      : `${safeCount} Best Available`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        className="w-full max-w-lg bg-white border-2 border-slate-900 rounded-2xl overflow-hidden shadow-[8px_8px_0px_#0f172a] animate-modal-pop max-h-[92vh] overflow-y-auto"
      >
        {/* Poster Header */}
        <div className="relative h-24 border-b-2 border-slate-900">
          <EventArtwork eventCode={event.eventCode} category={event.category} />
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/90 text-[#FFE600] font-mono-code text-[11px] font-bold">
            Step {activeStep} of 3
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="absolute top-3 right-3 p-1.5 rounded-lg bg-white border-2 border-slate-900 text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Interactive Progress Stepper */}
        <div className="px-6 pt-4 pb-3 border-b border-slate-200 bg-[#FAF9F6]">
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 1 as const, label: '1. Select Seats' },
              { id: 2 as const, label: '2. Hold & Review' },
              { id: 3 as const, label: '3. E-Ticket' },
            ].map((item) => {
              const isCurrent = activeStep === item.id;
              const isDone = activeStep > item.id;
              return (
                <div
                  key={item.id}
                  className={`px-2.5 py-1.5 rounded-lg border text-center text-xs font-bold transition-colors ${
                    isCurrent
                      ? 'bg-[#FFE600] border-slate-900 text-slate-950 shadow-[2px_2px_0px_#0f172a]'
                      : isDone
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-400'
                  }`}
                >
                  {item.label}
                </div>
              );
            })}
          </div>
        </div>

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (activeStep === 1) {
              if (!validationError && !submitting) {
                setHoldSeconds(300);
                setStep(2);
              }
              return;
            }
            if (activeStep === 2 && !validationError && !submitting) {
              onConfirm(event.id, parsed);
            }
          }}
          className="p-6 space-y-5"
        >
          {/* Event Header */}
          <div>
            <span className="font-mono-code text-xs font-bold uppercase text-blue-700">
              {event.eventCode} • {event.category}
            </span>
            <h2
              id="booking-modal-title"
              className="font-display text-2xl font-bold text-slate-950 mt-0.5 break-words"
            >
              {activeStep === 3 ? 'Booking Confirmed' : `Book ${event.name}`}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {formatFullDateTime(event.startsAt)} • {event.venue}
            </p>
          </div>

          {activeStep === 1 && (
            <>
              {/* Interactive Mini Venue Seat Map */}
              {visibleSeats.length > 0 && (
                <div className="p-3.5 rounded-xl bg-slate-950 text-white border-2 border-slate-900 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-300">
                    <span>Interactive Seat Preview</span>
                    <span className="text-[#FFE600]">{selectedSeats.length} picked</span>
                  </div>
                  <div className="w-full py-1 rounded-md bg-slate-800 border border-slate-700 text-center text-[10px] font-mono-code uppercase tracking-widest text-slate-300">
                    STAGE / MAIN VIEW
                  </div>
                  <div className="grid grid-cols-6 gap-1.5 pt-1">
                    {visibleSeats.map((seatLabel) => {
                      const picked = selectedSeats.includes(seatLabel);
                      return (
                        <button
                          key={seatLabel}
                          type="button"
                          aria-label={`Seat ${seatLabel}`}
                          aria-pressed={picked}
                          onClick={() => toggleSeatChip(seatLabel)}
                          className={`py-1.5 rounded-md font-mono-code text-xs font-bold border transition-all cursor-pointer ${
                            picked
                              ? 'bg-[#FFE600] text-slate-950 border-white scale-105 shadow-xs'
                              : 'bg-slate-800 text-slate-200 border-slate-600 hover:bg-slate-700'
                          }`}
                        >
                          {seatLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity Controls + Live Total */}
              <div className="p-4 rounded-xl bg-[#F4F3EF] border-2 border-slate-900 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="booking-ticket-count"
                      className="block text-sm font-bold text-slate-900"
                    >
                      Tickets
                    </label>
                    <span className="text-xs text-slate-500">
                      {event.seatsAvailable} seats available
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease"
                      onClick={() => stepBy(-1)}
                      disabled={safeCount <= 1}
                      className="w-9 h-9 rounded-lg border-2 border-slate-900 bg-white flex items-center justify-center hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="booking-ticket-count"
                      type="number"
                      min={1}
                      max={event.seatsAvailable}
                      step={1}
                      value={rawTickets}
                      onChange={(e) => handleNumericChange(e.target.value)}
                      className="w-16 h-9 text-center font-display text-lg font-bold bg-white border-2 border-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                    <button
                      type="button"
                      aria-label="Increase"
                      onClick={() => stepBy(1)}
                      disabled={safeCount >= event.seatsAvailable}
                      className="w-9 h-9 rounded-lg border-2 border-slate-900 bg-white flex items-center justify-center hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Quick Presets */}
                <div className="flex items-center gap-2 flex-wrap">
                  {[1, 2, 4].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={event.seatsAvailable < preset}
                      onClick={() => syncCountAndSeats(preset)}
                      className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        safeCount === preset
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-slate-900'
                      }`}
                    >
                      {preset === 1 ? 'Solo (1)' : preset === 2 ? 'Pair (2)' : 'Group (4)'}
                    </button>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-300 flex items-center justify-between text-sm">
                  <span className="text-slate-600">
                    {safeCount} × {formatCurrency(event.ticketPrice, event.currency || 'INR')}
                  </span>
                  <span className="font-display text-2xl font-bold text-slate-950">
                    {formatCurrency(totalPrice, event.currency || 'INR')}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Ticket className="w-3.5 h-3.5" />
                    Remaining after booking
                  </span>
                  <span className="font-mono-code font-bold text-slate-800">
                    {remainingAfter} seats
                  </span>
                </div>
              </div>
            </>
          )}

          {activeStep === 2 && (
            <div className="space-y-4">
              {/* Hold Timer + Atomic Concurrency Protection Pill */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs font-bold text-blue-900">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-blue-600" />
                  Hold expires in <span className="font-mono-code">{formatCountdown(holdSeconds)}</span>
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <Lock className="w-3.5 h-3.5" />
                  Atomic Seat Lock
                </span>
              </div>

              {/* Ticket Delivery Format Toggle */}
              <div className="space-y-1.5">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Pass Delivery Format
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPassMode('mobile')}
                    className={`p-2.5 rounded-xl border-2 text-left text-xs font-bold transition-all cursor-pointer ${
                      passMode === 'mobile'
                        ? 'bg-[#FFE600] border-slate-900 text-slate-950 shadow-[2px_2px_0px_#0f172a]'
                        : 'bg-white border-slate-300 text-slate-700 hover:border-slate-900'
                    }`}
                  >
                    Mobile QR Pass
                    <div className="font-normal text-[11px] text-slate-600 mt-0.5">
                      Instant in-app barcode
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPassMode('printable')}
                    className={`p-2.5 rounded-xl border-2 text-left text-xs font-bold transition-all cursor-pointer ${
                      passMode === 'printable'
                        ? 'bg-[#FFE600] border-slate-900 text-slate-950 shadow-[2px_2px_0px_#0f172a]'
                        : 'bg-white border-slate-300 text-slate-700 hover:border-slate-900'
                    }`}
                  >
                    Print-Ready Stub
                    <div className="font-normal text-[11px] text-slate-600 mt-0.5">
                      PDF / stub layout
                    </div>
                  </button>
                </div>
              </div>

              {/* Order Summary Box */}
              <div className="p-4 rounded-xl bg-[#F4F3EF] border-2 border-slate-900 space-y-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Assigned Preview</span>
                  <span className="font-mono-code font-bold text-slate-900">{seatSummary}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Pass Format</span>
                  <span className="font-semibold text-slate-900">
                    {passMode === 'mobile' ? 'Mobile QR Pass' : 'Print-Ready Stub'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Price Snapshot</span>
                  <span className="font-semibold text-slate-900">
                    {safeCount} × {formatCurrency(event.ticketPrice, event.currency || 'INR')}
                  </span>
                </div>
                <div className="pt-2.5 border-t border-slate-300 flex items-center justify-between">
                  <span className="font-bold text-slate-900">Total Due</span>
                  <span className="font-display text-2xl font-bold text-slate-950">
                    {formatCurrency(totalPrice, event.currency || 'INR')}
                  </span>
                </div>
              </div>

              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                Protected by PostgreSQL transactional seat locking — never oversold.
              </p>
            </div>
          )}

          {activeStep === 3 && confirmedBooking && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border-2 border-emerald-500 flex items-center gap-3">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
                <div>
                  <div className="font-display font-bold text-emerald-950">
                    Your seats are locked in!
                  </div>
                  <p className="text-xs text-emerald-800">
                    {confirmedBooking.tickets} ticket(s) reserved • Total{' '}
                    {formatCurrency(
                      confirmedBooking.totalPrice,
                      confirmedBooking.currency || event.currency || 'INR',
                    )}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF9F6] border-2 border-dashed border-slate-400 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Digital Pass Reference
                    </div>
                    <div className="font-mono-code text-base font-bold text-slate-950">
                      REF {bookingRef}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyRef}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-900 bg-white text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedRef ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedRef ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>
                <ModalBarcode seed={confirmedBooking.id} />
              </div>
            </div>
          )}

          {(validationError || apiError) && activeStep !== 3 && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-300 text-sm font-medium text-rose-800"
            >
              {apiError ?? validationError}
            </div>
          )}

          {/* Footer Action Buttons */}
          {activeStep === 1 && (
            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl border-2 border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(validationError) || submitting}
                className="px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-sm font-bold shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                Continue to Review
              </button>
            </div>
          )}

          {activeStep === 2 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setStep(1)}
                disabled={submitting}
                className="px-4 py-2.5 rounded-xl border-2 border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-100 cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={Boolean(validationError) || submitting}
                className="px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-sm font-bold shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? 'Locking seats...' : 'Confirm Booking'}
              </button>
            </div>
          )}

          {activeStep === 3 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              {onViewMyBookings ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onViewMyBookings();
                  }}
                  className="px-4 py-2.5 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-sm font-bold hover:brightness-95 cursor-pointer"
                >
                  View My Bookings
                </button>
              ) : (
                <span className="text-xs font-semibold text-emerald-700">
                  Saved to your account
                </span>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-slate-900 text-white text-sm font-bold cursor-pointer hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
