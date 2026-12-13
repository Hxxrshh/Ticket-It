import { useEffect, useRef, useState } from 'react';
import { apiClient, ApiClientError } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface GoogleCredentialResponse {
  credential?: string;
}

interface GoogleIdApi {
  initialize(config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      theme?: 'outline' | 'filled_blue' | 'filled_black';
      size?: 'large' | 'medium' | 'small';
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      width?: number | string;
      shape?: 'rectangular' | 'pill';
    },
  ): void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleIdApi;
      };
    };
  }
}

interface GoogleSignInButtonProps {
  onSuccess: () => void;
  onError: (message: string) => void;
  text?: 'signin_with' | 'signup_with' | 'continue_with';
}

const GSI_SCRIPT_ID = 'google-identity-services-sdk';

export function GoogleSignInButton({
  onSuccess,
  onError,
  text = 'continue_with',
}: GoogleSignInButtonProps) {
  const { loginWithGoogle } = useAuth();
  const containerRef = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(() => {
    const envId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
    return envId || null;
  });
  const [configLoaded, setConfigLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const loginWithGoogleRef = useRef(loginWithGoogle);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;
  loginWithGoogleRef.current = loginWithGoogle;

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getAuthConfig()
      .then((cfg) => {
        if (!cancelled && cfg.googleEnabled && cfg.googleClientId) {
          setClientId(cfg.googleClientId);
        }
      })
      .catch(() => {
        // Fallback silently if config fetch fails in unit tests
      })
      .finally(() => {
        if (!cancelled) setConfigLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!clientId || !containerRef.current) return;

    const initializeButton = () => {
      const idApi = window.google?.accounts?.id;
      if (!idApi || !containerRef.current) return false;

      containerRef.current.innerHTML = '';
      idApi.initialize({
        client_id: clientId,
        callback: async (response) => {
          if (!response.credential) {
            onErrorRef.current('Google did not return a valid identity credential.');
            return;
          }
          setBusy(true);
          try {
            await loginWithGoogleRef.current(response.credential);
            onSuccessRef.current();
          } catch (err) {
            onErrorRef.current(
              err instanceof ApiClientError ? err.message : 'Google Sign-In failed.',
            );
          } finally {
            setBusy(false);
          }
        },
      });
      idApi.renderButton(containerRef.current, {
        theme: 'outline',
        size: 'large',
        text,
        shape: 'rectangular',
        width: 340,
      });
      return true;
    };

    if (initializeButton()) return;

    let script = document.getElementById(GSI_SCRIPT_ID) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement('script');
      script.id = GSI_SCRIPT_ID;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    const onLoad = () => {
      initializeButton();
    };
    script.addEventListener('load', onLoad);
    return () => {
      script?.removeEventListener('load', onLoad);
    };
  }, [clientId, text]);

  if (!configLoaded && !clientId) {
    return null;
  }

  return (
    <div className="mt-5">
      <div className="relative flex items-center justify-center my-4">
        <div className="border-t border-slate-200 w-full" />
        <span className="px-3 bg-white text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Or
        </span>
        <div className="border-t border-slate-200 w-full" />
      </div>

      {clientId ? (
        <div className="flex flex-col items-center gap-2">
          <div
            ref={containerRef}
            data-testid="google-signin-container"
            className="min-h-[44px] flex items-center justify-center"
          />
          {busy && (
            <p className="text-xs font-semibold text-slate-600">
              Verifying Google session securely...
            </p>
          )}
        </div>
      ) : (
        <div
          data-testid="google-sso-unconfigured"
          className="px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-center text-xs text-slate-600"
        >
          Google Single Sign-On ready — set <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code> in server env to enable.
        </div>
      )}
    </div>
  );
}
