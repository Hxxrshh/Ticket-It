import { useCallback, useState } from 'react';
import { CalendarPlus, Loader2, Mail, RefreshCw, RotateCcw } from 'lucide-react';
import { apiClient, ApiClientError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useResource } from '../hooks/useResource';
import type { EmailJobStatus, OrganizerInquiryDto } from '../types/api';
import { formatFullDateTime } from '../utils/format';

interface AdminEmailJobsPanelProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

const STATUS_BADGE: Record<EmailJobStatus, string> = {
  SENT: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  PENDING: 'bg-amber-100 text-amber-900 border-amber-300',
  PROCESSING: 'bg-sky-100 text-sky-800 border-sky-300',
  FAILED: 'bg-rose-100 text-rose-800 border-rose-300',
};

export function AdminEmailJobsPanel({ onNotify }: AdminEmailJobsPanelProps) {
  const { token } = useAuth();
  const [statusFilter, setStatusFilter] = useState<EmailJobStatus | 'ALL'>('ALL');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const fetcher = useCallback(async () => {
    if (!token) {
      return {
        jobs: [],
        summary: { pending: 0, processing: 0, sent: 0, failed: 0 },
        pagination: { page: 1, pageSize: 25, total: 0, totalPages: 0 },
      };
    }
    return apiClient.listAdminEmailJobs(token, {
      status: statusFilter === 'ALL' ? undefined : statusFilter,
      page: 1,
      pageSize: 50,
    });
  }, [token, statusFilter]);

  const { data, loading, error, refetch } = useResource(fetcher, [fetcher]);

  const inquiriesFetcher = useCallback(async () => {
    if (!token) return { inquiries: [] as OrganizerInquiryDto[] };
    return apiClient.listAdminOrganizerInquiries(token);
  }, [token]);
  const { data: inquiriesData, refetch: refetchInquiries } = useResource(inquiriesFetcher, [
    inquiriesFetcher,
  ]);
  const inquiries = inquiriesData?.inquiries ?? [];

  const handleRetry = async (id: string) => {
    if (!token) return;
    setRetryingId(id);
    try {
      await apiClient.retryAdminEmailJob(token, id);
      onNotify('success', 'Email job queued for immediate retry.');
      await refetch();
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiClientError ? err.message : 'Failed to retry email job',
      );
    } finally {
      setRetryingId(null);
    }
  };

  const jobs = data?.jobs ?? [];
  const summary = data?.summary ?? { pending: 0, processing: 0, sent: 0, failed: 0 };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Mail className="w-5 h-5 text-indigo-600" aria-hidden="true" />
            Email Delivery Outbox
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Monitor transactional booking emails, retry counts, transport mode, and delivery errors.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 text-xs font-bold cursor-pointer self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border-2 border-slate-900 rounded-xl p-3.5">
          <div className="text-xs font-bold uppercase text-slate-500">Sent</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">{summary.sent}</div>
        </div>
        <div className="bg-white border-2 border-slate-900 rounded-xl p-3.5">
          <div className="text-xs font-bold uppercase text-slate-500">Pending</div>
          <div className="text-2xl font-extrabold text-amber-700 mt-1">{summary.pending}</div>
        </div>
        <div className="bg-white border-2 border-slate-900 rounded-xl p-3.5">
          <div className="text-xs font-bold uppercase text-slate-500">Processing</div>
          <div className="text-2xl font-extrabold text-sky-700 mt-1">{summary.processing}</div>
        </div>
        <div className="bg-white border-2 border-slate-900 rounded-xl p-3.5">
          <div className="text-xs font-bold uppercase text-slate-500">Failed</div>
          <div className="text-2xl font-extrabold text-rose-700 mt-1">{summary.failed}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {(['ALL', 'SENT', 'PENDING', 'PROCESSING', 'FAILED'] as const).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`px-3 py-1.5 rounded-lg border-2 border-slate-900 text-xs font-bold cursor-pointer ${
              statusFilter === status
                ? 'bg-slate-900 text-white'
                : 'bg-white text-slate-900 hover:bg-slate-100'
            }`}
          >
            {status}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-8 text-center text-slate-600 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Loading email jobs...
        </div>
      ) : error ? (
        <div className="bg-rose-50 border-2 border-rose-600 rounded-2xl p-4 text-sm text-rose-800">
          {error}
        </div>
      ) : jobs.length === 0 ? (
        <div className="bg-white border-2 border-slate-900 rounded-2xl p-8 text-center text-sm text-slate-600">
          No email delivery jobs found for this filter.
        </div>
      ) : (
        <div className="bg-white border-2 border-slate-900 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-slate-100 border-b-2 border-slate-900 text-slate-700 uppercase">
                <tr>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold">Type &amp; Recipient</th>
                  <th className="px-4 py-3 font-bold">Booking</th>
                  <th className="px-4 py-3 font-bold">Retries</th>
                  <th className="px-4 py-3 font-bold">Transport / Error</th>
                  <th className="px-4 py-3 font-bold">Created</th>
                  <th className="px-4 py-3 font-bold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {jobs.map((job) => (
                  <tr key={job.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded border font-bold ${
                          STATUS_BADGE[job.status]
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">{job.emailType}</div>
                      <div className="text-slate-600">{job.recipientEmail}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {job.bookingId ? `${job.bookingId.slice(0, 8)}...` : '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-semibold">
                      {job.retryCount} / {job.maxRetries}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 text-[10px] font-bold uppercase mr-1.5">
                        {job.transportMode}
                      </span>
                      {job.lastError && (
                        <span className="text-rose-700 break-words">{job.lastError}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {formatFullDateTime(job.createdAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      {job.status === 'FAILED' && (
                        <button
                          type="button"
                          disabled={retryingId === job.id}
                          onClick={() => void handleRetry(job.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-900 bg-amber-300 hover:bg-amber-400 text-slate-900 font-bold cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Organizer Event Hosting Inquiries */}
      <div className="pt-4 border-t-2 border-slate-200 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <CalendarPlus className="w-5 h-5 text-amber-600" aria-hidden="true" />
              Organizer Event Hosting Inquiries
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Incoming requests submitted by event organizers via the footer contact form.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refetchInquiries()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-2 border-slate-900 bg-white hover:bg-slate-100 text-xs font-bold cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            Refresh
          </button>
        </div>

        {inquiries.length === 0 ? (
          <div className="bg-white border-2 border-slate-900 rounded-2xl p-6 text-center text-sm text-slate-600">
            No organizer inquiries submitted yet.
          </div>
        ) : (
          <div className="space-y-3">
            {inquiries.map((inq) => (
              <div
                key={inq.id}
                className="bg-white border-2 border-slate-900 rounded-xl p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-sm text-slate-900">{inq.eventTitle}</span>
                    {inq.estimatedCapacity && (
                      <span className="px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-900">
                        ~{inq.estimatedCapacity} seats
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-indigo-100 border border-indigo-300 text-[10px] font-bold uppercase text-indigo-800">
                      {inq.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-700 font-semibold">
                    {inq.organizerName} ({inq.email})
                    {inq.organization ? ` • ${inq.organization}` : ''}
                  </div>
                  <p className="text-xs text-slate-600">{inq.message}</p>
                </div>
                <div className="text-[11px] text-slate-500 whitespace-nowrap">
                  {formatFullDateTime(inq.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
