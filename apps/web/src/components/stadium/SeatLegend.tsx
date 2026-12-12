import { Accessibility, Crown, Lock, X } from 'lucide-react';

export function SeatLegend() {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-slate-700"
      aria-label="Seat status legend"
    >
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-emerald-600 bg-emerald-50 inline-block" />
        Available
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-slate-900 bg-indigo-600 inline-flex items-center justify-center text-[9px] text-white font-bold">
          ✓
        </span>
        Selected
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-amber-600 bg-amber-100 inline-flex items-center justify-center">
          <Lock className="w-2.5 h-2.5 text-amber-800" />
        </span>
        Held
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-slate-400 bg-slate-200 inline-flex items-center justify-center">
          <X className="w-2.5 h-2.5 text-slate-500" />
        </span>
        Sold
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-amber-500 bg-amber-50 inline-flex items-center justify-center">
          <Crown className="w-2.5 h-2.5 text-amber-700" />
        </span>
        VIP
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 h-4 rounded-full border-2 border-teal-700 bg-teal-50 inline-flex items-center justify-center">
          <Accessibility className="w-2.5 h-2.5 text-teal-800" />
        </span>
        Accessible
      </span>
    </div>
  );
}
