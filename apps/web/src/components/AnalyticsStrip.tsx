import { Activity, Flame, Layers, Ticket } from 'lucide-react';
import type { EventDto } from '../types/api';
import { formatCurrency, getCategoryTheme } from '../utils/format';

interface AnalyticsStripProps {
  events: EventDto[];
  totalCount: number;
  activeCategory?: string;
  onSelectCategory?: (category: string) => void;
}

export function AnalyticsStrip({
  events,
  totalCount,
  activeCategory,
  onSelectCategory,
}: AnalyticsStripProps) {
  const totalSeats = events.reduce((sum, ev) => sum + ev.seatsAvailable, 0);
  const soldOutCount = events.filter((ev) => ev.seatsAvailable === 0).length;
  const lowStockCount = events.filter((ev) => ev.seatsAvailable > 0 && ev.seatsAvailable <= 15).length;
  const availableCount = events.length - soldOutCount;

  const prices = events.map((e) => e.ticketPrice);
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;

  // Group events by category for interactive bar infographic
  const categoryMap = new Map<string, { count: number; seats: number }>();
  for (const ev of events) {
    const key = ev.category.trim() || 'Other';
    const prev = categoryMap.get(key) ?? { count: 0, seats: 0 };
    categoryMap.set(key, { count: prev.count + 1, seats: prev.seats + ev.seatsAvailable });
  }
  const categories = Array.from(categoryMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 5);
  const maxCatCount = Math.max(1, ...categories.map(([, v]) => v.count));

  // SVG Donut ring metrics
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const availableRatio = events.length > 0 ? availableCount / events.length : 1;
  const strokeOffset = circumference * (1 - availableRatio);

  return (
    <section
      aria-label="Live event insights"
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6"
    >
      {/* KPI 1: Upcoming Catalog */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-[3px_3px_0px_#0f172a] transition-transform duration-200 hover:-translate-y-0.5">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
          <span>Catalog Pulse</span>
          <Layers className="w-4 h-4 text-blue-600" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="font-display text-3xl font-bold text-slate-950">{totalCount}</span>
          <span className="text-xs font-semibold text-slate-600">matching events</span>
        </div>
        <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 font-semibold text-slate-800">
            {events.length > 0
              ? `${formatCurrency(minPrice, events[0]?.currency || 'INR')} – ${formatCurrency(maxPrice, events[0]?.currency || 'INR')}`
              : 'No active range'}
          </span>
        </div>
      </div>

      {/* KPI 2: Live Seat Availability + Donut Ring */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-[3px_3px_0px_#0f172a] flex items-center justify-between gap-3 transition-transform duration-200 hover:-translate-y-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
            <Ticket className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Open Seats</span>
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-slate-950">
            {totalSeats.toLocaleString()}
          </div>
          <p className="mt-1 text-xs text-slate-600 font-medium">
            {availableCount}/{events.length || 0} bookable now
          </p>
        </div>

        <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
          <svg viewBox="0 0 64 64" className="w-16 h-16 -rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="7" />
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              stroke="#10B981"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeOffset}
              className="transition-all duration-700 ease-out"
            />
          </svg>
          <span className="absolute font-mono-code text-xs font-bold text-slate-900">
            {Math.round(availableRatio * 100)}%
          </span>
        </div>
      </div>

      {/* KPI 3: Demand & Scarcity Meter */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-[3px_3px_0px_#0f172a] transition-transform duration-200 hover:-translate-y-0.5">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500">
          <span>Demand Signals</span>
          <Flame className="w-4 h-4 text-orange-500" />
        </div>
        <div className="mt-2 flex items-baseline gap-3">
          <div>
            <span className="font-display text-2xl font-bold text-amber-600">{lowStockCount}</span>
            <span className="ml-1 text-xs font-semibold text-slate-600">low seats</span>
          </div>
          <span className="text-slate-300">|</span>
          <div>
            <span className="font-display text-2xl font-bold text-rose-600">{soldOutCount}</span>
            <span className="ml-1 text-xs font-semibold text-slate-600">sold out</span>
          </div>
        </div>
        <div className="mt-3 h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 transition-all duration-500"
            style={{
              width: `${events.length ? ((availableCount - lowStockCount) / events.length) * 100 : 100}%`,
            }}
          />
          <div
            className="h-full bg-amber-400 transition-all duration-500"
            style={{
              width: `${events.length ? (lowStockCount / events.length) * 100 : 0}%`,
            }}
          />
          <div
            className="h-full bg-rose-500 transition-all duration-500"
            style={{
              width: `${events.length ? (soldOutCount / events.length) * 100 : 0}%`,
            }}
          />
        </div>
      </div>

      {/* KPI 4: Interactive Category Mix Bar Infographic */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-4 shadow-[3px_3px_0px_#0f172a] transition-transform duration-200 hover:-translate-y-0.5">
        <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
          <span>Category Mix</span>
          <Activity className="w-4 h-4 text-indigo-600" />
        </div>
        {categories.length === 0 ? (
          <p className="text-xs text-slate-400 mt-4">No category data for current view.</p>
        ) : (
          <div className="space-y-1.5">
            {categories.map(([cat, info]) => {
              const theme = getCategoryTheme(cat);
              const isSelected = activeCategory?.toLowerCase() === cat.toLowerCase();
              const pct = Math.max(12, Math.round((info.count / maxCatCount) * 100));
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelectCategory?.(isSelected ? '' : cat)}
                  className={`w-full text-left group rounded-md px-1 py-0.5 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#FFE600]/60' : 'hover:bg-slate-100'
                  }`}
                  title={onSelectCategory ? `Filter by ${cat} (${info.seats} open seats)` : cat}
                >
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-800 mb-0.5">
                    <span className="truncate">{cat}</span>
                    <span className="font-mono-code text-slate-500">
                      {info.count} • {info.seats} seats
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full animate-bar-grow"
                      style={{ width: `${pct}%`, backgroundColor: theme.bannerBg }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
