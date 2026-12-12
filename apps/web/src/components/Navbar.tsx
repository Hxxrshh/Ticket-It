import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogIn, LogOut, QrCode, ShieldCheck, Ticket, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { NotificationBell } from './NotificationBell';

export function TicketItLogo() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-xl tracking-tight text-slate-900">
      <span className="relative flex items-center w-7 h-5" aria-hidden="true">
        <span className="w-4 h-4 rounded-full bg-indigo-600 inline-block" />
        <span className="w-4 h-4 rounded-full bg-pink-500 -ml-1.5 inline-block mix-blend-multiply" />
      </span>
      <span className="font-extrabold">Ticket-It</span>
    </span>
  );
}

export function Navbar() {
  const { user, isAdmin, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
      isActive
        ? 'bg-slate-900 text-white'
        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b-2 border-slate-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 sm:gap-6 min-w-0">
          <Link to="/events" className="shrink-0">
            <TicketItLogo />
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto" aria-label="Primary">
            <NavLink to="/events" className={linkClass}>
              Events
            </NavLink>
            {user && (
              <>
                <NavLink to="/my-bookings" className={linkClass}>
                  <span className="inline-flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
                    My Bookings
                  </span>
                </NavLink>
                <NavLink to="/my-tickets" className={linkClass}>
                  <span className="inline-flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    My Tickets
                  </span>
                </NavLink>
              </>
            )}
            {isAdmin && (
              <NavLink to="/admin" className={linkClass}>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Admin
                </span>
              </NavLink>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {user ? (
            <>
              <NotificationBell />
              <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 bg-slate-100 px-3 py-1.5 rounded-full border border-slate-200">
                <span className="font-semibold text-slate-900 truncate max-w-[160px]">
                  {user.name || user.email}
                </span>
                {isAdmin && (
                  <span className="bg-amber-300 text-slate-900 font-bold uppercase tracking-wider text-[10px] px-1.5 py-0.5 rounded">
                    Admin
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-900 hover:text-white text-slate-900 text-sm font-semibold transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span>Log out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-sm font-semibold transition-colors"
              >
                <LogIn className="w-4 h-4" aria-hidden="true" />
                <span>Sign in</span>
              </Link>
              <Link
                to="/register"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                <span>Create account</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
