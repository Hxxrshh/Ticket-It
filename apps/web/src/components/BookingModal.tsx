import { useEffect, useState } from 'react';
import { Minus, Plus, Ticket, X } from 'lucide-react';
import type { EventDto } from '../types/api';
import { formatFullDateTime, formatMoney } from '../utils/format';
import { EventArtwork } from './EventArtwork';

interface BookingModalProps {
  event: EventDto | null;
  submitting: boolean;
  apiError: string | null;
  onConfirm: (eventId: string, tickets: number) => void;
  onClose: () => void;
}

export function BookingModal({
  event,
  submitting,
  apiError,
  onConfirm,
  onClose,
}: BookingModalProps) {
  const [rawTickets, setRawTickets] = useState<string>('1');

  useEffect(() => {
    setRawTickets('1');
  }, [event?.id]);

  if (!event) return null;

  const parsed = Number(rawTickets);
  const isWholePositive = Number.isInteger(parsed) && parsed >= 1;
  const exceedsSeats = isWholePositive && parsed > event.seatsAvailable;
  const validationError = !rawTickets.trim()
    ? 'Enter the number of tickets to book.'
    : !isWholePositive
      ? 'Ticket count must be a whole number of at least 1.'
      : exceedsSeats
        ? `Only ${event.seatsAvailable} seat(s) available.`
        : null;

  const safeCount = isWholePositive ? parsed : 0;
  const totalPrice = safeCount * event.ticketPrice;
  const remainingAfter = Math.max(0, event.seatsAvailable - safeCount);

  const stepBy = (delta: number) => {
    const base = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
    const next = Math.max(1, Math.min(event.seatsAvailable, base + delta));
    setRawTickets(String(next));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        className="w-full max-w-md bg-white border-2 border-slate-900 rounded-2xl overflow-hidden shadow-[8px_8px_0px_#0f172a] animate-modal-pop"
      >
        <div className="relative h-24 border-b-2 border-slate-900">
          <EventArtwork eventCode={event.eventCode} category={event.category} />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close booking dialog"
            className="absolute top-3 right-3 p-1.5 rounded-lg bg-white border-2 border-slate-900 text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!validationError && !submitting) {
              onConfirm(event.id, parsed);
            }
          }}
          className="p-6 space-y-5"
        >
          <div>
            <span className="font-mono-code text-xs font-bold uppercase text-blue-700">
              {event.eventCode} • {event.category}
            </span>
            <h2
              id="booking-modal-title"
              className="font-display text-2xl font-bold text-slate-950 mt-0.5 break-words"
            >
              Book {event.name}
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              {formatFullDateTime(event.startsAt)} • {event.venue}
            </p>
          </div>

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
                  aria-label="Decrease tickets"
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
                  onChange={(e) => setRawTickets(e.target.value)}
                  className="w-16 h-9 text-center font-display text-lg font-bold bg-white border-2 border-slate-900 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  aria-label="Increase tickets"
                  onClick={() => stepBy(1)}
                  disabled={safeCount >= event.seatsAvailable}
                  className="w-9 h-9 rounded-lg border-2 border-slate-900 bg-white flex items-center justify-center hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-300 flex items-center justify-between text-sm">
              <span className="text-slate-600">
                {safeCount} × {formatMoney(event.ticketPrice)}
              </span>
              <span className="font-display text-2xl font-bold text-slate-950">
                {formatMoney(totalPrice)}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Ticket className="w-3.5 h-3.5" />
                Remaining after booking
              </span>
              <span className="font-mono-code font-bold text-slate-800">{remainingAfter} seats</span>
            </div>
          </div>

          {(validationError || apiError) && (
            <div
              role="alert"
              className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-300 text-sm font-medium text-rose-800"
            >
              {apiError ?? validationError}
            </div>
          )}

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
              {submitting ? 'Booking...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
