import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Lock, Sparkles, Ticket } from 'lucide-react';
import { ApiClientError } from '../api/client';
import { Footer } from '../components/Footer';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { TicketItLogo } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export function AuthPage({ mode }: AuthPageProps) {
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTarget = (location.state as { from?: string } | null)?.from || '/events';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isRegister = mode === 'register';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (!password || (isRegister && password.length < 8)) {
      setError(
        isRegister
          ? 'Password must be at least 8 characters long.'
          : 'Please enter your password.',
      );
      return;
    }

    setSubmitting(true);
    try {
      if (isRegister) {
        await register({
          email: trimmedEmail,
          password,
          ...(name.trim() ? { name: name.trim() } : {}),
        });
      } else {
        await login(trimmedEmail, password);
      }
      navigate(redirectTarget, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to complete authentication. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F3EF]">
      <header className="bg-white border-b-2 border-slate-900 px-6 h-16 flex items-center justify-between">
        <TicketItLogo />
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
          <Lock className="w-3.5 h-3.5 text-emerald-600" />
          <span>Protected by JWT &amp; PostgreSQL</span>
        </div>
      </header>

      <main className="flex-1 grid lg:grid-cols-12 bg-[#FFE600] bg-halftone relative overflow-hidden">
        {/* Decorative geometric poster shapes */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute -top-24 -right-24 w-80 h-80 rounded-full bg-orange-500 border-4 border-slate-900"
        />
        <div
          aria-hidden="true"
          className="hidden lg:block absolute -bottom-20 left-1/3 w-56 h-56 rounded-full bg-emerald-700 border-4 border-slate-900"
        />

        {/* Left Editorial Brand Showcase */}
        <section className="lg:col-span-7 px-6 sm:px-12 py-12 lg:py-16 flex flex-col justify-between relative z-10">
          <div className="max-w-xl space-y-5 animate-fade-up">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-950 text-[#FFE600] text-xs font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              Live Events • Zero Oversell
            </span>

            <h1 className="font-display text-5xl sm:text-6xl font-bold text-slate-950 leading-[0.98]">
              Gigs, talks, matches and plays.
            </h1>

            <p className="text-lg text-slate-800 font-medium leading-relaxed max-w-lg">
              See what&apos;s on, lock in your seats with atomic availability, and keep every
              digital ticket stub organized in one place.
            </p>

            <ul className="grid sm:grid-cols-2 gap-3 pt-2 text-sm font-semibold text-slate-900">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                Atomic PostgreSQL seat locking
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                Guaranteed booking price snapshot
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                Multi-filter live catalog search
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0" />
                Instant one-click cancellations
              </li>
            </ul>
          </div>

          {/* Animated floating poster cards */}
          <div className="hidden sm:flex items-end gap-4 mt-10 pt-4">
            <div className="w-44 bg-white border-2 border-slate-900 rounded-xl p-3 shadow-[4px_4px_0px_#0f172a] animate-float-slow">
              <div className="h-16 rounded-lg bg-blue-700 mb-2.5 flex items-center justify-center">
                <Ticket className="w-7 h-7 text-[#FFE600]" />
              </div>
              <div className="font-display font-bold text-sm text-slate-950">
                Midnight Synthwave
              </div>
              <div className="text-xs text-slate-500">Music • $59.00</div>
            </div>

            <div className="w-44 bg-white border-2 border-slate-900 rounded-xl p-3 shadow-[4px_4px_0px_#0f172a] animate-float-alt">
              <div className="h-16 rounded-lg bg-red-600 mb-2.5 flex items-center justify-center">
                <span className="font-display font-bold text-white text-lg">LIVE</span>
              </div>
              <div className="font-display font-bold text-sm text-slate-950">
                Hamlet, Reimagined
              </div>
              <div className="text-xs text-slate-500">Theatre • $45.00</div>
            </div>

            <div className="w-44 bg-white border-2 border-slate-900 rounded-xl p-3 shadow-[4px_4px_0px_#0f172a] animate-float-slow">
              <div className="h-16 rounded-lg bg-emerald-700 mb-2.5 flex items-center justify-center">
                <span className="font-mono-code font-bold text-[#FFE600] text-sm">FINALS</span>
              </div>
              <div className="font-display font-bold text-sm text-slate-950">
                City Derby Final
              </div>
              <div className="text-xs text-slate-500">Sports • $85.00</div>
            </div>
          </div>
        </section>

        {/* Right Form Card */}
        <section className="lg:col-span-5 px-6 sm:px-10 py-10 flex items-center justify-center relative z-10">
          <div className="w-full max-w-md bg-white border-2 border-slate-900 rounded-2xl p-6 sm:p-8 shadow-[8px_8px_0px_#0f172a] animate-modal-pop">
            <div className="flex items-center justify-between gap-2 mb-6">
              <div>
                <h2 className="font-display text-2xl font-bold text-slate-950">
                  {isRegister ? 'Create your account' : 'Welcome back'}
                </h2>
                <p className="text-sm text-slate-600 mt-0.5">
                  {isRegister
                    ? 'Sign up to discover upcoming events and book seats.'
                    : 'Sign in to browse events and manage your tickets.'}
                </p>
              </div>
            </div>

            <form noValidate onSubmit={handleSubmit} className="space-y-4">
              {isRegister && (
                <div>
                  <label htmlFor="auth-name" className="block text-sm font-bold text-slate-900 mb-1">
                    Full Name <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    id="auth-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    placeholder="Alex Rivera"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-900 bg-white text-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-sm font-bold text-slate-900 mb-1">
                  Email
                </label>
                <input
                  id="auth-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-900 bg-white text-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-bold text-slate-900 mb-1"
                >
                  Password
                </label>
                <input
                  id="auth-password"
                  name="password"
                  type="password"
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder={isRegister ? 'Minimum 8 characters' : 'Enter your password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-slate-900 bg-white text-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 border-2 border-rose-300 text-sm font-semibold text-rose-800"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl border-2 border-slate-900 bg-blue-600 text-white font-bold text-sm shadow-[3px_3px_0px_#0f172a] hover:bg-blue-700 active:translate-y-0.5 transition-all inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                <span>
                  {submitting
                    ? isRegister
                      ? 'Creating account...'
                      : 'Signing in...'
                    : isRegister
                      ? 'Create Account'
                      : 'Sign In'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <GoogleSignInButton
              text={isRegister ? 'signup_with' : 'continue_with'}
              onSuccess={() => navigate(redirectTarget, { replace: true })}
              onError={(msg) => setError(msg)}
            />

            <div className="mt-6 pt-5 border-t border-slate-200 text-center text-sm text-slate-600">
              {isRegister ? (
                <>
                  Already have an account?{' '}
                  <Link to="/login" className="font-bold text-blue-700 hover:underline">
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  New here?{' '}
                  <Link to="/register" className="font-bold text-blue-700 hover:underline">
                    Create an account
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
