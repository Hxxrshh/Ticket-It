import { useMemo } from 'react';
import type { EventSeatDto, SectionGeometryConfig } from '../../types/api';
import { formatCurrency } from '../../utils/format';
import { SeatNode } from './SeatNode';

interface StadiumSectionProps {
  sectionName: string;
  standName: string;
  tier: string;
  category: string;
  colorHex: string;
  geometry: SectionGeometryConfig;
  seats: EventSeatDto[];
  selectedSet: Set<string>;
  isFocused: boolean;
  isDimmed: boolean;
  disabled?: boolean;
  onSelectSection: (sectionName: string) => void;
  onToggleSeat: (seatId: string) => void;
  onInspectSeat: (seat: EventSeatDto | null) => void;
}

export function StadiumSection({
  sectionName,
  standName,
  tier,
  colorHex,
  geometry,
  seats,
  selectedSet,
  isFocused,
  isDimmed,
  disabled = false,
  onSelectSection,
  onToggleSeat,
  onInspectSeat,
}: StadiumSectionProps) {
  const x = geometry.x ?? 40;
  const y = geometry.y ?? 40;
  const width = geometry.width ?? 220;
  const height = geometry.height ?? 110;

  const rows = useMemo(() => {
    const byRow = new Map<string, EventSeatDto[]>();
    for (const s of seats) {
      const list = byRow.get(s.rowLabel) ?? [];
      list.push(s);
      byRow.set(s.rowLabel, list);
    }
    return Array.from(byRow.entries())
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([rowLabel, rowSeats]) => ({
        rowLabel,
        seats: [...rowSeats].sort((a, b) => a.seatNumber - b.seatNumber),
      }));
  }, [seats]);

  const availableCount = seats.filter((s) => s.status === 'available').length;
  const price = seats[0]?.price ?? 0;
  const currency = seats[0]?.currency ?? 'INR';

  const headerH = 24;
  const padX = 14;
  const padY = 8;
  const innerW = Math.max(40, width - padX * 2);
  const innerH = Math.max(30, height - headerH - padY * 2);
  const maxCols = Math.max(1, ...rows.map((r) => r.seats.length));
  const rowCount = Math.max(1, rows.length);

  const cellW = innerW / maxCols;
  const cellH = innerH / rowCount;
  const radius = Math.max(6, Math.min(12, Math.min(cellW, cellH) * 0.38));

  return (
    <g
      opacity={isDimmed ? 0.35 : 1}
      style={{ transition: 'opacity 180ms ease' }}
      aria-label={`Stadium section ${sectionName}`}
    >
      {/* Section Container */}
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx="12"
        fill="#ffffff"
        stroke={isFocused ? '#0f172a' : colorHex}
        strokeWidth={isFocused ? 3 : 2}
        onClick={() => onSelectSection(sectionName)}
        style={{ cursor: 'pointer' }}
      />

      {/* Section Header Strip */}
      <rect
        x={x}
        y={y}
        width={width}
        height={headerH}
        rx="10"
        fill={colorHex}
        onClick={() => onSelectSection(sectionName)}
        style={{ cursor: 'pointer' }}
      />
      <rect
        x={x}
        y={y + headerH - 8}
        width={width}
        height="8"
        fill={colorHex}
        pointerEvents="none"
      />

      <text
        x={x + 10}
        y={y + 16}
        fill="#ffffff"
        fontSize="10.5"
        fontWeight="800"
        pointerEvents="none"
      >
        {`${sectionName}${standName ? ` · ${tier.toUpperCase()}` : ''}`}
      </text>
      <text
        x={x + width - 10}
        y={y + 16}
        textAnchor="end"
        fill="#ffffff"
        fontSize="10"
        fontWeight="700"
        pointerEvents="none"
      >
        {`${formatCurrency(price, currency)} (${availableCount}/${seats.length})`}
      </text>

      {/* Seat Grid */}
      {rows.map((row, rIdx) => {
        const cy = y + headerH + padY + cellH * (rIdx + 0.5);
        return (
          <g key={row.rowLabel}>
            {row.seats.map((seat, cIdx) => {
              const cx = x + padX + cellW * (cIdx + 0.5);
              return (
                <SeatNode
                  key={seat.id}
                  seat={seat}
                  cx={cx}
                  cy={cy}
                  radius={radius}
                  isSelected={selectedSet.has(seat.id)}
                  disabled={disabled}
                  onToggle={onToggleSeat}
                  onInspect={onInspectSeat}
                />
              );
            })}
          </g>
        );
      })}
    </g>
  );
}
