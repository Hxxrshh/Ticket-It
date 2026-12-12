import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
  AlertTriangle,
  Ticket,
  XCircle,
  Loader2,
} from 'lucide-react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { NotificationDto, NotificationType } from '../types/api';

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function getTypeMeta(type: NotificationType): { label: string; badgeClass: string } {
  switch (type) {
    case 'BOOKING_CONFIRMED':
    case 'TICKET_GENERATED':
      return {
        label: type === 'BOOKING_CONFIRMED' ? 'Confirmed' : 'Tickets',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      };
    case 'PAYMENT_FAILED':
      return {
        label: 'Payment Failed',
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
      };
    case 'BOOKING_CANCELLED':
      return {
        label: 'Cancelled',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    case 'REFUND_PROCESSED':
      return {
        label: 'Refund',
        badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
      };
    default:
      return {
        label: 'Reminder',
        badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300',
      };
  }
}

function getTypeIcon(type: NotificationType) {
  switch (type) {
    case 'BOOKING_CONFIRMED':
    case 'TICKET_GENERATED':
      return <Ticket className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />;
    case 'PAYMENT_FAILED':
      return <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />;
    case 'BOOKING_CANCELLED':
      return <XCircle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />;
    default:
      return <Bell className="w-4 h-4 text-indigo-600 shrink-0" aria-hidden="true" />;
  }
}

function getTargetRoute(n: NotificationDto): string {
  if (n.type === 'BOOKING_CONFIRMED' || n.type === 'TICKET_GENERATED') {
    return '/my-tickets';
  }
  return '/my-bookings';
}

export function NotificationBell() {
  const { token, isAuthenticated } = useAuth();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchUnreadCount = useCallback(async () => {
    if (!token || !isAuthenticated) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const res = await apiClient.getUnreadNotificationCount(token);
      setUnreadCount(res.unreadCount);
    } catch {
      // Silent background poll failure
    }
  }, [token, isAuthenticated]);

  const fetchRecent = useCallback(async () => {
    if (!token || !isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listNotifications(token, { page: 1, pageSize: 8 });
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  }, [token, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !token) {
      setUnreadCount(0);
      setItems([]);
      setOpen(false);
      return;
    }

    void fetchUnreadCount();
    const timer = window.setInterval(() => {
      void fetchUnreadCount();
    }, 20000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchUnreadCount();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isAuthenticated, token, fetchUnreadCount]);

  useEffect(() => {
    if (!open) return;
    void fetchRecent();
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, fetchRecent]);

  const handleMarkRead = async (id: string) => {
    if (!token) return;
    try {
      await apiClient.markNotificationRead(token, id);
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isRead: true } : item)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    if (!token) return;
    try {
      await apiClient.markAllNotificationsRead(token);
      setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  if (!isAuthenticated) return null;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 text-slate-900 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center border border-white"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Recent notifications"
          className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border-2 border-slate-900 rounded-xl shadow-[6px_6px_0px_0px_rgba(15,23,42,1)] z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b-2 border-slate-900 bg-amber-300/70 flex items-center justify-between gap-2">
            <div className="font-bold text-sm text-slate-900">Notifications</div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200">
            {loading ? (
              <div className="p-6 text-center text-sm text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Loading notifications...
              </div>
            ) : error ? (
              <div className="p-4 text-sm text-rose-700 bg-rose-50">{error}</div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No notifications yet. Booking confirmations and ticket updates will appear here.
              </div>
            ) : (
              items.map((n) => {
                const meta = getTypeMeta(n.type);
                return (
                  <div
                    key={n.id}
                    className={`p-3.5 transition-colors ${
                      n.isRead ? 'bg-white' : 'bg-indigo-50/70'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5">{getTypeIcon(n.type)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded border ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatRelativeTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-900 leading-snug">{n.title}</p>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <Link
                            to={getTargetRoute(n)}
                            onClick={() => {
                              if (!n.isRead) void handleMarkRead(n.id);
                              setOpen(false);
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
                          >
                            <span>View booking / tickets</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </Link>
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => void handleMarkRead(n.id)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              Mark read
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 text-center">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-bold text-slate-900 hover:text-indigo-700"
            >
              Open Notification Centre &rarr;
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
