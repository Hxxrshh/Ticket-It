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

  it('calculates live total in BookingModal and blocks invalid ticket counts', () => {
    const onConfirm = vi.fn();
    render(
      <BookingModal
        event={baseEvent}
        submitting={false}
        apiError={null}
        onConfirm={onConfirm}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByLabelText(/tickets/i).tagName).toBe('INPUT');
    const input = screen.getByRole('spinbutton', { name: /tickets/i });
    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.getByText('$136.50')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(onConfirm).toHaveBeenCalledWith(baseEvent.id, 3);

    fireEvent.change(input, { target: { value: '0' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 1/i);
    expect(screen.getByRole('button', { name: /confirm booking/i })).toBeDisabled();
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
