import { useCallback, useMemo, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Building2, Edit3, Grid3X3, Mail, Plus, QrCode, Search, ShieldCheck, Trash2, Users, X } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { AdminCheckInPanel } from '../components/AdminCheckInPanel';
import { AdminEmailJobsPanel } from '../components/AdminEmailJobsPanel';
import { AllocateSeatsModal } from '../components/AllocateSeatsModal';
import { AnalyticsStrip } from '../components/AnalyticsStrip';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { VenueManagerPanel } from '../components/VenueManagerPanel';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { EventDto, EventLifecycleStatus } from '../types/api';
import {
  QUICK_CATEGORIES,
  formatCurrency,
  formatFullDateTime,
  toDateTimeLocalValue,
} from '../utils/format';

interface AdminPageProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

interface EventFormState {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  description: string;
  status: EventLifecycleStatus;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: string;
}

function createDefaultForm(): EventFormState {
  const defaultStart = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return {
    eventCode: '',
    name: '',
    venue: '',
    category: 'Music',
    description: '',
    status: 'published',
    startsAt: toDateTimeLocalValue(defaultStart.toISOString()),
    ticketPrice: '49.00',
    seatsAvailable: '50',
  };
}

export function AdminPage({ onNotify }: AdminPageProps) {
  const { token, isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<'events' | 'venues' | 'checkin' | 'emails'>('events');
  const [allocateTarget, setAllocateTarget] = useState<EventDto | null>(null);

  const fetchAllEvents = useCallback(async () => {
    if (!token) return { events: [], pagination: { page: 1, pageSize: 100, total: 0, totalPages: 0 } };
    const first = await apiClient.searchEvents(token, {
      page: 1,
      pageSize: 100,
      includeAll: true,
    });
    if (first.pagination.totalPages <= 1) {
      return first;
    }
    const restPages = await Promise.all(
      Array.from({ length: first.pagination.totalPages - 1 }, (_, idx) =>
        apiClient.searchEvents(token, { page: idx + 2, pageSize: 100, includeAll: true }),
      ),
    );
    return {
      events: [first.events, ...restPages.map((p) => p.events)].flat(),
      pagination: first.pagination,
    };
  }, [token]);

  const { data, loading, error, refetch, setData } = useResource(fetchAllEvents, [fetchAllEvents]);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventDto | null>(null);
  const [form, setForm] = useState<EventFormState>(createDefaultForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [addSeatsTarget, setAddSeatsTarget] = useState<EventDto | null>(null);
  const [seatsInput, setSeatsInput] = useState('25');
  const [seatsError, setSeatsError] = useState<string | null>(null);
  const [seatsSubmitting, setSeatsSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<EventDto | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [studioQuery, setStudioQuery] = useState('');
  const [studioFilter, setStudioFilter] = useState<'all' | 'bookable' | 'sold-out'>('all');

  const events = data?.events ?? [];
  const filteredStudioEvents = useMemo(() => {
    const q = studioQuery.trim().toLowerCase();
    return events.filter((ev) => {
      if (studioFilter === 'bookable' && ev.seatsAvailable <= 0) return false;
      if (studioFilter === 'sold-out' && ev.seatsAvailable > 0) return false;
      if (!q) return true;
      return (
        ev.name.toLowerCase().includes(q) ||
        ev.eventCode.toLowerCase().includes(q) ||
        ev.venue.toLowerCase().includes(q) ||
        ev.category.toLowerCase().includes(q)
      );
    });
  }, [events, studioQuery, studioFilter]);

  if (!isAdmin) {
    return <Navigate to="/events" replace />;
  }

  const handleQuickAddSeats = async (ev: EventDto, delta: number) => {
    if (!token) return;
    setActionError(null);
    try {
      const res = await apiClient.addSeats(token, ev.id, delta);
      setData((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.map((item) => (item.id === ev.id ? res.event : item)),
            }
          : prev,
      );
      onNotify(
        'success',
        `Added ${delta} seats to "${res.event.name}" (now ${res.event.seatsAvailable}).`,
      );
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to add seats.';
      setActionError(msg);
      onNotify('error', msg);
    }
  };

  const openCreateModal = () => {
    setEditingEvent(null);
    setForm(createDefaultForm());
    setFormError(null);
    setFormModalOpen(true);
  };

  const openEditModal = (ev: EventDto) => {
    setEditingEvent(ev);
    setForm({
      eventCode: ev.eventCode,
      name: ev.name,
      venue: ev.venue,
      category: ev.category,
      description: ev.description ?? '',
      status: ev.status ?? 'published',
      startsAt: toDateTimeLocalValue(ev.startsAt),
      ticketPrice: String(ev.ticketPrice),
      seatsAvailable: String(ev.seatsAvailable),
    });
    setFormError(null);
    setFormModalOpen(true);
  };

  const handleSaveEvent = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setFormError(null);

    const parsedDate = new Date(form.startsAt);
    const price = Number(form.ticketPrice);
    const seats = Number(form.seatsAvailable);

    if (!form.eventCode.trim() || !form.name.trim() || !form.venue.trim() || !form.category.trim()) {
      setFormError('Event code, name, venue, and category are required.');
      return;
    }
    if (Number.isNaN(parsedDate.getTime())) {
      setFormError('Please provide a valid event date and time.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setFormError('Ticket price must be 0 or greater.');
      return;
    }
    if (!Number.isInteger(seats) || seats < 0) {
      setFormError('Seats available must be a whole number >= 0.');
      return;
    }

    const payload = {
      eventCode: form.eventCode.trim(),
      name: form.name.trim(),
      venue: form.venue.trim(),
      category: form.category.trim(),
      description: form.description.trim(),
      status: form.status,
      startsAt: parsedDate.toISOString(),
      ticketPrice: price,
      seatsAvailable: seats,
    };

    setFormSubmitting(true);
    try {
      if (editingEvent) {
        const updatePayload: Partial<typeof payload> = {};
        if (payload.eventCode !== editingEvent.eventCode) updatePayload.eventCode = payload.eventCode;
        if (payload.name !== editingEvent.name) updatePayload.name = payload.name;
        if (payload.venue !== editingEvent.venue) updatePayload.venue = payload.venue;
        if (payload.category !== editingEvent.category) updatePayload.category = payload.category;
        if (payload.description !== (editingEvent.description ?? '')) {
          updatePayload.description = payload.description;
        }
        if (payload.status !== (editingEvent.status ?? 'published')) {
          updatePayload.status = payload.status;
        }
        if (form.startsAt !== toDateTimeLocalValue(editingEvent.startsAt)) {
          updatePayload.startsAt = payload.startsAt;
        }
        if (payload.ticketPrice !== editingEvent.ticketPrice) {
          updatePayload.ticketPrice = payload.ticketPrice;
        }
        if (payload.seatsAvailable !== editingEvent.seatsAvailable) {
          updatePayload.seatsAvailable = payload.seatsAvailable;
        }
        if (Object.keys(updatePayload).length === 0) {
          updatePayload.name = payload.name;
        }

        const res = await apiClient.updateEvent(token, editingEvent.id, updatePayload);
        setData((prev) =>
          prev
            ? {
                ...prev,
                events: prev.events.map((ev) => (ev.id === editingEvent.id ? res.event : ev)),
              }
            : prev,
        );
        onNotify('success', `Updated "${res.event.name}".`);
      } else {
        const res = await apiClient.createEvent(token, payload);
        setData((prev) =>
          prev
            ? {
                events: [res.event, ...prev.events],
                pagination: { ...prev.pagination, total: prev.pagination.total + 1 },
              }
            : prev,
        );
        onNotify('success', `Created "${res.event.name}".`);
      }
      setFormModalOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError('Failed to save event.');
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleAddSeatsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !addSeatsTarget) return;
    setSeatsError(null);

    const parsed = Number(seatsInput);
    if (!Number.isInteger(parsed) || parsed < 1) {
      setSeatsError('Additional seats must be a whole number of at least 1.');
      return;
    }

    setSeatsSubmitting(true);
    try {
      const res = await apiClient.addSeats(token, addSeatsTarget.id, parsed);
      setData((prev) =>
        prev
          ? {
              ...prev,
              events: prev.events.map((ev) => (ev.id === addSeatsTarget.id ? res.event : ev)),
            }
          : prev,
      );
      onNotify(
        'success',
        `Added ${parsed} seats to "${res.event.name}" (now ${res.event.seatsAvailable}).`,
      );
      setAddSeatsTarget(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSeatsError(err.message);
      } else {
        setSeatsError('Failed to add seats.');
      }
    } finally {
      setSeatsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!token || !deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    setActionError(null);
    try {
      await apiClient.deleteEvent(token, deleteTarget.id);
      setData((prev) =>
        prev
          ? {
              events: prev.events.filter((ev) => ev.id !== deleteTarget.id),
              pagination: { ...prev.pagination, total: Math.max(0, prev.pagination.total - 1) },
            }
          : prev,
      );
      onNotify('success', `Deleted "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Failed to delete event.';
      setActionError(msg);
      onNotify('error', msg);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F3EF] bg-paper-grain pb-16">
      <section className="bg-[#FFE600] bg-halftone border-b-2 border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-950 text-[#FFE600] text-[11px] font-bold uppercase tracking-wider mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Admin Event Studio
            </span>
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-slate-950 leading-none">
              Manage Events
            </h1>
            <p className="text-sm sm:text-base font-medium text-slate-900 mt-2">
              Create shows, update pricing or venues, top up seat capacity, and audit catalog
              health.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-slate-900 bg-blue-600 text-white font-bold text-sm shadow-[4px_4px_0px_#0f172a] hover:bg-blue-700 cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Create Event</span>
          </button>
        </div>
      </section>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-8">
        <div className="flex items-center gap-2 mb-6 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveTab('events')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-colors ${
              activeTab === 'events'
                ? 'bg-slate-950 text-[#FFE600] border-slate-950 shadow-[3px_3px_0px_#0f172a]'
                : 'bg-white text-slate-800 border-slate-900 hover:bg-slate-100'
            }`}
          >
            <Grid3X3 className="w-4 h-4" />
            <span>Events &amp; Seat Allocation</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('venues')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-colors ${
              activeTab === 'venues'
                ? 'bg-slate-950 text-[#FFE600] border-slate-950 shadow-[3px_3px_0px_#0f172a]'
                : 'bg-white text-slate-800 border-slate-900 hover:bg-slate-100'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Venues &amp; Seat Maps</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('checkin')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-colors ${
              activeTab === 'checkin'
                ? 'bg-slate-950 text-[#FFE600] border-slate-950 shadow-[3px_3px_0px_#0f172a]'
                : 'bg-white text-slate-800 border-slate-900 hover:bg-slate-100'
            }`}
          >
            <QrCode className="w-4 h-4" />
            <span>QR Check-In</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('emails')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-colors ${
              activeTab === 'emails'
                ? 'bg-slate-950 text-[#FFE600] border-slate-950 shadow-[3px_3px_0px_#0f172a]'
                : 'bg-white text-slate-800 border-slate-900 hover:bg-slate-100'
            }`}
          >
            <Mail className="w-4 h-4" />
            <span>Email Delivery</span>
          </button>
        </div>

        {activeTab === 'venues' && token ? (
          <VenueManagerPanel token={token} onNotify={onNotify} />
        ) : activeTab === 'checkin' && token ? (
          <AdminCheckInPanel token={token} events={events} onNotify={onNotify} />
        ) : activeTab === 'emails' && token ? (
          <AdminEmailJobsPanel onNotify={onNotify} />
        ) : (
          <>
        <AnalyticsStrip events={events} totalCount={events.length} />

        {actionError && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 flex items-center justify-between gap-3"
          >
            <span className="text-sm font-semibold text-rose-900">{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              aria-label="Dismiss error"
              className="p-1 rounded-lg text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-rose-50 border-2 border-rose-400 flex items-center justify-between gap-3"
          >
            <span className="text-sm font-semibold text-rose-900">{error}</span>
            <button
              type="button"
              onClick={() => void refetch()}
              className="px-3.5 py-1.5 rounded-lg border-2 border-slate-900 bg-white text-sm font-bold cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 rounded-2xl border-2 border-slate-300 bg-white animate-pulse"
              />
            ))}
          </div>
        ) : events.length === 0 ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-10 text-center shadow-[4px_4px_0px_#0f172a]">
            <h2 className="font-display text-2xl font-bold text-slate-950">No events in catalog</h2>
            <p className="text-sm text-slate-600 mt-1">
              Click &ldquo;Create Event&rdquo; to publish your first event.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-3.5 shadow-[4px_4px_0px_#0f172a] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {[
                  { id: 'all' as const, label: `All (${events.length})` },
                  {
                    id: 'bookable' as const,
                    label: `Bookable (${events.filter((e) => e.seatsAvailable > 0).length})`,
                  },
                  {
                    id: 'sold-out' as const,
                    label: `Sold Out (${events.filter((e) => e.seatsAvailable === 0).length})`,
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStudioFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-xl border-2 text-xs font-bold cursor-pointer transition-colors ${
                      studioFilter === tab.id
                        ? 'bg-slate-950 text-[#FFE600] border-slate-950'
                        : 'bg-[#FAF9F6] text-slate-700 border-slate-300 hover:border-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Filter studio events"
                  placeholder="Filter by code, name, venue..."
                  value={studioQuery}
                  onChange={(e) => setStudioQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl border-2 border-slate-300 text-xs font-medium focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>

            {filteredStudioEvents.length === 0 ? (
              <div className="bg-white border-2 border-slate-900 rounded-2xl p-8 text-center">
                <p className="font-display text-lg font-bold text-slate-900">
                  No studio events match this filter
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStudioFilter('all');
                    setStudioQuery('');
                  }}
                  className="mt-3 px-4 py-1.5 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-xs font-bold cursor-pointer"
                >
                  Show all events
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {filteredStudioEvents.map((ev) => (
              <article
                key={ev.id}
                className="bg-white border-2 border-slate-900 rounded-2xl p-4 sm:p-5 shadow-[4px_4px_0px_#0f172a] flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0"
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-slate-950 text-[#FFE600] font-mono-code text-xs font-bold">
                      {ev.eventCode}{' '}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800">
                      {ev.category}{' '}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                        ev.seatsAvailable === 0
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {' '}{ev.seatsAvailable} seats{' '}
                    </span>
                  </div>

                  <h2 className="font-display text-xl font-bold text-slate-950 break-words">
                    {ev.name}{' '}
                  </h2>

                  <p className="text-sm text-slate-600 break-words">
                    {ev.venue} • {formatFullDateTime(ev.startsAt)} •{' '}
                    <strong className="text-slate-950">
                      {formatCurrency(ev.ticketPrice, ev.currency || 'INR')}
                    </strong>
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <button
                    type="button"
                    onClick={() => setAllocateTarget(ev)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-slate-900 bg-indigo-50 text-indigo-900 text-xs font-bold hover:bg-indigo-100 cursor-pointer"
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>Assign Venue</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(ev)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-slate-900 bg-white text-slate-900 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSeatsInput('25');
                      setSeatsError(null);
                      setAddSeatsTarget(ev);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-slate-900 bg-emerald-100 text-emerald-950 text-xs font-bold hover:bg-emerald-200 cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>+ Add Seats</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleQuickAddSeats(ev, 10)}
                    title="Quickly add 10 seats"
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-xs font-bold hover:brightness-95 cursor-pointer"
                  >
                    <span>+10 Quick</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteTarget(ev);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-2 border-slate-900 bg-rose-50 text-rose-800 text-xs font-bold hover:bg-rose-600 hover:text-white cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </article>
                ))}
              </div>
            )}
          </div>
        )}
          </>
        )}
      </main>

      {allocateTarget && token && (
        <AllocateSeatsModal
          token={token}
          event={allocateTarget}
          onAllocated={(count) => {
            onNotify('success', `Allocated ${count} venue seats to "${allocateTarget.name}".`);
            setAllocateTarget(null);
            void refetch();
          }}
          onClose={() => setAllocateTarget(null)}
        />
      )}

      {/* Create / Edit Event Modal */}
      {formModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-form-title"
            className="w-full max-w-lg bg-white border-2 border-slate-900 rounded-2xl p-6 shadow-[8px_8px_0px_#0f172a] max-h-[90vh] overflow-y-auto animate-modal-pop"
          >
            <div className="flex items-center justify-between gap-2 mb-5">
              <h2 id="event-form-title" className="font-display text-2xl font-bold text-slate-950">
                {editingEvent ? 'Edit Event' : 'Create Event'}
              </h2>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                aria-label="Close event form"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form noValidate onSubmit={handleSaveEvent} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-event-code"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Event Code
                  </label>
                  <input
                    id="admin-event-code"
                    type="text"
                    placeholder="TKT-2026-01"
                    value={form.eventCode}
                    onChange={(e) => setForm((p) => ({ ...p, eventCode: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-event-category"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Category
                  </label>
                  <input
                    id="admin-event-category"
                    type="text"
                    list="admin-category-list"
                    placeholder="Music, Conference..."
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <datalist id="admin-category-list">
                    {QUICK_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-event-name"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  Event Name
                </label>
                <input
                  id="admin-event-name"
                  type="text"
                  placeholder="Midnight Synthwave Live"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-event-venue"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  Venue
                </label>
                <input
                  id="admin-event-venue"
                  type="text"
                  placeholder="Neon Echo Arena"
                  value={form.venue}
                  onChange={(e) => setForm((p) => ({ ...p, venue: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-event-date"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  Start Date &amp; Time
                </label>
                <input
                  id="admin-event-date"
                  type="datetime-local"
                  value={form.startsAt}
                  onChange={(e) => setForm((p) => ({ ...p, startsAt: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-event-price"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Ticket Price ({editingEvent?.currency || 'INR'})
                  </label>
                  <input
                    id="admin-event-price"
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.ticketPrice}
                    onChange={(e) => setForm((p) => ({ ...p, ticketPrice: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-event-seats"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Seats Available
                  </label>
                  <input
                    id="admin-event-seats"
                    type="number"
                    min={0}
                    step={1}
                    value={form.seatsAvailable}
                    onChange={(e) => setForm((p) => ({ ...p, seatsAvailable: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label
                    htmlFor="admin-event-status"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Event Status
                  </label>
                  <select
                    id="admin-event-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, status: e.target.value as EventLifecycleStatus }))
                    }
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="admin-event-description"
                    className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Description
                  </label>
                  <input
                    id="admin-event-description"
                    type="text"
                    placeholder="Short description..."
                    value={form.description}
                    onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border-2 border-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-300 text-sm font-semibold text-rose-800"
                >
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="px-4 py-2 rounded-xl border-2 border-slate-300 bg-white text-slate-800 text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-5 py-2 rounded-xl border-2 border-slate-900 bg-blue-600 text-white text-sm font-bold shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700 cursor-pointer disabled:opacity-50"
                >
                  {formSubmitting ? 'Saving...' : editingEvent ? 'Save Changes' : 'Create Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Seats Modal */}
      {addSeatsTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-seats-title"
            className="w-full max-w-sm bg-white border-2 border-slate-900 rounded-2xl p-6 shadow-[8px_8px_0px_#0f172a] animate-modal-pop"
          >
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 id="add-seats-title" className="font-display text-xl font-bold text-slate-950">
                Add Seats
              </h2>
              <button
                type="button"
                onClick={() => setAddSeatsTarget(null)}
                aria-label="Close"
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-sm text-slate-600 mb-4">
              {addSeatsTarget.name} currently has{' '}
              <strong className="text-slate-950">{addSeatsTarget.seatsAvailable}</strong> seats.
            </p>

            <form noValidate onSubmit={handleAddSeatsSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="additional-seats-input"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                >
                  Additional Seats
                </label>
                <input
                  id="additional-seats-input"
                  type="number"
                  min={1}
                  step={1}
                  value={seatsInput}
                  onChange={(e) => setSeatsInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-900 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {seatsError && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-300 text-sm font-semibold text-rose-800"
                >
                  {seatsError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setAddSeatsTarget(null)}
                  className="px-4 py-2 rounded-xl border-2 border-slate-300 bg-white text-sm font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={seatsSubmitting}
                  className="px-4 py-2 rounded-xl border-2 border-slate-900 bg-emerald-600 text-white text-sm font-bold shadow-[2px_2px_0px_#0f172a] hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                >
                  {seatsSubmitting ? 'Adding...' : 'Add Seats'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete event?"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.name}" (${deleteTarget.eventCode})? Events with existing bookings cannot be deleted.`
            : ''
        }
        confirmLabel="Confirm Delete"
        cancelLabel="Cancel"
        loading={deleting}
        error={deleteError}
        onConfirm={handleConfirmDelete}
        onClose={() => {
          setDeleteError(null);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
