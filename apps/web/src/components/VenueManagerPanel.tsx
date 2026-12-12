import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Accessibility, Building2, Grid3X3, Layers, Plus } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import type { VenueDto, VenueLayoutDto } from '../types/api';

interface VenueManagerPanelProps {
  token: string;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function VenueManagerPanel({ token, onNotify }: VenueManagerPanelProps) {
  const [venues, setVenues] = useState<VenueDto[]>([]);
  const [loadingVenues, setLoadingVenues] = useState(true);
  const [selectedVenueId, setSelectedVenueId] = useState<string>('');
  const [layout, setLayout] = useState<VenueLayoutDto | null>(null);
  const [loadingLayout, setLoadingLayout] = useState(false);

  // Create venue form
  const [venueName, setVenueName] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [venueCity, setVenueCity] = useState('');
  const [venueState, setVenueState] = useState('');
  const [venueCountry, setVenueCountry] = useState('India');
  const [venueTimezone, setVenueTimezone] = useState('Asia/Kolkata');
  const [creatingVenue, setCreatingVenue] = useState(false);

  // Create section form
  const [sectionName, setSectionName] = useState('');
  const [sectionDesc, setSectionDesc] = useState('');
  const [sectionOrder, setSectionOrder] = useState('1');
  const [creatingSection, setCreatingSection] = useState(false);

  // Bulk seats form
  const [bulkSectionId, setBulkSectionId] = useState('');
  const [bulkRows, setBulkRows] = useState('A, B');
  const [bulkSeatsPerRow, setBulkSeatsPerRow] = useState('8');
  const [bulkSeatType, setBulkSeatType] = useState('standard');
  const [bulkAccessibleRows, setBulkAccessibleRows] = useState('');
  const [creatingSeats, setCreatingSeats] = useState(false);

  const loadVenues = useCallback(async () => {
    setLoadingVenues(true);
    try {
      const res = await apiClient.listVenues(token);
      setVenues(res.venues);
      setSelectedVenueId((prev) => prev || res.venues[0]?.id || '');
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Failed to load venues.',
      );
    } finally {
      setLoadingVenues(false);
    }
  }, [token, onNotify]);

  const loadLayout = useCallback(
    async (venueId: string) => {
      if (!venueId) {
        setLayout(null);
        return;
      }
      setLoadingLayout(true);
      try {
        const res = await apiClient.getVenueLayout(token, venueId);
        setLayout(res);
        if (res.sections.length > 0) {
          setBulkSectionId((prev) =>
            res.sections.some((s) => s.id === prev) ? prev : res.sections[0].id,
          );
        } else {
          setBulkSectionId('');
        }
      } catch (err) {
        onNotify(
          'error',
          err instanceof ApiClientError ? err.message : 'Failed to load venue layout.',
        );
      } finally {
        setLoadingLayout(false);
      }
    },
    [token, onNotify],
  );

  useEffect(() => {
    void loadVenues();
  }, [loadVenues]);

  useEffect(() => {
    if (selectedVenueId) {
      void loadLayout(selectedVenueId);
    }
  }, [selectedVenueId, loadLayout]);

  const handleCreateVenue = async (e: FormEvent) => {
    e.preventDefault();
    if (!venueName.trim() || !venueAddress.trim() || !venueCity.trim()) {
      onNotify('error', 'Venue name, address, and city are required.');
      return;
    }
    setCreatingVenue(true);
    try {
      const res = await apiClient.createVenue(token, {
        name: venueName.trim(),
        address: venueAddress.trim(),
        city: venueCity.trim(),
        state: venueState.trim() || 'MH',
        country: venueCountry.trim() || 'India',
        timezone: venueTimezone.trim() || 'Asia/Kolkata',
      });
      setVenues((prev) => [res.venue, ...prev]);
      setSelectedVenueId(res.venue.id);
      setVenueName('');
      setVenueAddress('');
      setVenueCity('');
      setVenueState('');
      onNotify('success', `Created venue "${res.venue.name}".`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Unable to create venue.',
      );
    } finally {
      setCreatingVenue(false);
    }
  };

