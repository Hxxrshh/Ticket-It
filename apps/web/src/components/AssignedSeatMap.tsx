import { useMemo, useState } from 'react';
import { Accessibility, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { EventSeatDto } from '../types/api';
import { formatCurrency } from '../utils/format';

interface AssignedSeatMapProps {
  seats: EventSeatDto[];
  selectedSeatIds: string[];
  onToggleSeat: (seatId: string) => void;
  disabled?: boolean;
}

interface SectionGroup {
  sectionName: string;
  price: number;
  currency: string;
  availableCount: number;
  rows: Array<{
    rowLabel: string;
    seats: EventSeatDto[];
  }>;
}

export function AssignedSeatMap({
  seats,
  selectedSeatIds,
  onToggleSeat,
  disabled = false,
}: AssignedSeatMapProps) {
  const [zoom, setZoom] = useState(1);

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  const sections = useMemo<SectionGroup[]>(() => {
    const bySection = new Map<string, EventSeatDto[]>();
    for (const seat of seats) {
      const list = bySection.get(seat.sectionName) ?? [];
      list.push(seat);
      bySection.set(seat.sectionName, list);
    }

    const result: SectionGroup[] = [];
    for (const [sectionName, sectionSeats] of bySection.entries()) {
      const byRow = new Map<string, EventSeatDto[]>();
      for (const s of sectionSeats) {
        const rowList = byRow.get(s.rowLabel) ?? [];
        rowList.push(s);
        byRow.set(s.rowLabel, rowList);
      }

      const rows = Array.from(byRow.entries())
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
        .map(([rowLabel, rowSeats]) => ({
          rowLabel,
          seats: [...rowSeats].sort((a, b) => a.seatNumber - b.seatNumber),
        }));

      const minY = Math.min(...sectionSeats.map((s) => s.yPosition));
      const availableCount = sectionSeats.filter((s) => s.status === 'available').length;
      result.push({
        sectionName,
        price: sectionSeats[0]?.price ?? 0,
        currency: sectionSeats[0]?.currency ?? 'INR',
        availableCount,
        rows,
        _minY: minY,
      } as SectionGroup & { _minY: number });
    }

    return result.sort(
      (a, b) =>
        ((a as SectionGroup & { _minY?: number })._minY ?? 0) -
        ((b as SectionGroup & { _minY?: number })._minY ?? 0),
    );
  }, [seats]);

  const selectedSeats = useMemo(
    () => seats.filter((s) => selectedSet.has(s.id)),
    [seats, selectedSet],
  );

  const subtotal = useMemo(
    () => selectedSeats.reduce((sum, seat) => sum + seat.price, 0),
    [selectedSeats],
  );

  const currency = selectedSeats[0]?.currency ?? seats[0]?.currency ?? 'INR';

  return (
    <div className="bg-white border-2 border-slate-900 rounded-2xl shadow-[4px_4px_0px_#0f172a] overflow-hidden">
      {/* Toolbar: Zoom & Legend */}
      <div className="p-4 border-b-2 border-slate-900 bg-[#F4F3EF] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded border-2 border-slate-900 bg-white inline-block" />
            Available
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded border-2 border-slate-900 bg-indigo-600 inline-block" />
            Selected
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded border-2 border-amber-500 bg-amber-100 inline-block" />
            Held
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded border-2 border-slate-300 bg-slate-200 inline-block" />
            Sold
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-4 rounded border-2 border-teal-600 bg-teal-50 inline-flex items-center justify-center">
              <Accessibility className="w-2.5 h-2.5 text-teal-700" />
            </span>
            Accessible
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out seat map"
            onClick={() => setZoom((z) => Math.max(0.75, Math.round((z - 0.15) * 100) / 100))}
            className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono-code text-xs font-bold px-2 min-w-[48px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in seat map"
            onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100))}
            className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label="Reset seat map zoom"
            onClick={() => setZoom(1)}
            className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable & Zoomable Seat Canvas */}
      <div className="p-4 sm:p-6 overflow-auto max-h-[540px] bg-slate-50">
        <div
          style={{
            transform: `scale(${zoom})`,
            transformOrigin: 'top center',
          }}
          className="transition-transform duration-150 space-y-6 min-w-[420px]"
        >
          {/* Stage Banner */}
          <div className="max-w-xl mx-auto">
            <div className="h-9 rounded-b-3xl border-2 border-t-0 border-slate-900 bg-slate-900 text-white flex items-center justify-center text-xs font-bold tracking-[0.22em] uppercase shadow-sm">
              Stage / Performance Area
            </div>
          </div>

          {/* Sections */}
          <div className="space-y-5 max-w-3xl mx-auto">
            {sections.map((section) => (
              <div
                key={section.sectionName}
                className="bg-white border-2 border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                  <div>
                    <h4 className="font-display text-base font-bold text-slate-950">
                      {section.sectionName}
                    </h4>
                    <span className="text-xs text-slate-500">
                      {section.availableCount} available
                    </span>
                  </div>
                  <span className="font-mono-code text-sm font-bold px-2.5 py-1 rounded-lg bg-[#FFE600] border border-slate-900 text-slate-950">
                    {formatCurrency(section.price, section.currency)}
                  </span>
                </div>

                <div className="space-y-2">
                  {section.rows.map((row) => (
                    <div key={row.rowLabel} className="flex items-center gap-2">
                      <span className="w-7 text-xs font-mono-code font-bold text-slate-500 text-right shrink-0">
                        {row.rowLabel}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {row.seats.map((seat) => {
                          const isSelected = selectedSet.has(seat.id);
                          const isHeld = seat.status === 'held';
                          const isSold = seat.status === 'sold';
                          const isUnavailable = isHeld || isSold || disabled;

                          let seatStyle =
                            'bg-white border-slate-900 text-slate-900 hover:bg-indigo-50 cursor-pointer';
                          if (seat.isAccessible && seat.status === 'available' && !isSelected) {
                            seatStyle =
                              'bg-teal-50 border-teal-700 text-teal-900 hover:bg-teal-100 cursor-pointer';
                          }
                          if (isSelected) {
                            seatStyle =
                              'bg-indigo-600 border-slate-900 text-white shadow-[2px_2px_0px_#0f172a] cursor-pointer';
                          } else if (isHeld) {
                            seatStyle =
                              'bg-amber-100 border-amber-400 text-amber-800 cursor-not-allowed opacity-80';
                          } else if (isSold) {
                            seatStyle =
                              'bg-slate-200 border-slate-300 text-slate-400 cursor-not-allowed line-through';
                          }

                          return (
                            <button
                              key={seat.id}
                              type="button"
                              disabled={isUnavailable}
                              aria-pressed={isSelected}
                              aria-label={`${seat.sectionName} Row ${seat.rowLabel} Seat ${seat.seatNumber}, ${formatCurrency(seat.price, seat.currency)}, ${seat.status}${seat.isAccessible ? ', accessible' : ''}`}
                              title={`${seat.seatLabel} · ${formatCurrency(seat.price, seat.currency)} (${seat.status})`}
                              onClick={() => onToggleSeat(seat.id)}
                              className={`min-w-[36px] h-9 px-1.5 rounded-lg border-2 text-xs font-mono-code font-bold transition-all inline-flex items-center justify-center gap-0.5 ${seatStyle}`}
                            >
                              {seat.isAccessible && (
                                <Accessibility className="w-3 h-3 shrink-0" aria-hidden="true" />
                              )}
                              <span>{seat.seatNumber}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Selected Seats Summary Footer */}
      <div className="p-4 border-t-2 border-slate-900 bg-white flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-700">
          {selectedSeats.length === 0 ? (
            <span>Click available seats above to select them.</span>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-slate-950 mr-1">
                {selectedSeats.length} seat(s) selected:
              </span>
              {selectedSeats.map((seat) => (
                <span
                  key={seat.id}
                  className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-mono-code text-xs font-bold"
                >
                  {seat.sectionName} · {seat.seatLabel}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="font-display text-lg font-bold text-slate-950">
          Subtotal: {formatCurrency(subtotal, currency)}
        </div>
      </div>
    </div>
  );
}
