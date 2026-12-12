import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { AnalyticsStrip } from '../components/AnalyticsStrip';
import { BookingModal } from '../components/BookingModal';
import { EventCard } from '../components/EventCard';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { BookingDto, EventDto, EventSearchParams } from '../types/api';
import { QUICK_CATEGORIES, getCategoryTheme } from '../utils/format';

interface EventsDashboardPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

interface FilterDraft {
  name: string;
  venue: string;
  location: string;
  category: string;
  from: string;
  to: string;
  minPrice: string;
  maxPrice: string;
}

const EMPTY_FILTERS: FilterDraft = {
  name: '',
  venue: '',
  location: '',
  category: '',
  from: '',
  to: '',
  minPrice: '',
  maxPrice: '',
};

function hasActiveFilters(filters: FilterDraft): boolean {
  return Object.values(filters).some((v) => v.trim().length > 0);
}

function toIsoQueryDate(localVal: string): string | undefined {
  const trimmed = localVal.trim();
  if (!trimmed) return undefined;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return parsed.toISOString();
}

export function EventsDashboardPage({ onNotify }: EventsDashboardPageProps) {
  const { token } = useAuth();
  const navigate = useNavigate();

  const [draft, setDraft] = useState<FilterDraft>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<FilterDraft>(EMPTY_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [selectedEvent, setSelectedEvent] = useState<EventDto | null>(null);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<BookingDto | null>(null);
  const [sortBy, setSortBy] = useState<'soonest' | 'price-asc' | 'price-desc' | 'seats-desc'>('soonest');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [includePast, setIncludePast] = useState(false);

  const fetchCatalog = useCallback(async () => {
    const apiSort =
      sortBy === 'price-asc'
        ? 'price_asc'
        : sortBy === 'price-desc'
          ? 'price_desc'
          : sortBy === 'seats-desc'
            ? 'seats_desc'
            : 'soonest';

    if (hasActiveFilters(applied) || onlyAvailable || includePast) {
      const minP = applied.minPrice.trim() !== '' ? Number(applied.minPrice.trim()) : undefined;
      const maxP = applied.maxPrice.trim() !== '' ? Number(applied.maxPrice.trim()) : undefined;
      const params: EventSearchParams = {
        name: applied.name.trim() || undefined,
        venue: applied.venue.trim() || undefined,
        location: applied.location.trim() || undefined,
        category: applied.category.trim() || undefined,
        from: toIsoQueryDate(applied.from),
        to: toIsoQueryDate(applied.to),
        minPrice: minP !== undefined && Number.isFinite(minP) ? minP : undefined,
        maxPrice: maxP !== undefined && Number.isFinite(maxP) ? maxP : undefined,
        onlyAvailable: onlyAvailable || undefined,
        includePast: includePast || undefined,
        sort: apiSort,
        page,
        pageSize: 12,
      };
      return apiClient.searchEvents(token, params);
    }
    return apiClient.listEvents(token, { page, pageSize: 12, sort: apiSort });
  }, [token, applied, page, sortBy, onlyAvailable, includePast]);

  const { data, loading, error, refetch, setData } = useResource(fetchCatalog, [fetchCatalog]);

  // Keep current time fresh for near-start events
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const validateAndApplyFilters = (nextDraft: FilterDraft): boolean => {
    setFilterError(null);
    if (nextDraft.minPrice.trim() !== '' && nextDraft.maxPrice.trim() !== '') {
      const minP = Number(nextDraft.minPrice);
      const maxP = Number(nextDraft.maxPrice);
      if (Number.isFinite(minP) && Number.isFinite(maxP) && minP > maxP) {
        setFilterError('Minimum price cannot exceed maximum price.');
        return false;
      }
    }
    if (nextDraft.from.trim() !== '' && nextDraft.to.trim() !== '') {
      const fromTime = Date.parse(nextDraft.from);
      const toTime = Date.parse(nextDraft.to);
      if (!Number.isNaN(fromTime) && !Number.isNaN(toTime) && fromTime > toTime) {
        setFilterError('"From" date must be earlier than or equal to "To" date.');
        return false;
      }
    }
    setPage(1);
    setApplied(nextDraft);
    return true;
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    validateAndApplyFilters(draft);
  };

  const handleClear = () => {
    setFilterError(null);
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  const handleCategoryPillClick = (category: string) => {
    const nextCategory = draft.category.toLowerCase() === category.toLowerCase() ? '' : category;
    const nextDraft = { ...draft, category: nextCategory };
    setDraft(nextDraft);
    validateAndApplyFilters(nextDraft);
  };

  const handleConfirmBooking = async (eventId: string, tickets: number) => {
    if (!token) return;
    setBookingSubmitting(true);
    setBookingError(null);
    try {
      const res = await apiClient.bookTickets(token, eventId, tickets);
      const bookedName = selectedEvent?.name ?? 'Event';
      setData((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.map((ev) =>
                ev.id === eventId
                  ? { ...ev, seatsAvailable: Math.max(0, ev.seatsAvailable - tickets) }
                  : ev,
              ),
            }
          : prev,
      );
      setSelectedEvent((prev) =>
        prev && prev.id === eventId
          ? { ...prev, seatsAvailable: Math.max(0, prev.seatsAvailable - tickets) }
          : prev,
      );
      setConfirmedBooking(res.booking);
      onNotify(
        'success',
        `Booked ${res.booking.tickets} ticket(s) for ${bookedName}. Total: $${res.booking.totalPrice.toFixed(2)}`,
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setBookingError(err.message);
      } else {
        setBookingError('Failed to complete booking. Please try again.');
      }
    } finally {
      setBookingSubmitting(false);
    }
  };

  const events = data?.events ?? [];
  const pagination = data?.pagination ?? { page: 1, pageSize: 12, total: 0, totalPages: 0 };

  // Server-authoritative results & pagination (no client-side filtering/sorting divergence)
  const visibleEvents = events;

  const activeChips: Array<{ key: keyof FilterDraft; label: string; value: string }> = [
    ...(applied.name ? [{ key: 'name' as const, label: 'Search', value: 'active' }] : []),
    ...(applied.venue ? [{ key: 'venue' as const, label: 'Venue', value: applied.venue }] : []),
    ...(applied.location ? [{ key: 'location' as const, label: 'Location', value: applied.location }] : []),
    ...(applied.category ? [{ key: 'category' as const, label: 'Category', value: applied.category }] : []),
    ...(applied.from ? [{ key: 'from' as const, label: 'From', value: applied.from }] : []),
    ...(applied.to ? [{ key: 'to' as const, label: 'To', value: applied.to }] : []),
    ...(applied.minPrice ? [{ key: 'minPrice' as const, label: 'Min Price', value: applied.minPrice }] : []),
    ...(applied.maxPrice ? [{ key: 'maxPrice' as const, label: 'Max Price', value: applied.maxPrice }] : []),
  ];

  const removeSingleFilter = (key: keyof FilterDraft) => {
    const nextDraft = { ...applied, [key]: '' };
    setDraft(nextDraft);
    validateAndApplyFilters(nextDraft);
  };

  return (
    <div className="min-h-screen bg-[#F4F3EF] bg-paper-grain pb-16">
      {/* Bold Editorial Hero Banner */}
      <section className="bg-[#FFE600] bg-halftone border-b-2 border-slate-900 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -top-20 -right-16 w-64 h-64 rounded-full bg-orange-500 border-4 border-slate-900"
        />
        <div
          aria-hidden="true"
          className="hidden md:block absolute -bottom-16 right-40 w-36 h-36 rounded-full bg-emerald-700 border-4 border-slate-900"
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 relative z-10 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-950 text-[#FFE600] text-[11px] font-bold uppercase tracking-wider mb-2">
                <Sparkles className="w-3 h-3" />
                Live Box Office
              </span>
              <h1 className="font-display text-4xl sm:text-5xl font-bold text-slate-950 leading-none">
                What&apos;s on
              </h1>
            </div>
            <p className="text-sm sm:text-base font-medium text-slate-900 max-w-md">
              Discover upcoming concerts, conferences, theatre &amp; sports. Filter by venue,
              dates, or budget and lock your seats instantly.
            </p>
          </div>

          {/* Search & Multi-Filter Studio Card */}
          <form
            onSubmit={handleSearchSubmit}
            className="bg-white border-2 border-slate-900 rounded-2xl p-4 sm:p-5 shadow-[6px_6px_0px_#0f172a] space-y-4"
          >
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search event name"
                  placeholder="Search by event name..."
                  value={draft.name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border-2 border-slate-900 bg-white text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-sm font-bold shadow-[2px_2px_0px_#0f172a] hover:bg-blue-700 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Search className="w-4 h-4" />
                  <span>Search</span>
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="px-4 py-2.5 rounded-xl border-2 border-slate-900 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-100 cursor-pointer inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {/* Category Quick Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => handleCategoryPillClick('')}
                className={`px-3 py-1 rounded-full border-2 text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                  draft.category.trim() === ''
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-white text-slate-800 border-slate-300 hover:border-slate-900'
                }`}
              >
                Everything
              </button>
              {QUICK_CATEGORIES.map((cat) => {
                const theme = getCategoryTheme(cat);
                const active = draft.category.trim().toLowerCase() === cat.toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleCategoryPillClick(cat)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                      active
                        ? 'bg-slate-950 text-white border-slate-950'
                        : 'bg-white text-slate-800 border-slate-300 hover:border-slate-900'
                    }`}
                  >
                    <span className="inline-flex items-center" aria-hidden="true">
                      <span className={`w-2 h-2 rounded-full ${theme.dotPrimary}`} />
                      <span className={`w-2 h-2 rounded-full -ml-1 ${theme.dotSecondary}`} />
                    </span>
                    <span>{cat}</span>
                  </button>
                );
              })}
            </div>

            {/* Structured Multi-Filter Row */}
            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label
                  htmlFor="filter-venue"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                >
                  Venue
                </label>
                <input
                  id="filter-venue"
                  type="text"
                  placeholder="Any venue"
                  value={draft.venue}
                  onChange={(e) => setDraft((prev) => ({ ...prev, venue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="filter-location"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                >
                  City / Location
                </label>
                <input
                  id="filter-location"
                  type="text"
                  placeholder="Any city"
                  value={draft.location}
                  onChange={(e) => setDraft((prev) => ({ ...prev, location: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="filter-category"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                >
                  Category
                </label>
                <input
                  id="filter-category"
                  type="text"
                  list="filter-category-list"
                  placeholder="All categories"
                  value={draft.category}
                  onChange={(e) => setDraft((prev) => ({ ...prev, category: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
                <datalist id="filter-category-list">
                  {QUICK_CATEGORIES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>

              <div>
                <label
                  htmlFor="filter-from"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                >
                  From Date
                </label>
                <input
                  id="filter-from"
                  type="datetime-local"
                  value={draft.from}
                  onChange={(e) => setDraft((prev) => ({ ...prev, from: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label
                  htmlFor="filter-to"
                  className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                >
                  To Date
                </label>
                <input
                  id="filter-to"
                  type="datetime-local"
                  value={draft.to}
                  onChange={(e) => setDraft((prev) => ({ ...prev, to: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor="filter-min-price"
                    className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Min Price
                  </label>
                  <input
                    id="filter-min-price"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="$0"
                    value={draft.minPrice}
                    onChange={(e) => setDraft((prev) => ({ ...prev, minPrice: e.target.value }))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label
                    htmlFor="filter-max-price"
                    className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                  >
                    Max Price
                  </label>
                  <input
                    id="filter-max-price"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="$500"
                    value={draft.maxPrice}
                    onChange={(e) => setDraft((prev) => ({ ...prev, maxPrice: e.target.value }))}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            </div>

            {filterError && (
              <div
                role="alert"
                className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-300 text-sm font-semibold text-rose-800 flex items-center gap-2"
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span>{filterError}</span>
              </div>
            )}

            {activeChips.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap pt-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Active Filters:
                </span>
                {activeChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    aria-label={`Remove ${chip.key} filter`}
                    onClick={() => removeSingleFilter(chip.key)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFE600] border border-slate-900 text-xs font-bold text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    <span>
                      {chip.label}: {chip.value}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            )}
          </form>
        </div>
      </section>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8">
        <AnalyticsStrip
          events={events}
          totalCount={pagination.total}
          activeCategory={applied.category}
          onSelectCategory={handleCategoryPillClick}
        />

        {error && (
          <div
            role="alert"
            className="mb-6 p-5 rounded-2xl bg-rose-50 border-2 border-rose-400 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div>
              <h2 className="font-display font-bold text-rose-950">Unable to load events</h2>
              <p className="text-sm text-rose-800">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void refetch()}
              className="px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-slate-950 text-sm font-bold hover:bg-slate-100 cursor-pointer shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-80 rounded-2xl border-2 border-slate-300 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : visibleEvents.length === 0 ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center shadow-[4px_4px_0px_#0f172a]">
            <h2 className="font-display text-2xl font-bold text-slate-950">
              No events found
            </h2>
            <p className="text-sm text-slate-600 mt-1.5">
              Try clearing your filters or adjusting your date and price range.
            </p>
            {(hasActiveFilters(applied) || onlyAvailable) && (
              <button
                type="button"
                onClick={() => {
                  setOnlyAvailable(false);
                  handleClear();
                }}
                className="mt-4 px-4 py-2 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-sm font-bold cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b-2 border-slate-900 pb-3 mb-6">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-950">
                  {hasActiveFilters(applied) ? 'Matching Events' : 'Upcoming Lineup'}
                </h2>
                <span className="font-mono-code text-xs font-bold text-slate-600">
                  Showing {visibleEvents.length} of {pagination.total} event(s)
                </span>
              </div>

              <div className="flex items-center gap-3 flex-wrap">
                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 border-slate-900 bg-white text-xs font-bold text-slate-900 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyAvailable}
                    onChange={(e) => {
                      setPage(1);
                      setOnlyAvailable(e.target.checked);
                    }}
                    className="accent-blue-600 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Only available</span>
                </label>

                <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border-2 border-slate-900 bg-white text-xs font-bold text-slate-900 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includePast}
                    onChange={(e) => {
                      setPage(1);
                      setIncludePast(e.target.checked);
                    }}
                    className="accent-blue-600 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Include past</span>
                </label>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border-2 border-slate-900 bg-white text-xs font-bold text-slate-900">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
                  <select
                    aria-label="Sort events"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="bg-transparent focus:outline-none cursor-pointer"
                  >
                    <option value="soonest">Sort: Soonest</option>
                    <option value="price-asc">Price: Low to High</option>
                    <option value="price-desc">Price: High to Low</option>
                    <option value="seats-desc">Most Seats</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {visibleEvents.map((ev, index) => (
                <EventCard
                  key={ev.id}
                  event={ev}
                  nowMs={nowMs}
                  index={index}
                  onBookClick={(target) => {
                    if (!token) {
                      navigate('/login', { state: { from: `/events/${target.id}` } });
                      return;
                    }
                    setBookingError(null);
                    setConfirmedBooking(null);
                    setSelectedEvent(target);
                  }}
                />
              ))}
            </div>

            {pagination.totalPages > 1 && (
              <div className="mt-10 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-sm font-bold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-100"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Prev</span>
                </button>
                <span className="font-mono-code text-sm font-bold text-slate-800 px-3">
                  Page {pagination.page} / {pagination.totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="inline-flex items-center gap-1 px-4 py-2 rounded-xl border-2 border-slate-900 bg-white text-sm font-bold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed hover:bg-slate-100"
                >
                  <span>Next</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <BookingModal
        event={selectedEvent}
        submitting={bookingSubmitting}
        apiError={bookingError}
        confirmedBooking={confirmedBooking}
        onConfirm={handleConfirmBooking}
        onViewMyBookings={() => navigate('/my-bookings')}
        onClose={() => {
          setBookingError(null);
          setConfirmedBooking(null);
          setSelectedEvent(null);
        }}
      />
    </div>
  );
}
