import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react';
import type {
  EventSeatDto,
  EventSectionSummaryDto,
  SectionGeometryConfig,
  VenueLayoutConfig,
} from '../../types/api';
import { formatCurrency } from '../../utils/format';
import { MapControls } from './MapControls';
import { SeatDetailsTooltip } from './SeatDetailsTooltip';
import { SeatLegend } from './SeatLegend';
import { StadiumField } from './StadiumField';
import { StadiumSection } from './StadiumSection';

interface StadiumMapProps {
  seats: EventSeatDto[];
  sectionsMeta?: EventSectionSummaryDto[];
  layoutConfig?: VenueLayoutConfig;
  selectedSeatIds: string[];
  onToggleSeat: (seatId: string) => void;
  disabled?: boolean;
}

const DEFAULT_FALLBACK_BOXES: SectionGeometryConfig[] = [
  { x: 260, y: 20, width: 680, height: 100, standPosition: 'north' },
  { x: 260, y: 720, width: 680, height: 100, standPosition: 'south' },
  { x: 970, y: 240, width: 200, height: 360, standPosition: 'east' },
  { x: 30, y: 240, width: 200, height: 360, standPosition: 'west' },
];

export function StadiumMap({
  seats,
  sectionsMeta = [],
  layoutConfig,
  selectedSeatIds,
  onToggleSeat,
  disabled = false,
}: StadiumMapProps) {
  const viewBoxW = layoutConfig?.viewBoxWidth ?? 1200;
  const viewBoxH = layoutConfig?.viewBoxHeight ?? 840;

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [focusedSection, setFocusedSection] = useState<string | null>(null);
  const [inspectedSeat, setInspectedSeat] = useState<EventSeatDto | null>(null);

  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  const sectionGroups = useMemo(() => {
    const metaByName = new Map(sectionsMeta.map((m) => [m.sectionName, m]));
    const bySection = new Map<string, EventSeatDto[]>();
    for (const s of seats) {
      const list = bySection.get(s.sectionName) ?? [];
      list.push(s);
      bySection.set(s.sectionName, list);
    }

    let fallbackIdx = 0;
    return Array.from(bySection.entries()).map(([sectionName, sectionSeats]) => {
      const meta = metaByName.get(sectionName);
      const hasGeom =
        meta?.geometryConfig &&
        meta.geometryConfig.x !== undefined &&
        meta.geometryConfig.y !== undefined;
      const geometry: SectionGeometryConfig = hasGeom
        ? meta!.geometryConfig!
        : DEFAULT_FALLBACK_BOXES[fallbackIdx++ % DEFAULT_FALLBACK_BOXES.length];

      return {
        sectionName,
        standName: meta?.standName || sectionSeats[0]?.standName || '',
        tier: meta?.tier || sectionSeats[0]?.tier || 'main',
        category: meta?.category || sectionSeats[0]?.sectionCategory || 'standard',
        colorHex: meta?.colorHex || '#2563EB',
        geometry,
        seats: sectionSeats,
        price: sectionSeats[0]?.price ?? meta?.price ?? 0,
        currency: sectionSeats[0]?.currency ?? meta?.currency ?? 'INR',
        availableCount: sectionSeats.filter((s) => s.status === 'available').length,
      };
    });
  }, [seats, sectionsMeta]);

  const selectedSeats = useMemo(
    () => seats.filter((s) => selectedSet.has(s.id)),
    [seats, selectedSet],
  );
  const subtotal = useMemo(
    () => selectedSeats.reduce((sum, s) => sum + s.price, 0),
    [selectedSeats],
  );
  const currency = selectedSeats[0]?.currency ?? seats[0]?.currency ?? 'INR';

  const handleSelectSection = (sectionName: string) => {
    if (focusedSection === sectionName) {
      setFocusedSection(null);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const target = sectionGroups.find((g) => g.sectionName === sectionName);
    setFocusedSection(sectionName);
    if (target && target.geometry.x !== undefined && target.geometry.y !== undefined) {
      const cx = target.geometry.x + (target.geometry.width ?? 200) / 2;
      const cy = target.geometry.y + (target.geometry.height ?? 100) / 2;
      const targetZoom = 1.65;
      setZoom(targetZoom);
      setPan({
        x: (viewBoxW / 2 - cx) * 0.45,
        y: (viewBoxH / 2 - cy) * 0.45,
      });
    }
  };

  const handleReset = () => {
    setFocusedSection(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[role="button"]')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((z) => Math.min(2.4, Math.max(0.7, Math.round((z + delta) * 100) / 100)));
  };

  return (
    <div
      data-testid="stadium-map"
      className="bg-white border-2 border-slate-900 rounded-2xl shadow-[5px_5px_0px_#0f172a] overflow-hidden"
    >
      {/* Top Toolbar */}
      <div className="p-4 border-b-2 border-slate-900 bg-[#F4F3EF] flex flex-wrap items-center justify-between gap-3">
        <SeatLegend />
        <MapControls
          zoom={zoom}
          focusedSection={focusedSection}
          onZoomIn={() => setZoom((z) => Math.min(2.4, Math.round((z + 0.2) * 100) / 100))}
          onZoomOut={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.2) * 100) / 100))}
          onReset={handleReset}
          onFitStadium={handleReset}
          onClearSection={handleReset}
        />
      </div>

      {/* Section Quick Selector Strip */}
      <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex items-center gap-2 overflow-x-auto">
        {sectionGroups.map((sec) => {
          const active = focusedSection === sec.sectionName;
          return (
            <button
              key={sec.sectionName}
              type="button"
              onClick={() => handleSelectSection(sec.sectionName)}
              className={`px-3 py-1.5 rounded-xl border-2 text-xs font-bold shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-slate-950 text-[#FFE600] border-slate-950'
                  : 'bg-[#FAF9F6] text-slate-800 border-slate-300 hover:border-slate-900'
              }`}
            >
              <span>{sec.sectionName}</span>
              <span className="ml-1.5 font-mono-code opacity-80">
                {formatCurrency(sec.price, sec.currency)} · {sec.availableCount}/{sec.seats.length}
              </span>
            </button>
          );
        })}
      </div>

      {/* Interactive Pan/Zoom SVG Stadium Canvas */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        className="relative bg-slate-100 overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing"
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: dragRef.current.active ? 'none' : 'transform 200ms ease-out',
          }}
          className="w-full"
        >
          <svg
            viewBox={`0 0 ${viewBoxW} ${viewBoxH}`}
            className="w-full h-auto max-h-[560px] block"
            role="img"
            aria-label="Interactive Stadium Seating Map"
          >
            <StadiumField layoutConfig={layoutConfig} />

            {sectionGroups.map((sec) => (
              <StadiumSection
                key={sec.sectionName}
                sectionName={sec.sectionName}
                standName={sec.standName}
                tier={sec.tier}
                category={sec.category}
                colorHex={sec.colorHex}
                geometry={sec.geometry}
                seats={sec.seats}
                selectedSet={selectedSet}
                isFocused={focusedSection === sec.sectionName}
                isDimmed={Boolean(focusedSection && focusedSection !== sec.sectionName)}
                disabled={disabled}
                onSelectSection={handleSelectSection}
                onToggleSeat={onToggleSeat}
                onInspectSeat={setInspectedSeat}
              />
            ))}
          </svg>
        </div>
      </div>

      {/* Seat Inspector Tooltip */}
      <div className="p-3 border-t border-slate-200 bg-white">
        <SeatDetailsTooltip seat={inspectedSeat} />
      </div>

      {/* Selected Seats Summary Footer */}
      <div className="p-4 border-t-2 border-slate-900 bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-slate-700">
          {selectedSeats.length === 0 ? (
            <span>Click any available seat on the stadium map to select it.</span>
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