  const handleCreateSection = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVenueId || !sectionName.trim()) return;
    setCreatingSection(true);
    try {
      await apiClient.createVenueSection(token, selectedVenueId, {
        name: sectionName.trim(),
        description: sectionDesc.trim() || undefined,
        sortOrder: Number.parseInt(sectionOrder, 10) || 1,
      });
      setSectionName('');
      setSectionDesc('');
      onNotify('success', `Added section "${sectionName.trim()}".`);
      await loadLayout(selectedVenueId);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Unable to create section.',
      );
    } finally {
      setCreatingSection(false);
    }
  };

  const handleBulkCreateSeats = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedVenueId || !bulkSectionId) return;
    const rows = bulkRows
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);
    const seatsPerRow = Number.parseInt(bulkSeatsPerRow, 10);
    if (rows.length === 0 || !Number.isInteger(seatsPerRow) || seatsPerRow < 1) {
      onNotify('error', 'Provide valid row labels and seats per row.');
      return;
    }
    const accessibleRows = bulkAccessibleRows
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);

    setCreatingSeats(true);
    try {
      const res = await apiClient.bulkCreateVenueSeats(token, selectedVenueId, {
        sectionId: bulkSectionId,
        rows,
        seatsPerRow,
        seatType: bulkSeatType.trim() || 'standard',
        ...(accessibleRows.length > 0 ? { accessibleRows } : {}),
      });
      onNotify('success', `Generated ${res.createdCount} seat(s).`);
      await loadLayout(selectedVenueId);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Unable to generate seats.',
      );
    } finally {
      setCreatingSeats(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Venue List + Create Venue */}
      <div className="lg:col-span-4 space-y-5">
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-indigo-600" />
            <h2 className="font-display text-lg font-bold text-slate-950">Venues</h2>
          </div>

          {loadingVenues ? (
            <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
          ) : venues.length === 0 ? (
            <p className="text-sm text-slate-500">No venues created yet.</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {venues.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVenueId(v.id)}
                  className={`w-full text-left p-3 rounded-xl border-2 transition-colors cursor-pointer ${
                    selectedVenueId === v.id
                      ? 'bg-slate-950 text-white border-slate-950'
                      : 'bg-[#FAF9F6] text-slate-900 border-slate-200 hover:border-slate-900'
                  }`}
                >
                  <div className="font-bold text-sm">{v.name}</div>
                  <div
                    className={`text-xs mt-0.5 ${
                      selectedVenueId === v.id ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {v.city}, {v.state}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <form
          onSubmit={handleCreateVenue}
          className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-3"
        >
          <h3 className="font-display text-base font-bold text-slate-950">Create New Venue</h3>
          <input
            type="text"
            placeholder="Venue name (e.g. Royal Opera House)"
            value={venueName}
            onChange={(e) => setVenueName(e.target.value)}
            required
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <input
            type="text"
            placeholder="Street address"
            value={venueAddress}
            onChange={(e) => setVenueAddress(e.target.value)}
            required
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="City"
              value={venueCity}
              onChange={(e) => setVenueCity(e.target.value)}
              required
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              type="text"
              placeholder="State"
              value={venueState}
              onChange={(e) => setVenueState(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Country"
              value={venueCountry}
              onChange={(e) => setVenueCountry(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <input
              type="text"
              placeholder="Timezone"
              value={venueTimezone}
              onChange={(e) => setVenueTimezone(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={creatingVenue}
            className="w-full py-2 px-4 rounded-xl border-2 border-slate-900 bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {creatingVenue ? 'Creating...' : 'Create Venue'}
          </button>
        </form>
      </div>

      {/* Right: Sections + Bulk Seat Generator + Layout Preview */}
      <div className="lg:col-span-8 space-y-5">
        {!layout ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-8 text-center text-slate-600">
            {loadingLayout ? 'Loading venue layout...' : 'Select or create a venue to configure sections and seats.'}
          </div>
        ) : (
          <>
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a]">
              <h2 className="font-display text-2xl font-bold text-slate-950">
                {layout.venue.name}
              </h2>
              <p className="text-sm text-slate-600">
                {layout.venue.address}, {layout.venue.city}, {layout.venue.state} (
                {layout.venue.timezone})
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Add Section */}
              <form
                onSubmit={handleCreateSection}
                className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Add Venue Section
                  </h3>
                </div>
                <input
                  type="text"
                  placeholder="Section name (e.g. VIP, Gold)"
                  value={sectionName}
                  onChange={(e) => setSectionName(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Description"
                    value={sectionDesc}
                    onChange={(e) => setSectionDesc(e.target.value)}
                    className="col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <input
                    type="number"
                    min="0"
                    placeholder="Order"
                    value={sectionOrder}
                    onChange={(e) => setSectionOrder(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingSection}
                  className="w-full py-2 px-4 rounded-xl border-2 border-slate-900 bg-[#FFE600] text-slate-950 text-sm font-bold hover:brightness-95 cursor-pointer disabled:opacity-50"
                >
                  {creatingSection ? 'Adding...' : 'Add Section'}
                </button>
              </form>

              {/* Bulk Seat Generator */}
              <form
                onSubmit={handleBulkCreateSeats}
                className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-3"
              >
                <div className="flex items-center gap-2">
                  <Grid3X3 className="w-4 h-4 text-indigo-600" />
                  <h3 className="font-display text-base font-bold text-slate-950">
                    Bulk Generate Seats
                  </h3>
                </div>
                <select
                  aria-label="Target section"
                  value={bulkSectionId}
                  onChange={(e) => setBulkSectionId(e.target.value)}
                  disabled={layout.sections.length === 0}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {layout.sections.length === 0 ? (
                    <option value="">Create a section first</option>
                  ) : (
                    layout.sections.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.seats.length} seats)
                      </option>
                    ))
                  )}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Rows (e.g. A, B, C)"
                    value={bulkRows}
                    onChange={(e) => setBulkRows(e.target.value)}
                    required
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <input
                    type="number"
                    min="1"
                    max="100"
                    placeholder="Seats/row"
                    value={bulkSeatsPerRow}
                    onChange={(e) => setBulkSeatsPerRow(e.target.value)}
                    required
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Seat type (standard/vip)"
                    value={bulkSeatType}
                    onChange={(e) => setBulkSeatType(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Accessible rows (e.g. A)"
                    value={bulkAccessibleRows}
                    onChange={(e) => setBulkAccessibleRows(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingSeats || !bulkSectionId}
                  className="w-full py-2 px-4 rounded-xl border-2 border-slate-900 bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {creatingSeats ? 'Generating...' : 'Generate Seats'}
                </button>
              </form>
            </div>

            {/* Layout Preview */}
            <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 shadow-[4px_4px_0px_#0f172a] space-y-4">
              <h3 className="font-display text-lg font-bold text-slate-950">
                Seating Layout Preview
              </h3>
              {layout.sections.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No sections yet. Add a section above to start generating seats.
                </p>
              ) : (
                <div className="space-y-4">
                  {layout.sections.map((section) => (
                    <div
                      key={section.id}
                      className="p-4 rounded-xl border border-slate-200 bg-[#FAF9F6] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display font-bold text-slate-950">
                          {section.name}
                        </span>
                        <span className="font-mono-code text-xs font-bold text-slate-600">
                          {section.seats.length} seats
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {section.seats.map((seat) => (
                          <span
                            key={seat.id}
                            className={`px-2 py-0.5 rounded border text-[11px] font-mono-code font-bold inline-flex items-center gap-0.5 ${
                              seat.isAccessible
                                ? 'bg-teal-50 border-teal-600 text-teal-900'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            {seat.isAccessible && <Accessibility className="w-3 h-3" />}
                            {seat.seatLabel}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
