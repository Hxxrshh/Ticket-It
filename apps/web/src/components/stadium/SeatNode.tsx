import type { KeyboardEvent } from 'react';
import type { EventSeatDto } from '../../types/api';
import { formatCurrency } from '../../utils/format';

interface SeatNodeProps {
  seat: EventSeatDto;
  cx: number;
  cy: number;
  radius: number;
  isSelected: boolean;
  disabled?: boolean;
  onToggle: (seatId: string) => void;
  onInspect: (seat: EventSeatDto | null) => void;
}

export function SeatNode({
  seat,
  cx,
  cy,
  radius,
  isSelected,
  disabled = false,
  onToggle,
  onInspect,
}: SeatNodeProps) {
  const isHeld = seat.status === 'held';
  const isSold = seat.status === 'sold';
  const isUnavailable = isHeld || isSold || disabled;
  const isVip = seat.seatType === 'vip' || seat.sectionCategory === 'vip';

  let fill = '#ecfdf5';
  let stroke = '#059669';
  let textColor = '#065f46';

  if (seat.isAccessible) {
    fill = '#ccfbf1';
    stroke = '#0f766e';
    textColor = '#115e59';
  } else if (isVip) {
    fill = '#fef3c7';
    stroke = '#d97706';
    textColor = '#92400e';
  }

  if (isSelected) {
    fill = '#4f46e5';
    stroke = '#0f172a';
    textColor = '#ffffff';
  } else if (isHeld) {
    fill = '#fde68a';
    stroke = '#d97706';
    textColor = '#92400e';
  } else if (isSold) {
    fill = '#e2e8f0';
    stroke = '#94a3b8';
    textColor = '#64748b';
  }

  const label = `${seat.sectionName} Row ${seat.rowLabel} Seat ${seat.seatNumber}, ${formatCurrency(seat.price, seat.currency)}, ${seat.status}${seat.isAccessible ? ', accessible' : isVip ? ', VIP' : ''}`;

  const handleActivate = () => {
    if (!isUnavailable) {
      onToggle(seat.id);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleActivate();
    }
  };

  const marker = isSelected
    ? '✓'
    : isSold
      ? '×'
      : isHeld
        ? 'H'
        : seat.isAccessible
          ? '♿'
          : isVip
            ? '★'
            : String(seat.seatNumber);

  return (
    <g
      role="button"
      tabIndex={isUnavailable ? -1 : 0}
      aria-label={label}
      aria-pressed={isSelected}
      aria-disabled={isUnavailable}
      onClick={(e) => {
        e.stopPropagation();
        handleActivate();
      }}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => onInspect(seat)}
      onFocus={() => onInspect(seat)}
      onMouseLeave={() => onInspect(null)}
      style={{ cursor: isUnavailable ? 'not-allowed' : 'pointer' }}
    >
      <title>{`${seat.seatLabel} · ${formatCurrency(seat.price, seat.currency)} (${seat.status})`}</title>
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={fill}
        stroke={stroke}
        strokeWidth={isSelected ? 2.4 : 1.6}
      />
      <text
        x={cx}
        y={cy + 3}
        textAnchor="middle"
        fill={textColor}
        fontSize={radius * 0.85}
        fontWeight="800"
        pointerEvents="none"
      >
        {marker}
      </text>
    </g>
  );
}
