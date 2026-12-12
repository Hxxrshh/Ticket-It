const DEFAULT_WEB_URL = 'http://localhost:5174';
const DEFAULT_API_URL = 'http://localhost:4000';

export const E2E_WEB_URL = (process.env.E2E_WEB_URL?.trim() || DEFAULT_WEB_URL).replace(/\/+$/, '');
export const E2E_API_URL = (process.env.E2E_API_URL?.trim() || DEFAULT_API_URL).replace(/\/+$/, '');

export const ADMIN_EMAIL =
  process.env.E2E_ADMIN_EMAIL?.trim() ||
  process.env.SEED_ADMIN_EMAIL?.trim() ||
  'admin@example.com';

export const ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD?.trim() ||
  process.env.SEED_ADMIN_PASSWORD?.trim() ||
  'AdminPass123!';

const API_BASE_ROOT = E2E_API_URL.replace(/\/api\/?$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized === '/healthz' || normalized === '/readyz') {
    return `${API_BASE_ROOT}${normalized}`;
  }
  if (normalized === '/api' || normalized.startsWith('/api/')) {
    return `${API_BASE_ROOT}${normalized}`;
  }
  return `${API_BASE_ROOT}/api${normalized}`;
}
