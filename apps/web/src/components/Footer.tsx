import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, CheckCircle2, Mail, Send, ShieldCheck, Ticket, X } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { TicketItLogo } from './Navbar';

interface FooterProps {
  onNotify?: (type: 'success' | 'error', text: string) => void;
}

export function Footer({ onNotify }: FooterProps) {
  const { user } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const [organizerName, setOrganizerName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [estimatedCapacity, setEstimatedCapacity] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setOrganizerName('');
    setEmail('');
    setOrganization('');
    setEventTitle('');
    setEstimatedCapacity('');
    setMessage('');
    setError(null);
    setSubmittedId(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (organizerName.trim().length < 2 || eventTitle.trim().length < 2) {
      setError('Please enter your name and event title.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Please enter a valid contact email.');
      return;
    }
    if (message.trim().length < 10) {
      setError('Please include at least 10 characters describing your event and seating needs.');
      return;
    }

    const cap = estimatedCapacity.trim() ? Number(estimatedCapacity.trim()) : undefined;
    if (cap !== undefined && (!Number.isInteger(cap) || cap < 1)) {
      setError('Estimated capacity must be a positive whole number.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiClient.submitOrganizerInquiry({
        organizerName: organizerName.trim(),
        email: email.trim(),
        ...(organization.trim() ? { organization: organization.trim() } : {}),
        eventTitle: eventTitle.trim(),
        ...(cap ? { estimatedCapacity: cap } : {}),
        message: message.trim(),
      });
      setSubmittedId(res.inquiry.id);
      onNotify?.('success', 'Your event hosting request has been sent to the Ticket-It admin.');
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Unable to submit hosting request right now.';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <footer className="mt-16 border-t-2 border-slate-900 bg-white">
      {/* Organizer Callout Banner */}
      <div className="bg-amber-300/80 border-b-2 border-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-900 text-[#FFE600] text-[11px] font-bold uppercase tracking-wider mb-2">
              <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
              For Event Organizers
            </div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900">
              Want to host your event on Ticket-It?
            </h2>
            <p className="text-sm text-slate-800 mt-1 leading-relaxed">
              Launch assigned stadium or theater seat maps, atomic 5-minute holds, Razorpay checkout,
              and automated QR + PDF ticket delivery. Reach out to our event hosting team to list your event.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border-2 border-slate-900 bg-slate-950 hover:bg-slate-800 text-[#FFE600] text-sm font-extrabold shadow-[4px_4px_0px_#0f172a] cursor-pointer transition-transform active:translate-y-0.5"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              Request Event Listing
            </button>
            <a
              href="mailto:events@ticket-it.local?subject=Host%20an%20Event%20on%20Ticket-It"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-slate-900 bg-white hover:bg-slate-100 text-slate-900 text-sm font-bold"
            >
              <Mail className="w-4 h-4" aria-hidden="true" />
              events@ticket-it.local
            </a>
          </div>
        </div>
      </div>

      {/* Main Footer Links */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div>
          <TicketItLogo />
          <p className="text-xs text-slate-600 mt-2 max-w-md">
            Real-time assigned-seat ticketing with PostgreSQL concurrency locks, interactive stadium
            maps, Razorpay verification, and signed QR/PDF passes.
          </p>
        </div>

        <nav className="flex flex-wrap items-center gap-5 text-xs font-bold text-slate-700" aria-label="Footer">
          <Link to="/events" className="hover:text-slate-950 hover:underline inline-flex items-center gap-1">
            <Ticket className="w-3.5 h-3.5" aria-hidden="true" />
            Discover Events
          </Link>
          {user ? (
            <>
              <Link to="/my-bookings" className="hover:text-slate-950 hover:underline">
                My Bookings
              </Link>
              <Link to="/my-tickets" className="hover:text-slate-950 hover:underline">
                My Tickets
              </Link>
              <Link to="/notifications" className="hover:text-slate-950 hover:underline">
                Notifications
              </Link>
            </>
          ) : (
            <>
              <Link to="/login" className="hover:text-slate-950 hover:underline">
                Sign in
              </Link>
              <Link to="/register" className="hover:text-slate-950 hover:underline">
                Create account
              </Link>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              resetForm();
              setModalOpen(true);
            }}
            className="hover:text-slate-950 hover:underline cursor-pointer inline-flex items-center gap-1"
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Host an Event
          </button>
        </nav>
      </div>

      <div className="border-t border-slate-200 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>&copy; {new Date().getFullYear()} Ticket-It. All rights reserved.</span>
          <span>Powered by Express 5, React 19, PostgreSQL 16 &amp; Razorpay</span>
        </div>
      </div>

      {/* Organizer Inquiry Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Contact Admin to Host an Event"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white border-2 border-slate-900 rounded-2xl shadow-[8px_8px_0px_#0f172a] overflow-hidden">
            <div className="px-5 py-4 bg-amber-300 border-b-2 border-slate-900 flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold text-slate-900">
                Request Event Listing
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1 rounded-lg hover:bg-amber-400 text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {submittedId ? (
              <div className="p-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                <h4 className="text-lg font-extrabold text-slate-900">Request Received!</h4>
                <p className="text-sm text-slate-600">
                  Our platform administrator has received your request (Ref:{' '}
                  <code className="bg-slate-100 px-1.5 py-0.5 rounded font-mono text-xs">
                    {submittedId.slice(0, 8)}
                  </code>
                  ) and will reach out to <strong>{email}</strong> to set up your venue and event.
                </p>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="mt-2 px-5 py-2 rounded-xl border-2 border-slate-900 bg-slate-900 text-white text-sm font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs font-semibold text-rose-800">
                    {error}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Your Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={organizerName}
                      onChange={(e) => setOrganizerName(e.target.value)}
                      placeholder="Aarav Mehta"
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Contact Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="events@studio.com"
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Organization / Venue
                    </label>
                    <input
                      type="text"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="Civic Live Co."
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Estimated Seats
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={estimatedCapacity}
                      onChange={(e) => setEstimatedCapacity(e.target.value)}
                      placeholder="500"
                      className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Event Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="Summer Stadium Tour 2027"
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Event Details &amp; Seating Requirements *
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share preferred dates, venue layout (stadium/theater), and ticket tiers..."
                    className="w-full px-3 py-2 rounded-lg border-2 border-slate-300 focus:border-slate-900 outline-none text-sm"
                  />
                </div>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-xl border-2 border-slate-300 text-sm font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl border-2 border-slate-900 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    {submitting ? 'Sending...' : 'Send Request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </footer>
  );
}
