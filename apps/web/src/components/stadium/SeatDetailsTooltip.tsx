import type { EventSeatDto } from '../../types/api';
import { formatCurrency } from '../../utils/format';

interface SeatDetailsTooltipProps {
  seat: EventSeatDto | null;
}

export function SeatDetailsTooltip({ seat }: SeatDetailsTooltipProps) {
  if (!seat) {
    return (
      <div className="px-3.5 py-2 rounded-xl border border-slate-200 bg-[#FAF9F6] text-xs text-slate-600 flex items-center justify-between">
        <span>Hover or focus any seat on the stadium map to inspect details &amp; pricing.</span>
        <span className="font-mono-code text-[11px] text-slate-400 hidden sm:inline">
          Drag to pan · Click section to zoom
        </span>
      </div>
    );
  }

  const categoryLabel = seat.isAccessible
    ? 'Accessible Seating'
    : seat.seatType === 'vip' || seat.sectionCategory === 'vip'
      ? 'VIP'
      : seat.sectionCategory === 'premium' || seat.seatType === 'premium'
        ? 'Premium'
        : 'General';

  return (
    <div
      data-testid="seat-details-tooltip"
      className="px-4 py-2.5 rounded-xl border-2 border-slate-900 bg-white shadow-[2px_2px_0px_#0f172a] flex flex-wrap items-center justify-between gap-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="px-2 py-0.5 rounded bg-slate-950 text-[#FFE600] font-mono-code font-bold">
          {seat.seatLabel}
        </span>
        <span className="font-bold text-slate-950">{seat.sectionName}</span>
        {seat.standName && <span className="text-slate-500">({seat.standName})</span>}
        <span className="text-slate-600">
          Row <strong>{seat.rowLabel}</strong> · Seat <strong>{seat.seatNumber}</strong>
        </span>
        <span className="px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-900 font-bold">
          {categoryLabel}
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span
          className={`px-2 py-0.5 rounded-full font-bold uppercase text-[10px] ${
            seat.status === 'available'
              ? 'bg-emerald-100 text-emerald-900'
              : seat.status === 'held'
                ? 'bg-amber-100 text-amber-900'
                : 'bg-slate-200 text-slate-700'
          }`}
        >
          {seat.status}
        </span>
        <span className="font-mono-code text-sm font-extrabold text-slate-950">
          {formatCurrency(seat.price, seat.currency)}
        </span>
      </div>
    </div>
  );
}
