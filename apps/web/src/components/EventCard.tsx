import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, ChevronDown, ChevronUp, Clock, MapPin, ShieldCheck, Ticket } from 'lucide-react';
import type { EventDto } from '../types/api';
import {
  formatCurrency,
  formatFullDateTime,
  formatMoney,
  getCalendarParts,
  getCategoryTheme,
} from '../utils/format';
import { EventArtwork } from './EventArtwork';

interface EventCardProps {
  event: EventDto;
  nowMs: number;
  index?: number;
  onBookClick: (event: EventDto) => void;
}

function formatStartsIn(startsAtIso: string, nowMs: number): string {
  const diffMs = Date.parse(startsAtIso) - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'Live / Started';
  const totalMins = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  if (days > 0) return `Starts in ${days}d ${hours}h`;
  const mins = totalMins % 60;
  return hours > 0 ? `Starts in ${hours}h ${mins}m` : `Starts in ${mins}m`;
}

export function EventCard({ event, nowMs, index = 0, onBookClick }: EventCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const theme = getCategoryTheme(event.category);
  const cal = getCalendarParts(event.startsAt);
  const isStarted = Date.parse(event.startsAt) <= nowMs;
  const isSoldOut = event.seatsAvailable <= 0;
  const isUnavailable = isSoldOut || isStarted;
  const isLowSeats = !isSoldOut && !isStarted && event.seatsAvailable <= 15;

  const capacityPercent = isSoldOut
    ? 0
    : Math.min(100, Math.max(8, Math.round((event.seatsAvailable / 120) * 100)));

  const statusRibbon = isSoldOut ? 'Sold out' : isStarted ? 'Started' : null;
  const buttonLabel = isSoldOut ? 'Sold Out' : isStarted ? 'Started' : 'Book';

  return (
    <article
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      className="group bg-white border-2 border-slate-900 rounded-2xl overflow-hidden shadow-[4px_4px_0px_#0f172a] hover:-translate-y-1 hover:shadow-[6px_6px_0px_#0f172a] transition-all duration-200 flex flex-col min-w-0 animate-fade-up"
    >
      {/* Geometric Poster Header */}
      <div className="relative h-36 border-b-2 border-slate-900 overflow-hidden bg-slate-900">
        <EventArtwork
          eventCode={event.eventCode}
          category={event.category}
          className="group-hover:scale-105 transition-transform duration-500"
        />

        {/* Tear-off Calendar Date Badge */}
        <div className="absolute top-3 left-3 bg-white border-2 border-slate-900 rounded-xl px-2.5 py-1.5 text-center shadow-[2px_2px_0px_#0f172a] leading-none">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {cal.weekday}{' '}
          </div>
          <div className="font-display text-lg font-bold text-slate-950 my-0.5">{cal.day} </div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
            {cal.month}{' '}
          </div>
        </div>

        {/* Event Code Stamp */}
        <span className="absolute top-3 right-3 px-2 py-0.5 rounded-md bg-slate-950/85 text-white font-mono-code text-[11px] font-bold tracking-wide">
          {event.eventCode}{' '}
        </span>

        {/* Diagonal Unavailable Ribbon */}
        {statusRibbon && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 -rotate-3 bg-slate-950/95 text-[#FFE600] text-center py-1.5 font-display text-sm font-bold uppercase tracking-widest border-y-2 border-[#FFE600] shadow-md"
          >
            {statusRibbon}
          </div>
        )}
      </div>

      {/* Card Content */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4 min-w-0">
        <div className="space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-bold ${theme.pillBg} ${theme.pillText}`}
            >
              <span className="inline-flex items-center" aria-hidden="true">
                <span className={`w-2 h-2 rounded-full ${theme.dotPrimary}`} />
                <span className={`w-2 h-2 rounded-full -ml-1 ${theme.dotSecondary}`} />
              </span>
              {event.category}
            </span>

            {isLowSeats && (
              <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-300 text-amber-900 text-[11px] font-bold">
                Selling fast
              </span>
            )}
          </div>

          <h3 className="font-display text-xl font-bold text-slate-950 leading-snug break-words">
            <Link
              to={`/events/${event.id}`}
              className="hover:text-indigo-700 transition-colors focus:outline-none focus:underline"
            >
              {event.name}
            </Link>
          </h3>

          <div className="space-y-1.5 text-sm text-slate-600 min-w-0">
            <div className="flex items-start gap-2 min-w-0">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span className="break-words min-w-0">{event.venue} </span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
              <span>{formatFullDateTime(event.startsAt)} </span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Doors at {cal.time} </span>
            </div>
          </div>
        </div>

        {/* Capacity Meter + Action Footer */}
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div>
            <div className="flex items-center justify-between text-xs font-semibold mb-1">
              <span className="inline-flex items-center gap-1 text-slate-700">
                <Ticket className="w-3.5 h-3.5 text-slate-500" />
                <span>Seats: {event.seatsAvailable} left</span>
              </span>
              <span className="text-slate-400">
                {' '}{isSoldOut ? 'Full' : isLowSeats ? 'Low' : 'Available'}{' '}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isSoldOut ? 'bg-rose-500' : isLowSeats ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                style={{ width: `${capacityPercent}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Ticket Price
              </div>
              <div className="font-display text-xl font-bold text-slate-950">
                {event.ticketPrice === 0
                  ? 'Free ($0.00)'
                  : event.venueId
                    ? formatCurrency(event.ticketPrice, event.currency || 'INR')
                    : formatMoney(event.ticketPrice)}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border-2 border-slate-300 bg-white text-slate-700 text-xs font-bold hover:border-slate-900 hover:text-slate-950 transition-colors cursor-pointer"
              >
                <span>{detailsOpen ? 'Hide' : 'Details'}</span>
                {detailsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {event.venueId ? (
                <Link
                  to={`/events/${event.id}`}
                  className={`px-4 py-2 rounded-xl border-2 border-slate-900 font-bold text-sm transition-all ${
                    isUnavailable
                      ? 'bg-slate-200 text-slate-500 border-slate-300'
                      : 'bg-indigo-600 text-white shadow-[2px_2px_0px_#0f172a] hover:bg-indigo-700 active:translate-y-0.5'
                  }`}
                >
                  {isSoldOut ? 'View Seats' : isStarted ? 'Started' : 'Select Seats'}
                </Link>
              ) : (
                <>
                  <Link
                    to={`/events/${event.id}`}
                    className="px-2.5 py-2 rounded-xl border-2 border-slate-900 bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 transition-colors"
                  >
                    View
                  </Link>
                  <button
                    type="button"
                    disabled={isUnavailable}
                    onClick={() => onBookClick(event)}
                    className={`px-4 py-2 rounded-xl border-2 border-slate-900 font-bold text-sm transition-all ${
                      isUnavailable
                        ? 'bg-slate-200 text-slate-500 border-slate-300 cursor-not-allowed'
                        : 'bg-blue-600 text-white shadow-[2px_2px_0px_#0f172a] hover:bg-blue-700 active:translate-y-0.5 cursor-pointer'
                    }`}
                  >
                    {buttonLabel}
                  </button>
                </>
              )}
            </div>
          </div>

          {detailsOpen && (
            <div className="p-3 rounded-xl bg-[#F4F3EF] border border-slate-300 text-xs space-y-1.5 animate-fade-up">
              <div className="flex items-center justify-between text-slate-700">
                <span className="font-semibold">Schedule</span>
                <span className="font-mono-code font-bold text-slate-950">
                  {formatStartsIn(event.startsAt, nowMs)}
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-700">
                <span className="font-semibold">Booking Flow</span>
                <span>3-Step Interactive Seat Hold</span>
              </div>
              <div className="flex items-center gap-1.5 pt-1 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Atomic DB Lock prevents overselling under traffic</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
