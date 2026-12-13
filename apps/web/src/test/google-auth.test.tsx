import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../api/client';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

const loginWithGoogleMock = vi.fn();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: null,
    token: null,
    isAuthenticated: false,
    isAdmin: false,
    login: vi.fn(),
    loginWithGoogle: loginWithGoogleMock,
    logout: vi.fn(),
  }),
}));

describe('GoogleSignInButton', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    loginWithGoogleMock.mockReset();
    delete window.google;
  });

  it('shows configuration notice when GOOGLE_CLIENT_ID is not enabled', async () => {
    vi.spyOn(apiClient, 'getAuthConfig').mockResolvedValue({
      googleEnabled: false,
      googleClientId: null,
    });

    render(
      <MemoryRouter>
        <GoogleSignInButton onSuccess={vi.fn()} onError={vi.fn()} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('google-sso-unconfigured')).toBeInTheDocument();
    });
  });

  it('initializes Google Identity Services and triggers loginWithGoogle on credential callback', async () => {
    vi.spyOn(apiClient, 'getAuthConfig').mockResolvedValue({
      googleEnabled: true,
      googleClientId: 'test-client.apps.googleusercontent.com',
    });
    loginWithGoogleMock.mockResolvedValue({
      id: 'u1',
      email: 'g@example.com',
      name: 'Google User',
      role: 'customer',
      createdAt: new Date().toISOString(),
    });

    let capturedCallback: ((res: { credential?: string }) => void) | undefined;
    window.google = {
      accounts: {
        id: {
          initialize: vi.fn(({ callback }) => {
            capturedCallback = callback;
          }),
          renderButton: vi.fn(),
        },
      },
    };

    const onSuccess = vi.fn();
    render(
      <MemoryRouter>
        <GoogleSignInButton onSuccess={onSuccess} onError={vi.fn()} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('google-signin-container')).toBeInTheDocument();
      expect(capturedCallback).toBeDefined();
    });

    await act(async () => {
      capturedCallback?.({ credential: 'fake-google-id-token-jwt' });
    });

    await waitFor(() => {
      expect(loginWithGoogleMock).toHaveBeenCalledWith('fake-google-id-token-jwt');
      expect(onSuccess).toHaveBeenCalledTimes(1);
    });
  });
});
