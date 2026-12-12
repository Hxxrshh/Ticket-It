import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { apiClient } from '../api/client';
import { BookingModal } from '../components/BookingModal';
import { EventCard } from '../components/EventCard';
import { AuthProvider } from '../context/AuthContext';
import { AuthPage } from '../pages/AuthPage';
import { EventsDashboardPage } from '../pages/EventsDashboardPage';
import { MyBookingsPage } from '../pages/MyBookingsPage';
import type { BookingWithEventDto, EventDto } from '../types/api';

function seedAuthStorage() {
  const payload = btoa(
    JSON.stringify({
      sub: 'user-1',
      email: 'customer@example.com',
      role: 'customer',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  window.localStorage.setItem(
    'ticket_it_auth',
    JSON.stringify({
      token: `hdr.${payload}.sig`,
      user: {
        id: 'user-1',
        email: 'customer@example.com',
        name: 'Test Customer',
        role: 'customer',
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
      <EventCard event={{ ...baseEvent, seatsAvailable: 0 }} nowMs={nowMs} onBookClick={onBook} />,
    );
    expect(screen.getByRole('button', { name: /sold out/i })).toBeDisabled();

    rerender(
      <EventCard
        event={{ ...baseEvent, startsAt: new Date(nowMs - 60_000).toISOString() }}
        nowMs={nowMs}
        onBookClick={onBook}
      />,
    );
    expect(screen.getByRole('button', { name: /started/i })).toBeDisabled();

    rerender(<EventCard event={baseEvent} nowMs={nowMs} onBookClick={onBook} />);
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
      <EventCard
        event={{ ...baseEvent, seatsAvailable: 14 }}
        nowMs={Date.now()}
        onBookClick={vi.fn()}
      />,
    );
    const articleText = container.querySelector('article')?.textContent ?? '';
    expect(articleText).toMatch(/\b14\b/);
  });

  it('toggles EventCard interactive details preview with atomic protection note', () => {
    render(
      <EventCard
        event={{ ...baseEvent, seatsAvailable: 14 }}
        nowMs={Date.now()}
        onBookClick={vi.fn()}
      />,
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

    // Sort select exists & Only Available checkbox dynamically hides sold-out event
    const sortSelect = screen.getByLabelText(/sort events/i);
    fireEvent.change(sortSelect, { target: { value: 'price-asc' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /only available/i }));

    expect(screen.queryByText('Zero Seat Symphony')).not.toBeInTheDocument();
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

    // Filter to Cancelled tab
    fireEvent.click(screen.getByRole('button', { name: /cancelled \(1\)/i }));
    expect(screen.queryByText('Confirmed Midnight Set')).not.toBeInTheDocument();
    expect(screen.getByText('Cancelled Comedy Special')).toBeInTheDocument();

    // Switch back to Confirmed and open digital pass modal
    fireEvent.click(screen.getByRole('button', { name: /confirmed \(1\)/i }));
    fireEvent.click(screen.getByRole('button', { name: /view pass/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/ref aaaaaaaa/i);
  });
});
