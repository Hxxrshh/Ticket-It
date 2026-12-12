import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Calendar, LogOut, Menu, ShieldCheck, Ticket, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function TicketItLogo() {
  return (
    <span className="inline-flex items-center gap-2 font-display font-bold text-xl tracking-tight text-slate-950">
      <span className="relative flex items-center" aria-hidden="true">
        <span className="w-5 h-5 rounded-full bg-blue-600 inline-block" />
        <span className="w-5 h-5 rounded-full bg-pink-500 -ml-2 inline-block mix-blend-multiply" />
      </span>
      <span>Ticket-It</span>
    </span>
  );
}

export function Navbar() {
  const { user, isAdmin, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-semibold transition-all ${
      isActive
        ? 'bg-slate-950 text-white shadow-sm'
        : 'text-slate-700 hover:bg-slate-200/70 hover:text-slate-950'
    }`;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b-2 border-slate-900">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link to="/events" className="shrink-0">
            <TicketItLogo />
          </Link>

          <nav className="hidden md:flex items-center gap-1.5" aria-label="Primary navigation">
            <NavLink to="/events" className={linkClass}>
              <Calendar className="w-4 h-4" />
              <span>Events</span>
            </NavLink>
            <NavLink to="/my-bookings" className={linkClass}>
              <Ticket className="w-4 h-4" />
              <span>My Bookings</span>
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={linkClass}>
                <ShieldCheck className="w-4 h-4" />
                <span>Admin</span>
              </NavLink>
            )}
          </nav>
        </div>

        <div className="hidden md:flex items-center gap-3">
          {user && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-300 text-xs font-medium text-slate-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>
                Signed in as <strong className="text-slate-950">{user.name || user.email}</strong>
              </span>
              {isAdmin && (
                <span className="ml-1 px-1.5 py-0.5 rounded bg-[#FFE600] text-slate-950 font-bold uppercase text-[10px]">
                  Admin
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-2 border-slate-900 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-950 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Log out</span>
          </button>
        </div>

        <div className="md:hidden flex items-center gap-2">
          <button
            type="button"
            onClick={logout}
            aria-label="Log out"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border-2 border-slate-900 bg-white text-slate-900 text-xs font-semibold hover:bg-slate-950 hover:text-white"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Log out</span>
          </button>

          <button
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex items-center justify-center p-2 rounded-lg border-2 border-slate-900 text-slate-900 hover:bg-slate-100"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t-2 border-slate-900 bg-white px-4 py-3 space-y-2 animate-fade-up">
          <nav className="flex flex-col gap-1.5" aria-label="Mobile navigation">
            <NavLink to="/events" className={linkClass} onClick={() => setMobileOpen(false)}>
              <Calendar className="w-4 h-4" />
              <span>Events</span>
            </NavLink>
            <NavLink to="/my-bookings" className={linkClass} onClick={() => setMobileOpen(false)}>
              <Ticket className="w-4 h-4" />
              <span>My Bookings</span>
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={linkClass} onClick={() => setMobileOpen(false)}>
                <ShieldCheck className="w-4 h-4" />
                <span>Admin</span>
              </NavLink>
            )}
          </nav>

          <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 truncate">
              {user?.name || user?.email}
            </span>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                logout();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-white text-slate-900 text-xs font-semibold"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log out</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
