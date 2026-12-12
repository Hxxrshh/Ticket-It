import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api/client';
import { NotificationBell } from '../components/NotificationBell';
import { Footer } from '../components/Footer';
import { NotificationsPage } from '../pages/NotificationsPage';
import type { NotificationDto } from '../types/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'buyer@example.com', name: 'Asha', role: 'customer' },
    token: 'test-token',
    isAuthenticated: true,
    isAdmin: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

const mockNotifications: NotificationDto[] = [
  {
    id: 'notif-1',
    userId: 'user-1',
    title: 'Booking confirmed: Symphony Live',
    message: 'Your booking for Symphony Live (VIP A1) is confirmed.',
    type: 'BOOKING_CONFIRMED',
    relatedBookingId: 'bk-12345678-aaaa-bbbb-cccc-1234567890ab',
    isRead: false,
    createdAt: new Date().toISOString(),
    readAt: null,
  },
];

function renderWithAuth(ui: React.ReactNode) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('NotificationBell & NotificationsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays unread count badge, opens dropdown, and marks notification as read', async () => {
    vi.spyOn(apiClient, 'getUnreadNotificationCount').mockResolvedValue({ unreadCount: 1 });
    vi.spyOn(apiClient, 'listNotifications').mockResolvedValue({
      notifications: mockNotifications,
      unreadCount: 1,
      pagination: { page: 1, pageSize: 8, total: 1, totalPages: 1 },
    });
    const markReadSpy = vi
      .spyOn(apiClient, 'markNotificationRead')
      .mockResolvedValue({ notification: { ...mockNotifications[0], isRead: true } });

    renderWithAuth(<NotificationBell />);

    await waitFor(() => {
      expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByRole('button', { name: /Notifications/i }));

    await waitFor(() => {
      expect(screen.getByText('Booking confirmed: Symphony Live')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Mark read/i }));

    await waitFor(() => {
      expect(markReadSpy).toHaveBeenCalledWith('test-token', 'notif-1');
    });
  });

  it('renders NotificationsPage and supports deleting a notification', async () => {
    vi.spyOn(apiClient, 'listNotifications').mockResolvedValue({
      notifications: mockNotifications,
      unreadCount: 1,
      pagination: { page: 1, pageSize: 50, total: 1, totalPages: 1 },
    });
    const delSpy = vi
      .spyOn(apiClient, 'deleteNotification')
      .mockResolvedValue({ deleted: true });
    const onNotify = vi.fn();

    renderWithAuth(<NotificationsPage onNotify={onNotify} />);

    await waitFor(() => {
      expect(screen.getByText('Notification Centre')).toBeInTheDocument();
      expect(screen.getByText('Booking confirmed: Symphony Live')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Delete notification/i }));

    await waitFor(() => {
      expect(delSpy).toHaveBeenCalledWith('test-token', 'notif-1');
      expect(onNotify).toHaveBeenCalledWith('success', 'Notification deleted.');
    });
  });

  it('renders Footer with organizer hosting section and submits inquiry modal', async () => {
    const spy = vi.spyOn(apiClient, 'submitOrganizerInquiry').mockResolvedValue({
      inquiry: { id: 'inq-12345678', status: 'new', createdAt: new Date().toISOString() },
    });
    const onNotify = vi.fn();
    renderWithAuth(<Footer onNotify={onNotify} />);

    expect(screen.getByText(/Want to host your event on Ticket-It\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Contact Admin to Host/i }));

    fireEvent.change(screen.getByPlaceholderText('Aarav Mehta'), {
      target: { value: 'Aarav Mehta' },
    });
    fireEvent.change(screen.getByPlaceholderText('events@studio.com'), {
      target: { value: 'aarav@studio.com' },
    });
    fireEvent.change(screen.getByPlaceholderText('Summer Stadium Tour 2027'), {
      target: { value: 'Indie Fest 2027' },
    });
    fireEvent.change(
      screen.getByPlaceholderText(/Share preferred dates, venue layout/i),
      { target: { value: 'Need stadium seating map for 800 guests in March.' } },
    );
    fireEvent.click(screen.getByRole('button', { name: /Send Request/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalled();
      expect(screen.getByText(/Request Received!/i)).toBeInTheDocument();
    });
  });
});
