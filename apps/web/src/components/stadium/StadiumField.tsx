import type { VenueLayoutConfig } from '../../types/api';

interface StadiumFieldProps {
  layoutConfig?: VenueLayoutConfig;
}

export function StadiumField({ layoutConfig }: StadiumFieldProps) {
  const fieldLabel = layoutConfig?.fieldLabel || 'CENTER PITCH';
  const gates = layoutConfig?.gates ?? [
    { label: 'Gate A (North)', x: 600, y: 12 },
    { label: 'Gate B (East)', x: 1185, y: 420 },
    { label: 'Gate C (South)', x: 600, y: 832 },
    { label: 'Gate D (West)', x: 15, y: 420 },
  ];
  const landmarks = layoutConfig?.landmarks ?? [
    { label: 'Main Scoreboard', x: 600, y: 255 },
    { label: 'Players Tunnel', x: 600, y: 585 },
  ];

  return (
    <g aria-label="Stadium playing field and gates">
      {/* Outer Stadium Bowl Backdrop */}
      <rect
        x="10"
        y="10"
        width="1180"
        height="820"
        rx="140"
        fill="#f8fafc"
        stroke="#0f172a"
        strokeWidth="3"
      />

      {/* Inner Field Turf */}
      <rect
        x="270"
        y="265"
        width="660"
        height="310"
        rx="120"
        fill="#15803d"
        stroke="#0f172a"
        strokeWidth="3"
      />
      {/* Subtle Pitch Stripes */}
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <rect
          key={idx}
          x={315 + idx * 95}
          y="272"
          width="48"
          height="296"
          fill="#166534"
          opacity={0.35}
          rx="4"
        />
      ))}

      {/* Pitch Markings */}
      <rect
        x="305"
        y="290"
        width="590"
        height="260"
        rx="90"
        fill="none"
        stroke="#dcfce7"
        strokeWidth="2.5"
        strokeOpacity="0.85"
      />
      <line
        x1="600"
        y1="290"
        x2="600"
        y2="550"
        stroke="#dcfce7"
        strokeWidth="2"
        strokeOpacity="0.8"
      />
      <circle
        cx="600"
        cy="420"
        r="52"
        fill="none"
        stroke="#dcfce7"
        strokeWidth="2.5"
        strokeOpacity="0.85"
      />
      <circle cx="600" cy="420" r="5" fill="#dcfce7" />

      {/* Center Pitch Label */}
      <rect
        x="505"
        y="404"
        width="190"
        height="32"
        rx="8"
        fill="#0f172a"
        fillOpacity="0.72"
      />
      <text
        x="600"
        y="424"
        textAnchor="middle"
        fill="#FFE600"
        fontSize="12"
        fontWeight="800"
        letterSpacing="2"
      >
        {fieldLabel}
      </text>

      {/* Landmarks */}
      {landmarks.map((lm) => (
        <g key={lm.label} transform={`translate(${lm.x}, ${lm.y})`}>
          <rect
            x="-68"
            y="-12"
            width="136"
            height="22"
            rx="6"
            fill="#1e293b"
            stroke="#0f172a"
            strokeWidth="1.5"
          />
          <text
            x="0"
            y="3"
            textAnchor="middle"
            fill="#f8fafc"
            fontSize="9.5"
            fontWeight="700"
          >
            {lm.label}
          </text>
        </g>
      ))}

      {/* Entry Gates */}
      {gates.map((gate) => (
        <g key={gate.label} transform={`translate(${gate.x}, ${gate.y})`}>
          <rect
            x="-52"
            y="-10"
            width="104"
            height="20"
            rx="10"
            fill="#FFE600"
            stroke="#0f172a"
            strokeWidth="1.5"
          />
          <text
            x="0"
            y="3.5"
            textAnchor="middle"
            fill="#0f172a"
            fontSize="9"
            fontWeight="800"
          >
            {gate.label}
          </text>
        </g>
      ))}
    </g>
  );
}
