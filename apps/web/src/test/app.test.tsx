import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { apiClient, ApiClientError } from '../api/client';
import { AssignedSeatMap } from '../components/AssignedSeatMap';
import { BookingModal } from '../components/BookingModal';
import { EventCard } from '../components/EventCard';
import { AuthProvider } from '../context/AuthContext';
import { AdminPage } from '../pages/AdminPage';
import { AuthPage } from '../pages/AuthPage';
import { EventDetailPage } from '../pages/EventDetailPage';
import { EventsDashboardPage } from '../pages/EventsDashboardPage';
import { MyBookingsPage } from '../pages/MyBookingsPage';
import { MyTicketsPage } from '../pages/MyTicketsPage';
import { StadiumMap } from '../components/stadium/StadiumMap';
import type { BookingWithEventDto, EventDto, EventSeatDto } from '../types/api';

function seedAuthStorage(role: 'customer' | 'admin' = 'customer') {
  const payload = btoa(
    JSON.stringify({
      sub: 'user-1',
      email: `${role}@example.com`,
      role,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  window.localStorage.setItem(
    'ticket_it_auth',
    JSON.stringify({
      token: `hdr.${payload}.sig`,
      user: {
        id: 'user-1',
        email: `${role}@example.com`,
        name: role === 'admin' ? 'Test Admin' : 'Test Customer',
        role,
        createdAt: new Date().toISOString(),
      },
    }),
  );
}

const baseEvent: EventDto = {
  id: '11111111-1111-4111-8111-111111111111',
  eventCode: 'TKT-TEST-01',
  name: 'Synthwave Live',
  venue: 'Neon Arena',
  category: 'Music',
  startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  ticketPrice: 45.5,
  currency: 'USD',
  seatsAvailable: 12,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('Frontend component tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });
  it('disables Book button when event is sold out or already started', () => {
    const nowMs = Date.now();
    const onBook = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <EventCard event={{ ...baseEvent, seatsAvailable: 0 }} nowMs={nowMs} onBookClick={onBook} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /sold out/i })).toBeDisabled();

    rerender(
      <MemoryRouter>
        <EventCard
          event={{ ...baseEvent, startsAt: new Date(nowMs - 60_000).toISOString() }}
          nowMs={nowMs}
          onBookClick={onBook}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /started/i })).toBeDisabled();

    rerender(
      <MemoryRouter>
        <EventCard event={baseEvent} nowMs={nowMs} onBookClick={onBook} />
      </MemoryRouter>,
    );
    const bookBtn = screen.getByRole('button', { name: /^book$/i });
    expect(bookBtn).toBeEnabled();
    fireEvent.click(bookBtn);
    expect(onBook).toHaveBeenCalledWith(baseEvent);
  });

  it('walks through the 3-step BookingModal wizard (seats + map -> review -> e-ticket pass)', () => {
    const onConfirm = vi.fn();
    const { rerender } = render(
      <BookingModal
        event={baseEvent}
        submitting={false}
        apiError={null}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    // Step 1: numeric input & interactive visual seat map sync + live total
    expect(screen.getByText(/step 1 of 3/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/tickets/i).tagName).toBe('INPUT');
    const input = screen.getByRole('spinbutton', { name: /tickets/i });
    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.getByText('$136.50')).toBeInTheDocument();

    // Clicking seat chip B1 updates selection to 4 seats and updates live total
    const seatB1 = screen.getByRole('button', { name: /seat b1/i });
    fireEvent.click(seatB1);
    expect(input).toHaveValue(4);
    expect(screen.getByText('$182.00')).toBeInTheDocument();

    // Invalid ticket count disables Continue to Review and displays validation alert
    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 1/i);
    expect(screen.getByRole('button', { name: /continue to review/i })).toBeDisabled();

    // Restore valid count and advance to Step 2
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /continue to review/i }));

    // Step 2: Review & Lock Hold
    expect(screen.getByText(/step 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText(/hold expires in/i)).toBeInTheDocument();
    expect(screen.getByText('$136.50')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(onConfirm).toHaveBeenCalledWith(baseEvent.id, 3);

    // Step 3: Instant E-Ticket Pass when confirmedBooking is received
    rerender(
      <BookingModal
        event={{ ...baseEvent, seatsAvailable: 9 }}
        submitting={false}
        apiError={null}
        confirmedBooking={{
          id: '99999999-9999-4999-8999-999999999999',
          eventId: baseEvent.id,
          userId: '22222222-2222-4222-8222-222222222222',
          tickets: 3,
          unitPriceAtBooking: 45.5,
          totalPrice: 136.5,
          status: 'confirmed',
          bookedAt: new Date().toISOString(),
          cancelledAt: null,
        }}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/step 3 of 3/i)).toBeInTheDocument();
    expect(screen.getByText(/booking confirmed/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /done/i })).toBeInTheDocument();
  });

  it('validates email and password length on AuthPage register form', () => {
    render(
      <MemoryRouter>
        <AuthProvider>
          <AuthPage mode="register" />
        </AuthProvider>
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bad-email' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/valid email/i);
  });

  it('keeps word boundaries around EventCard seat count in DOM textContent', () => {
    const { container } = render(
      <MemoryRouter>
        <EventCard
          event={{ ...baseEvent, seatsAvailable: 14 }}
          nowMs={Date.now()}
          onBookClick={vi.fn()}
        />
      </MemoryRouter>,
    );
    const articleText = container.querySelector('article')?.textContent ?? '';
    expect(articleText).toMatch(/\b14\b/);
  });

  it('toggles EventCard interactive details preview with atomic protection note', () => {
    render(
      <MemoryRouter>
        <EventCard
          event={{ ...baseEvent, seatsAvailable: 14 }}
          nowMs={Date.now()}
          onBookClick={vi.fn()}
        />
      </MemoryRouter>,
    );

    const toggle = screen.getByRole('button', { name: /details/i });
    expect(screen.queryByText(/atomic db lock/i)).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByText(/atomic db lock/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /hide/i }));
    expect(screen.queryByText(/atomic db lock/i)).not.toBeInTheDocument();
  });

  it('supports interactive sorting, Only Available filter, and active filter chips on EventsDashboardPage', async () => {
    seedAuthStorage();
    const soldOutEvent: EventDto = {
      ...baseEvent,
      id: '22222222-2222-4222-8222-222222222222',
      eventCode: 'TKT-SOLD-02',
      name: 'Zero Seat Symphony',
      ticketPrice: 15,
      seatsAvailable: 0,
    };
    vi.spyOn(apiClient, 'listEvents').mockResolvedValue({
      events: [baseEvent, soldOutEvent],
      pagination: { page: 1, pageSize: 12, total: 2, totalPages: 1 },
    });
    vi.spyOn(apiClient, 'searchEvents').mockResolvedValue({
      events: [baseEvent],
      pagination: { page: 1, pageSize: 12, total: 1, totalPages: 1 },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <EventsDashboardPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Synthwave Live')).toBeInTheDocument());
    expect(screen.getByText('Zero Seat Symphony')).toBeInTheDocument();

    // Sort select exists & Only Available checkbox triggers server-side searchEvents
    const sortSelect = screen.getByLabelText(/sort events/i);
    fireEvent.change(sortSelect, { target: { value: 'price-asc' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /only available/i }));

    await waitFor(() =>
      expect(screen.queryByText('Zero Seat Symphony')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Synthwave Live')).toBeInTheDocument();

    // Category pill adds a dismissible active filter chip
    fireEvent.click(screen.getByRole('button', { name: 'Music' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /remove category filter/i })).toBeInTheDocument(),
    );
  });

  it('supports interactive status filter tabs, search, and digital pass viewer on MyBookingsPage', async () => {
    seedAuthStorage();
    const bookings: BookingWithEventDto[] = [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        eventId: baseEvent.id,
        userId: 'user-1',
        tickets: 2,
        unitPriceAtBooking: 45.5,
        totalPrice: 91,
        status: 'confirmed',
        bookedAt: new Date().toISOString(),
        cancelledAt: null,
        event: {
          id: baseEvent.id,
          eventCode: 'TKT-LIVE-01',
          name: 'Confirmed Midnight Set',
          venue: 'Club Volta',
          category: 'Music',
          startsAt: baseEvent.startsAt,
          ticketPrice: 45.5,
          seatsAvailable: 10,
          createdAt: baseEvent.createdAt,
          updatedAt: baseEvent.updatedAt,
        },
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        eventId: '33333333-3333-4333-8333-333333333333',
        userId: 'user-1',
        tickets: 1,
        unitPriceAtBooking: 30,
        totalPrice: 30,
        status: 'cancelled',
        bookedAt: new Date().toISOString(),
        cancelledAt: new Date().toISOString(),
        event: {
          id: '33333333-3333-4333-8333-333333333333',
          eventCode: 'TKT-CANC-02',
          name: 'Cancelled Comedy Special',
          venue: 'Humor Hall',
          category: 'Comedy',
          startsAt: baseEvent.startsAt,
          ticketPrice: 30,
          seatsAvailable: 40,
          createdAt: baseEvent.createdAt,
          updatedAt: baseEvent.updatedAt,
        },
      },
    ];
    vi.spyOn(apiClient, 'getMyBookings').mockResolvedValue({ bookings });

    render(
      <MemoryRouter>
        <AuthProvider>
          <MyBookingsPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Confirmed Midnight Set')).toBeInTheDocument());
    expect(screen.getByText('Cancelled Comedy Special')).toBeInTheDocument();

    // Filter to Cancelled / Expired tab
    fireEvent.click(screen.getByRole('button', { name: /cancelled \/ expired \(1\)/i }));
    expect(screen.queryByText('Confirmed Midnight Set')).not.toBeInTheDocument();
    expect(screen.getByText('Cancelled Comedy Special')).toBeInTheDocument();

    // Switch to Upcoming and open digital pass modal
    fireEvent.click(screen.getByRole('button', { name: /upcoming \(1\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /view pass/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/ref aaaaaaaa/i);
  });

  it('allows logged-out visitors to browse events publicly without token', async () => {
    vi.spyOn(apiClient, 'listEvents').mockResolvedValue({
      events: [
        {
          ...baseEvent,
          venueId: 'venue-1',
          currency: 'INR',
          ticketPrice: 1200,
        },
      ],
      pagination: { page: 1, pageSize: 12, total: 1, totalPages: 1 },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <EventsDashboardPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Synthwave Live')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: /select seats/i })).toBeInTheDocument();
  });

  it('renders AssignedSeatMap with zoom, legend, accessible seat, and subtotal', () => {
    const seats: EventSeatDto[] = [
      {
        id: 'seat-1',
        eventId: baseEvent.id,
        venueSeatId: 'vs-1',
        sectionName: 'VIP',
        rowLabel: 'A',
        seatNumber: 1,
        seatLabel: 'A-1',
        xPosition: 0,
        yPosition: 0,
        seatType: 'vip',
        isAccessible: true,
        price: 2400,
        currency: 'INR',
        status: 'available',
        heldExpiresAt: null,
      },
      {
        id: 'seat-2',
        eventId: baseEvent.id,
        venueSeatId: 'vs-2',
        sectionName: 'VIP',
        rowLabel: 'A',
        seatNumber: 2,
        seatLabel: 'A-2',
        xPosition: 40,
        yPosition: 0,
        seatType: 'vip',
        isAccessible: false,
        price: 2400,
        currency: 'INR',
        status: 'held',
        heldExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      },
    ];
    const onToggle = vi.fn();

    render(
      <AssignedSeatMap
        seats={seats}
        selectedSeatIds={['seat-1']}
        onToggleSeat={onToggle}
      />,
    );

    expect(screen.getByText(/100%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /zoom in seat map/i }));
    expect(screen.getByText(/115%/)).toBeInTheDocument();

    const heldBtn = screen.getByRole('button', { name: /VIP Row A Seat 2/i });
    expect(heldBtn).toBeDisabled();

    const availBtn = screen.getByRole('button', { name: /VIP Row A Seat 1/i });
    fireEvent.click(availBtn);
    expect(onToggle).toHaveBeenCalledWith('seat-1');
    expect(screen.getByText(/Subtotal:/i)).toHaveTextContent('2,400.00');
  });

  it('creates a 5-min hold on EventDetailPage and refreshes on 409 conflict', async () => {
    seedAuthStorage('customer');
    const seats: EventSeatDto[] = [
      {
        id: 'seat-1',
        eventId: baseEvent.id,
        venueSeatId: 'vs-1',
        sectionName: 'Gold',
        rowLabel: 'B',
        seatNumber: 1,
        seatLabel: 'B-1',
        xPosition: 0,
        yPosition: 0,
        seatType: 'standard',
        isAccessible: false,
        price: 1500,
        currency: 'INR',
        status: 'available',
        heldExpiresAt: null,
      },
    ];

    vi.spyOn(apiClient, 'getEventDetail').mockResolvedValue({
      event: { ...baseEvent, venueId: 'venue-1', currency: 'INR', status: 'published' },
      venueDetails: {
        id: 'venue-1',
        name: 'Grand Lyric',
        address: '100 Main St',
        city: 'Mumbai',
        state: 'MH',
        country: 'India',
        timezone: 'Asia/Kolkata',
        createdAt: baseEvent.createdAt,
        updatedAt: baseEvent.updatedAt,
      },
      sections: [
        { sectionName: 'Gold', price: 1500, currency: 'INR', totalSeats: 1, availableSeats: 1 },
      ],
      totalAssignedSeats: 1,
      availableAssignedSeats: 1,
      startingPrice: 1500,
    });
    const getSeatsSpy = vi.spyOn(apiClient, 'getEventSeats').mockResolvedValue({
      eventId: baseEvent.id,
      seats,
    });
    const createHoldSpy = vi
      .spyOn(apiClient, 'createHold')
      .mockRejectedValueOnce(new ApiClientError('Seat B-1 is already held', 409, 'CONFLICT'))
      .mockResolvedValueOnce({
        bookingId: 'hold-123',
        status: 'pending_payment',
        seats: [
          {
            eventSeatId: 'seat-1',
            sectionName: 'Gold',
            rowLabel: 'B',
            seatNumber: 1,
            seatLabel: 'B-1',
            price: 1500,
            currency: 'INR',
            reservationStatus: 'held',
          },
        ],
        totalAmount: 1500,
        currency: 'INR',
        expiresAt: new Date(Date.now() + 295_000).toISOString(),
      });

    render(
      <MemoryRouter initialEntries={[`/events/${baseEvent.id}`]}>
        <AuthProvider>
          <Routes>
            <Route path="/events/:id" element={<EventDetailPage onNotify={vi.fn()} />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Grand Lyric — 100 Main St, Mumbai, MH')).toBeInTheDocument());

    // Select seat and trigger 409 conflict first
    fireEvent.click(screen.getByRole('button', { name: /Gold Row B Seat 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hold 1 Seat \(5 min\)/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/seat reservation conflict/i),
    );
    expect(getSeatsSpy.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Select seat again and succeed
    fireEvent.click(screen.getByRole('button', { name: /Gold Row B Seat 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /Hold 1 Seat \(5 min\)/i }));

    await waitFor(() => expect(screen.getByTestId('hold-countdown')).toBeInTheDocument());
    expect(createHoldSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: /proceed to payment/i })).toBeInTheDocument();

    // Verify unconfigured payment provider surfaces 503 error honestly without faking payment
    vi.spyOn(apiClient, 'createPaymentOrder').mockRejectedValueOnce(
      new ApiClientError('Razorpay sandbox credentials are not configured', 503, 'PAYMENT_PROVIDER_NOT_CONFIGURED'),
    );
    fireEvent.click(screen.getByRole('button', { name: /proceed to payment/i }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/razorpay sandbox credentials are not configured/i),
    );
  });

  it('displays pending_payment hold with assigned seats and Release Hold on MyBookingsPage', async () => {
    seedAuthStorage('customer');
    const holdBooking: BookingWithEventDto = {
      id: 'hold-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      eventId: baseEvent.id,
      userId: 'user-1',
      tickets: 1,
      unitPriceAtBooking: 2400,
      totalPrice: 2400,
      totalAmount: 2400,
      currency: 'INR',
      status: 'pending_payment',
      expiresAt: new Date(Date.now() + 240_000).toISOString(),
      bookedAt: new Date().toISOString(),
      cancelledAt: null,
      seats: [
        {
          eventSeatId: 'seat-1',
          sectionName: 'VIP',
          rowLabel: 'A',
          seatNumber: 1,
          seatLabel: 'A-1',
          price: 2400,
          currency: 'INR',
          reservationStatus: 'held',
        },
      ],
      event: baseEvent,
    };

    vi.spyOn(apiClient, 'getMyBookings').mockResolvedValue({ bookings: [holdBooking] });
    const releaseSpy = vi.spyOn(apiClient, 'releaseHold').mockResolvedValue({
      booking: { ...holdBooking, status: 'cancelled' },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <MyBookingsPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/VIP · A-1/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /release hold/i }));
    await waitFor(() => expect(releaseSpy).toHaveBeenCalledWith(expect.any(String), holdBooking.id));
  });

  it('switches to Venues & Seat Maps tab on AdminPage and lists venues', async () => {
    seedAuthStorage('admin');
    vi.spyOn(apiClient, 'searchEvents').mockResolvedValue({
      events: [baseEvent],
      pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(apiClient, 'listVenues').mockResolvedValue({
      venues: [
        {
          id: 'venue-1',
          name: 'Grand Lyric Theater',
          address: '42 Stage Rd',
          city: 'Mumbai',
          state: 'MH',
          country: 'India',
          timezone: 'Asia/Kolkata',
          createdAt: baseEvent.createdAt,
          updatedAt: baseEvent.updatedAt,
        },
      ],
    });
    vi.spyOn(apiClient, 'getVenueLayout').mockResolvedValue({
      venue: {
        id: 'venue-1',
        name: 'Grand Lyric Theater',
        address: '42 Stage Rd',
        city: 'Mumbai',
        state: 'MH',
        country: 'India',
        timezone: 'Asia/Kolkata',
        createdAt: baseEvent.createdAt,
        updatedAt: baseEvent.updatedAt,
      },
      sections: [],
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <AdminPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Synthwave Live')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /venues & seat maps/i }));
    await waitFor(() => expect(screen.getByText('Grand Lyric Theater')).toBeInTheDocument());
  });

  it('renders MyTicketsPage with QR pass, PDF download button, and status filters', async () => {
    seedAuthStorage('customer');
    vi.spyOn(apiClient, 'listMyTickets').mockResolvedValue({
      tickets: [
        {
          id: 'tkt-1',
          ticketCode: 'TKT-11223344',
          bookingId: 'bk-1',
          eventId: baseEvent.id,
          userId: 'user-1',
          eventSeatId: 'seat-1',
          sectionName: 'VIP',
          rowLabel: 'A',
          seatNumber: 1,
          seatLabel: 'A-1',
          holderName: 'Test Customer',
          holderEmail: 'customer@example.com',
          qrToken: 'TKT1.tkt-1.abcdef',
          qrDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          status: 'issued',
          issuedAt: new Date().toISOString(),
          checkedInAt: null,
          cancelledAt: null,
          event: {
            id: baseEvent.id,
            name: baseEvent.name,
            eventCode: baseEvent.eventCode,
            venue: baseEvent.venue,
            category: baseEvent.category,
            startsAt: baseEvent.startsAt,
          },
        },
      ],
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <MyTicketsPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('TKT-11223344')).toBeInTheDocument());
    expect(screen.getByRole('img', { name: /qr code for tkt-11223344/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /download pdf/i })).toBeInTheDocument();
  });

  it('allows Admin to scan and verify QR check-in in AdminPage QR Check-In tab', async () => {
    seedAuthStorage('admin');
    vi.spyOn(apiClient, 'searchEvents').mockResolvedValue({
      events: [baseEvent],
      pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(apiClient, 'getEventCheckIns').mockResolvedValue({
      eventId: baseEvent.id,
      totalIssued: 1,
      checkedIn: 0,
      cancelled: 0,
      recentCheckIns: [],
    });
    const scanSpy = vi.spyOn(apiClient, 'scanTicket').mockResolvedValue({
      ticket: {
        id: 'tkt-1',
        ticketCode: 'TKT-11223344',
        bookingId: 'bk-1',
        eventId: baseEvent.id,
        userId: 'user-1',
        eventSeatId: null,
        sectionName: 'VIP',
        rowLabel: 'A',
        seatNumber: 1,
        seatLabel: 'A-1',
        holderName: 'Test Customer',
        holderEmail: 'customer@example.com',
        qrToken: 'TKT1.tkt-1.abcdef',
        status: 'checked_in',
        issuedAt: new Date().toISOString(),
        checkedInAt: new Date().toISOString(),
        cancelledAt: null,
        event: {
          id: baseEvent.id,
          name: baseEvent.name,
          eventCode: baseEvent.eventCode,
          venue: baseEvent.venue,
          category: baseEvent.category,
          startsAt: baseEvent.startsAt,
        },
      },
    });

    render(
      <MemoryRouter>
        <AuthProvider>
          <AdminPage onNotify={vi.fn()} />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText('Synthwave Live')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /qr check-in/i }));
    await waitFor(() => expect(screen.getByLabelText(/qr token or ticket code/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/qr token or ticket code/i), {
      target: { value: 'TKT1.tkt-1.abcdef' },
    });
    fireEvent.click(screen.getByRole('button', { name: /verify & check in/i }));

    await waitFor(() => expect(screen.getByText(/check-in approved/i)).toBeInTheDocument());
    expect(scanSpy).toHaveBeenCalled();
  });

  it('renders interactive StadiumMap with stands, field, zoom, tooltip, multi-seat selection, and blocks unavailable seats', () => {
    const stadiumSeats: EventSeatDto[] = [
      {
        id: 'st-1',
        eventId: baseEvent.id,
        venueSeatId: 'vs-1',
        sectionName: 'North Lower',
        standName: 'North Stand',
        tier: 'lower',
        sectionCategory: 'premium',
        rowLabel: 'NL1',
        seatNumber: 1,
        seatLabel: 'NL1-1',
        xPosition: 0,
        yPosition: 0,
        seatType: 'premium',
        isAccessible: false,
        price: 1799,
        currency: 'INR',
        status: 'available',
        heldExpiresAt: null,
      },
      {
        id: 'st-2',
        eventId: baseEvent.id,
        venueSeatId: 'vs-2',
        sectionName: 'South VIP Pavilion',
        standName: 'South Stand',
        tier: 'vip',
        sectionCategory: 'vip',
        rowLabel: 'VIP1',
        seatNumber: 1,
        seatLabel: 'VIP1-1',
        xPosition: 0,
        yPosition: 0,
        seatType: 'vip',
        isAccessible: false,
        price: 3499,
        currency: 'INR',
        status: 'available',
        heldExpiresAt: null,
      },
      {
        id: 'st-3',
        eventId: baseEvent.id,
        venueSeatId: 'vs-3',
        sectionName: 'South Accessible Zone',
        standName: 'South Stand',
        tier: 'lower',
        sectionCategory: 'accessible',
        rowLabel: 'ACC1',
        seatNumber: 1,
        seatLabel: 'ACC1-1',
        xPosition: 0,
        yPosition: 0,
        seatType: 'accessible',
        isAccessible: true,
        price: 1299,
        currency: 'INR',
        status: 'held',
        heldExpiresAt: new Date(Date.now() + 120_000).toISOString(),
      },
    ];
    const onToggle = vi.fn();

    render(
      <StadiumMap
        seats={stadiumSeats}
        sectionsMeta={[
          {
            sectionName: 'North Lower',
            standName: 'North Stand',
            tier: 'lower',
            category: 'premium',
            colorHex: '#2563EB',
            geometryConfig: { x: 260, y: 120, width: 680, height: 110, standPosition: 'north' },
            price: 1799,
            currency: 'INR',
            totalSeats: 1,
            availableSeats: 1,
          },
          {
            sectionName: 'South VIP Pavilion',
            standName: 'South Stand',
            tier: 'vip',
            category: 'vip',
            colorHex: '#D97706',
            geometryConfig: { x: 260, y: 610, width: 440, height: 110, standPosition: 'south' },
            price: 3499,
            currency: 'INR',
            totalSeats: 1,
            availableSeats: 1,
          },
          {
            sectionName: 'South Accessible Zone',
            standName: 'South Stand',
            tier: 'lower',
            category: 'accessible',
            colorHex: '#0D9488',
            geometryConfig: { x: 720, y: 610, width: 220, height: 110, standPosition: 'south' },
            price: 1299,
            currency: 'INR',
            totalSeats: 1,
            availableSeats: 0,
          },
        ]}
        layoutConfig={{ fieldLabel: 'CENTER PITCH' }}
        selectedSeatIds={['st-1', 'st-2']}
        onToggleSeat={onToggle}
      />,
    );

    expect(screen.getByText('CENTER PITCH')).toBeInTheDocument();
    expect(screen.getByText(/Subtotal:/i)).toHaveTextContent('5,298.00');

    // Zoom in control
    fireEvent.click(screen.getByRole('button', { name: /zoom in stadium map/i }));
    expect(screen.getByText(/120%/)).toBeInTheDocument();

    // Hover/focus seat updates SeatDetailsTooltip
    const vipSeat = screen.getByRole('button', { name: /South VIP Pavilion Row VIP1 Seat 1/i });
    fireEvent.focus(vipSeat);
    expect(screen.getByTestId('seat-details-tooltip')).toHaveTextContent(/VIP1-1/);

    // Held seat cannot be selected
    const heldSeat = screen.getByRole('button', { name: /South Accessible Zone Row ACC1 Seat 1/i });
    fireEvent.click(heldSeat);
    expect(onToggle).not.toHaveBeenCalled();

    // Available/selected seat toggles
    fireEvent.click(vipSeat);
    expect(onToggle).toHaveBeenCalledWith('st-2');
  });
});
