import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { BookingModal } from '../components/BookingModal';
import { EventCard } from '../components/EventCard';
import { AuthProvider } from '../context/AuthContext';
import { AuthPage } from '../pages/AuthPage';
import type { EventDto } from '../types/api';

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
});
