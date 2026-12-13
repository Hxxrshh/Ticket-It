import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiClient, setUnauthorizedListener } from '../api/client';
import type { SafeUser } from '../types/api';

const STORAGE_KEY = 'ticket_it_auth';

interface StoredSession {
  token: string;
  user: SafeUser;
}

interface AuthContextValue {
  token: string | null;
  user: SafeUser | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<SafeUser>;
  loginWithGoogle: (idToken: string) => Promise<SafeUser>;
  register: (input: { email: string; password: string; name?: string }) => Promise<SafeUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function isJwtStructurallyValid(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as {
      sub?: unknown;
      email?: unknown;
      role?: unknown;
      exp?: unknown;
    };
    if (
      typeof payload.sub !== 'string' ||
      typeof payload.email !== 'string' ||
      (payload.role !== 'customer' && payload.role !== 'admin')
    ) {
      return false;
    }
    if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function readStoredSession(): StoredSession | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (
      typeof parsed.token !== 'string' ||
      !parsed.user ||
      typeof parsed.user.id !== 'string' ||
      typeof parsed.user.email !== 'string' ||
      (parsed.user.role !== 'customer' && parsed.user.role !== 'admin') ||
      !isJwtStructurallyValid(parsed.token)
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { token: parsed.token, user: parsed.user };
  } catch {
    window.localStorage.removeItem(STORAGE_KEY);
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<StoredSession | null>(() => readStoredSession());

  const persistSession = useCallback((next: StoredSession | null) => {
    setSession(next);
    if (next) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  const logout = useCallback(() => {
    persistSession(null);
  }, [persistSession]);

  useEffect(() => {
    setUnauthorizedListener(logout);
    return () => setUnauthorizedListener(null);
  }, [logout]);

  // Also detect manual/corrupted localStorage tampering when window focuses or renders
  useEffect(() => {
    if (session && !readStoredSession()) {
      setSession(null);
    }
  });

  const login = useCallback(
    async (email: string, password: string): Promise<SafeUser> => {
      const res = await apiClient.login({ email, password });
      persistSession({ token: res.token, user: res.user });
      return res.user;
    },
    [persistSession],
  );

  const loginWithGoogle = useCallback(
    async (idToken: string): Promise<SafeUser> => {
      const res = await apiClient.loginWithGoogle(idToken);
      persistSession({ token: res.token, user: res.user });
      return res.user;
    },
    [persistSession],
  );

  const register = useCallback(
    async (input: { email: string; password: string; name?: string }): Promise<SafeUser> => {
      await apiClient.register(input);
      const loginRes = await apiClient.login({
        email: input.email,
        password: input.password,
      });
      persistSession({ token: loginRes.token, user: loginRes.user });
      return loginRes.user;
    },
    [persistSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      token: session?.token ?? null,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session?.token),
      isAdmin: session?.user.role === 'admin',
      login,
      loginWithGoogle,
      register,
      logout,
    }),
    [session, login, loginWithGoogle, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
