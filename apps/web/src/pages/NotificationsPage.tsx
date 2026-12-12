import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  ExternalLink,
  Loader2,
  Ticket,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { NotificationDto, NotificationType } from '../types/api';
import { formatFullDateTime } from '../utils/format';

interface NotificationsPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

function getBadgeStyle(type: NotificationType): { label: string; className: string } {
  switch (type) {
    case 'BOOKING_CONFIRMED':
    case 'TICKET_GENERATED':
      return {
        label: type === 'BOOKING_CONFIRMED' ? 'Booking Confirmed' : 'Tickets Ready',
        className: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      };
    case 'PAYMENT_FAILED':
      return {
        label: 'Payment Failed',
        className: 'bg-rose-100 text-rose-800 border-rose-300',
      };
    case 'BOOKING_CANCELLED':
      return {
        label: 'Booking Cancelled',
        className: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    case 'REFUND_PROCESSED':
      return {
        label: 'Refund Processed',
        className: 'bg-sky-100 text-sky-800 border-sky-300',
      };
    default:
      return {
        label: 'Event Reminder',
        className: 'bg-indigo-100 text-indigo-800 border-indigo-300',
      };
  }
}

function renderIcon(type: NotificationType) {
  switch (type) {
    case 'BOOKING_CONFIRMED':
    case 'TICKET_GENERATED':
      return <Ticket className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />;
    case 'PAYMENT_FAILED':
      return <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" aria-hidden="true" />;
    case 'BOOKING_CANCELLED':
      return <XCircle className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />;
    default:
      return <Bell className="w-5 h-5 text-indigo-600 shrink-0" aria-hidden="true" />;
  }
}

export function NotificationsPage({ onNotify }: NotificationsPageProps) {
  const { token } = useAuth();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetcher = useCallback(async () => {
    if (!token) {
      return {
        notifications: [] as NotificationDto[],
        unreadCount: 0,
        pagination: { page: 1, pageSize: 50, total: 0, totalPages: 0 },
      };
    }
    return apiClient.listNotifications(token, { unreadOnly, page: 1, pageSize: 50 });
  }, [token, unreadOnly]);

  const { data, loading, error, refetch } = useResource(fetcher, [fetcher]);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const handleMarkRead = async (id: string) => {
    if (!token) return;
    setBusyId(id);
    try {
      await apiClient.markNotificationRead(token, id);
      await refetch();
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Failed to mark notification as read',
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!token) return;
    try {
      const res = await apiClient.markAllNotificationsRead(token);
      onNotify('success', `Marked ${res.updatedCount} notification(s) as read.`);
      await refetch();
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Failed to mark all as read',
      );
    }
  };

  const handleDelete = async (id: string) => {
    if (!token) return;
    setBusyId(id);
    try {
      await apiClient.deleteNotification(token, id);
      onNotify('success', 'Notification deleted.');
      await refetch();
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Failed to delete notification',
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-slate-900">
            Notification Centre
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Stay updated on booking confirmations, digital tickets, payments, and cancellations.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setUnreadOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border-2 border-slate-900 text-xs font-bold transition-colors cursor-pointer ${
              unreadOnly ? 'bg-slate-900 text-white' : 'bg-white text-slate-900 hover:bg-slate-100'
            }`}
          >
            {unreadOnly ? 'Showing Unread' : `Unread (${unreadCount})`}
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center text-slate-600 flex items-center justify-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
          Loading notifications...
        </div>
      ) : error ? (
        <div className="bg-rose-50 border-2 border-rose-600 rounded-2xl p-6 text-rose-800 text-sm">
          {error}
        </div>
      ) : notifications.length === 0 ? (
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center">
          <Bell className="w-10 h-10 text-slate-400 mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-lg font-bold text-slate-900">
            {unreadOnly ? 'No unread notifications' : 'You are all caught up'}
          </h2>
          <p className="text-sm text-slate-600 mt-1 mb-4">
            Booking confirmations, ticket links, and payment updates will appear here.
          </p>
          <Link
            to="/events"
            className="inline-flex items-center px-4 py-2 rounded-lg border-2 border-slate-900 bg-amber-300 hover:bg-amber-400 text-slate-900 text-sm font-bold"
          >
            Browse Events
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => {
            const badge = getBadgeStyle(n.type);
            const targetLink =
              n.type === 'BOOKING_CONFIRMED' || n.type === 'TICKET_GENERATED'
                ? '/my-tickets'
                : '/my-bookings';

            return (
              <article
                key={n.id}
                className={`border-2 border-slate-900 rounded-2xl p-4 sm:p-5 transition-colors ${
                  n.isRead ? 'bg-white' : 'bg-indigo-50/70'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-1">{renderIcon(n.type)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {!n.isRead && (
                          <span className="inline-block w-2 h-2 rounded-full bg-indigo-600" />
                        )}
                      </div>
                      <span className="text-xs text-slate-500">
                        {formatFullDateTime(n.createdAt)}
                      </span>
                    </div>

                    <h2 className="text-base font-extrabold text-slate-900">{n.title}</h2>
                    <p className="text-sm text-slate-700 mt-1">{n.message}</p>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <Link
                          to={targetLink}
                          className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
                        >
                          <span>
                            {targetLink === '/my-tickets' ? 'Open My Tickets' : 'Open My Bookings'}
                          </span>
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                        {n.relatedBookingId && (
                          <span className="text-xs text-slate-500 font-mono">
                            Booking: {n.relatedBookingId.slice(0, 8)}...
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {!n.isRead && (
                          <button
                            type="button"
                            disabled={busyId === n.id}
                            onClick={() => void handleMarkRead(n.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Mark read
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === n.id}
                          onClick={() => void handleDelete(n.id)}
                          aria-label="Delete notification"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-xs font-semibold text-rose-700 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
