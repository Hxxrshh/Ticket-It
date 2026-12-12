export interface CategoryTheme {
  dotPrimary: string;
  dotSecondary: string;
  pillBg: string;
  pillText: string;
  bannerBg: string;
  accentHex: string;
  secondaryHex: string;
}

const CATEGORY_MAP: Record<string, CategoryTheme> = {
  music: {
    dotPrimary: 'bg-blue-600',
    dotSecondary: 'bg-pink-500',
    pillBg: 'bg-blue-50 border-blue-200',
    pillText: 'text-blue-900',
    bannerBg: '#1D4ED8',
    accentHex: '#EC4899',
    secondaryHex: '#FFE600',
  },
  concert: {
    dotPrimary: 'bg-indigo-600',
    dotSecondary: 'bg-rose-500',
    pillBg: 'bg-indigo-50 border-indigo-200',
    pillText: 'text-indigo-900',
    bannerBg: '#3730A3',
    accentHex: '#F43F5E',
    secondaryHex: '#38BDF8',
  },
  conference: {
    dotPrimary: 'bg-sky-600',
    dotSecondary: 'bg-amber-400',
    pillBg: 'bg-sky-50 border-sky-200',
    pillText: 'text-sky-900',
    bannerBg: '#0369A1',
    accentHex: '#FBBF24',
    secondaryHex: '#34D399',
  },
  technology: {
    dotPrimary: 'bg-cyan-600',
    dotSecondary: 'bg-indigo-500',
    pillBg: 'bg-cyan-50 border-cyan-200',
    pillText: 'text-cyan-900',
    bannerBg: '#0E7490',
    accentHex: '#6366F1',
    secondaryHex: '#FFE600',
  },
  sports: {
    dotPrimary: 'bg-emerald-600',
    dotSecondary: 'bg-lime-400',
    pillBg: 'bg-emerald-50 border-emerald-200',
    pillText: 'text-emerald-900',
    bannerBg: '#047857',
    accentHex: '#A3E635',
    secondaryHex: '#FB923C',
  },
  theatre: {
    dotPrimary: 'bg-red-600',
    dotSecondary: 'bg-amber-400',
    pillBg: 'bg-red-50 border-red-200',
    pillText: 'text-red-900',
    bannerBg: '#B91C1C',
    accentHex: '#FACC15',
    secondaryHex: '#FDE68A',
  },
  comedy: {
    dotPrimary: 'bg-amber-500',
    dotSecondary: 'bg-orange-600',
    pillBg: 'bg-amber-50 border-amber-200',
    pillText: 'text-amber-900',
    bannerBg: '#EA580C',
    accentHex: '#FDE047',
    secondaryHex: '#1E293B',
  },
  festival: {
    dotPrimary: 'bg-fuchsia-600',
    dotSecondary: 'bg-emerald-400',
    pillBg: 'bg-fuchsia-50 border-fuchsia-200',
    pillText: 'text-fuchsia-900',
    bannerBg: '#A21CAF',
    accentHex: '#34D399',
    secondaryHex: '#FFE600',
  },
};

const FALLBACK_THEME: CategoryTheme = {
  dotPrimary: 'bg-slate-700',
  dotSecondary: 'bg-sky-500',
  pillBg: 'bg-slate-100 border-slate-200',
  pillText: 'text-slate-900',
  bannerBg: '#1E293B',
  accentHex: '#38BDF8',
  secondaryHex: '#FFE600',
};

export const QUICK_CATEGORIES = [
  'Music',
  'Concert',
  'Conference',
  'Sports',
  'Theatre',
  'Comedy',
  'Festival',
  'Technology',
];

export function getCategoryTheme(category: string): CategoryTheme {
  return CATEGORY_MAP[category.trim().toLowerCase()] ?? FALLBACK_THEME;
}

export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  const code = currency.toUpperCase();
  if (code === 'INR') {
    return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (code === 'USD') {
    return `$${amount.toFixed(2)}`;
  }
  return `${code} ${amount.toFixed(2)}`;
}

export function formatRemainingTime(expiresAtIso: string, nowMs = Date.now()): string {
  const diffMs = new Date(expiresAtIso).getTime() - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) return '00:00';
  const totalSeconds = Math.ceil(diffMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatFullDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function getCalendarParts(iso: string): { weekday: string; day: string; month: string; time: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { weekday: '---', day: '--', month: '---', time: '--:--' };
  }
  return {
    weekday: new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date),
    day: new Intl.DateTimeFormat('en-US', { day: '2-digit' }).format(date),
    month: new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date),
    time: new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date),
  };
}

export function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
