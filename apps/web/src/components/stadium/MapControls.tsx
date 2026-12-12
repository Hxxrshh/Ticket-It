import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

interface MapControlsProps {
  zoom: number;
  focusedSection: string | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onReset: () => void;
  onFitStadium: () => void;
  onClearSection: () => void;
}

export function MapControls({
  zoom,
  focusedSection,
  onZoomIn,
  onZoomOut,
  onReset,
  onFitStadium,
  onClearSection,
}: MapControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {focusedSection && (
        <button
          type="button"
          onClick={onClearSection}
          className="px-2.5 py-1.5 rounded-lg border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-xs font-bold hover:brightness-95 cursor-pointer mr-1"
        >
          All Sections
        </button>
      )}
      <button
        type="button"
        aria-label="Zoom out stadium map"
        onClick={onZoomOut}
        className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
        title="Zoom out"
      >
        <ZoomOut className="w-4 h-4" />
      </button>
      <span className="font-mono-code text-xs font-bold px-2 min-w-[46px] text-center">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        aria-label="Zoom in stadium map"
        onClick={onZoomIn}
        className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
        title="Zoom in"
      >
        <ZoomIn className="w-4 h-4" />
      </button>
      <button
        type="button"
        aria-label="Fit stadium to viewport"
        onClick={onFitStadium}
        className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
        title="Fit entire stadium"
      >
        <Maximize2 className="w-4 h-4" />
      </button>
      <button
        type="button"
        aria-label="Reset stadium map view"
        onClick={onReset}
        className="p-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 cursor-pointer"
        title="Reset view"
      >
        <RotateCcw className="w-4 h-4" />
      </button>
    </div>
  );
}
