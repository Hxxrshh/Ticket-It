import { useEffect, useState, type FormEvent } from 'react';
import { Grid3X3, X } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import type { EventDto, VenueDto, VenueLayoutDto } from '../types/api';

interface AllocateSeatsModalProps {
  token: string;
  event: EventDto;
  onAllocated: (allocatedCount: number) => void;
  onClose: () => void;
}

export function AllocateSeatsModal({
  token,
  event,
  onAllocated,
  onClose,
}: AllocateSeatsModalProps) {
  const [venues, setVenues] = useState<VenueDto[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState(event.venueId ?? '');
  const [layout, setLayout] = useState<VenueLayoutDto | null>(null);
  const [sectionPrices, setSectionPrices] = useState<Record<string, string>>({});
  const [currency, setCurrency] = useState(event.currency || 'INR');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .listVenues(token)
      .then((res) => {
        if (!active) return;
        setVenues(res.venues);
        if (!selectedVenueId && res.venues.length > 0) {
          setSelectedVenueId(res.venues[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to load venues.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, selectedVenueId]);

  useEffect(() => {
    if (!selectedVenueId) {
      setLayout(null);
      return;
    }
    let active = true;
    apiClient
      .getVenueLayout(token, selectedVenueId)
      .then((res) => {
        if (!active) return;
        setLayout(res);
        setSectionPrices((prev) => {
          const next: Record<string, string> = {};
          for (const sec of res.sections) {
            next[sec.id] = prev[sec.id] ?? String(event.ticketPrice || 1000);
          }
          return next;
        });
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiClientError ? err.message : 'Failed to load venue layout.');
      });
    return () => {
      active = false;
    };
  }, [token, selectedVenueId, event.ticketPrice]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVenueId || !layout || layout.sections.length === 0) {
      setError('Select a venue with configured sections and seats.');
      return;
    }

    const payloadPrices = layout.sections.map((sec) => ({
      sectionId: sec.id,
      price: Number(sectionPrices[sec.id] ?? 0),
    }));

    if (payloadPrices.some((p) => !Number.isFinite(p.price) || p.price < 0)) {
      setError('All section prices must be valid non-negative numbers.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.allocateEventSeats(token, event.id, {
        venueId: selectedVenueId,
        currency: currency.trim() || 'INR',
        sectionPrices: payloadPrices,
      });
      onAllocated(res.allocatedCount);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to allocate seats.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="allocate-seats-title"
        className="w-full max-w-lg bg-white border-2 border-slate-900 rounded-2xl shadow-[8px_8px_0px_#0f172a] overflow-hidden"
      >
        <div className="p-5 bg-[#FFE600] border-b-2 border-slate-900 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-5 h-5 text-slate-950" />
            <h2 id="allocate-seats-title" className="font-display text-xl font-bold text-slate-950">
              Allocate Venue Seats
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close venue assignment modal"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-black/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="text-sm text-slate-700">
            Event: <strong className="text-slate-950">{event.name}</strong> ({event.eventCode})
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-900">
              {error}
            </div>
          )}

          {loading ? (
            <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
          ) : venues.length === 0 ? (
            <p className="text-sm text-slate-600">
              No venues found. Create a venue in the &ldquo;Venues & Seat Maps&rdquo; tab first.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Venue</label>
                  <select
                    aria-label="Select venue"
                    value={selectedVenueId}
                    onChange={(e) => setSelectedVenueId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    {venues.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.city})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Currency</label>
                  <input
                    type="text"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {layout && (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Section Pricing
                  </div>
                  {layout.sections.length === 0 ? (
                    <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                      This venue has no sections yet. Add sections and generate seats first.
                    </p>
                  ) : (
                    layout.sections.map((sec) => (
                      <div
                        key={sec.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-slate-200 bg-[#FAF9F6]"
                      >
                        <div>
                          <div className="font-bold text-sm text-slate-900">{sec.name}</div>
                          <div className="text-xs text-slate-500">{sec.seats.length} seats</div>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Price for ${sec.name}`}
                          value={sectionPrices[sec.id] ?? ''}
                          onChange={(e) =>
                            setSectionPrices((prev) => ({ ...prev, [sec.id]: e.target.value }))
                          }
                          className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm font-mono-code text-right"
                        />
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border-2 border-slate-300 text-sm font-bold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !layout || layout.sections.length === 0}
              className="px-4 py-2 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Allocating...' : 'Allocate Seats'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
