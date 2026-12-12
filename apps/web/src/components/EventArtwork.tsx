import { getCategoryTheme } from '../utils/format';

interface EventArtworkProps {
  eventCode: string;
  category: string;
  className?: string;
}

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function EventArtwork({ eventCode, category, className = '' }: EventArtworkProps) {
  const theme = getCategoryTheme(category);
  const seed = hashSeed(`${eventCode}:${category}`);
  const variant = seed % 4;
  const uid = `art-${seed}`;

  return (
    <svg
      viewBox="0 0 360 180"
      aria-hidden="true"
      className={`w-full h-full object-cover select-none ${className}`}
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <pattern id={`${uid}-dots`} width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="1.4" fill="rgba(255,255,255,0.2)" />
        </pattern>
        <pattern id={`${uid}-stripes`} width="16" height="16" patternUnits="userSpaceOnUse">
          <rect width="16" height="8" fill="rgba(255,255,255,0.16)" />
        </pattern>
      </defs>

      <rect width="360" height="180" fill={theme.bannerBg} />
      <rect width="360" height="180" fill={`url(#${uid}-dots)`} />

      {variant === 0 && (
        <>
          <rect x="0" y="0" width="360" height="92" fill={`url(#${uid}-stripes)`} />
          <circle cx="255" cy="140" r="88" fill={theme.accentHex} />
          <circle cx="115" cy="165" r="56" fill={theme.secondaryHex} opacity="0.92" />
          <circle cx="255" cy="140" r="32" fill={theme.bannerBg} />
        </>
      )}

      {variant === 1 && (
        <>
          <polygon points="0,180 185,20 360,180" fill={theme.secondaryHex} opacity="0.92" />
          <polygon points="150,180 285,35 360,180" fill={theme.accentHex} opacity="0.88" />
          <circle cx="72" cy="52" r="30" fill="#FFFFFF" opacity="0.24" />
        </>
      )}

      {variant === 2 && (
        <>
          <rect x="195" y="-20" width="64" height="240" transform="rotate(22 220 90)" fill={theme.secondaryHex} />
          <rect x="275" y="-20" width="44" height="240" transform="rotate(22 280 90)" fill={theme.accentHex} />
          <circle cx="88" cy="122" r="54" fill={theme.accentHex} opacity="0.9" />
          <circle cx="88" cy="122" r="22" fill={theme.bannerBg} />
        </>
      )}

      {variant === 3 && (
        <>
          <path d="M0 180 A135 135 0 0 1 270 180 Z" fill={theme.accentHex} opacity="0.9" />
          <path d="M120 180 A95 95 0 0 1 310 180 Z" fill={theme.secondaryHex} opacity="0.92" />
          <rect x="26" y="24" width="66" height="10" rx="5" fill="rgba(255,255,255,0.45)" />
          <rect x="26" y="42" width="42" height="10" rx="5" fill="rgba(255,255,255,0.3)" />
        </>
      )}
    </svg>
  );
}
