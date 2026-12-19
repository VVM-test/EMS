import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { ScheduleRecord, TestSummary } from '../../types/api';
import { statusColorClass, toIstDatetimeLocal } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const SchedulesModule: React.FC<{ token: string }> = ({ token }) => {
  const [schedules, setSchedules] = useState<ScheduleRecord[]>([]);
  const [validatedTests, setValidatedTests] = useState<TestSummary[]>([]);
  const [view, setView] = useState<'all' | 'upcoming' | 'past'>('upcoming');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedTestId, setSelectedTestId] = useState('');
  const [opensAt, setOpensAt] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [durationMin, setDurationMin] = useState('60');
  const [enabled, setEnabled] = useState(true);

  const [rescheduleTarget, setRescheduleTarget] = useState<ScheduleRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [schRes, testRes] = await Promise.all([
        gasCall<{ schedules: ScheduleRecord[] }>('admin/schedules', { op: 'list', view }, { token }),
        gasCall<{ tests: TestSummary[] }>('admin/tests', { op: 'list', status: 'VALIDATED' }, { token }),
      ]);
      setSchedules(schRes.data.schedules || []);
      setValidatedTests(testRes.data.tests || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedules.');
    } finally {
      setLoading(false);
    }
  }, [token, view]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusyId('form');
    try {
      if (rescheduleTarget) {
        await gasCall(
          'admin/schedules',
          {
            op: 'reschedule',
            scheduleId: rescheduleTarget.scheduleId,
            opensAt,
            closesAt,
            durationMin: Number(durationMin),
          },
          { token },
        );
        setNotice(`Rescheduled ${rescheduleTarget.scheduleId}.`);
      } else {
        await gasCall(
          'admin/schedules',
          {
            op: 'create',
            testId: selectedTestId,
            opensAt,
            closesAt,
            durationMin: Number(durationMin),
            enabled,
          },
          { token },
        );
        setNotice('Examination schedule created.');
      }
      setCreateOpen(false);
      setRescheduleTarget(null);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save schedule.');
    } finally {
      setBusyId(null);
    }
  };

  const runOp = async (
    scheduleId: string,
    op: 'setEnabled' | 'cancel' | 'closeNow' | 'archive',
    extra: Record<string, unknown> = {},
  ) => {
    setBusyId(scheduleId);
    setError(null);
    setNotice(null);
    try {
      await gasCall('admin/schedules', { op, scheduleId, ...extra }, { token });
      setNotice(`Updated schedule ${scheduleId}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Schedule update failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Examination Scheduler"
        description="Manage opening windows, durations, automated publishing lead time, and lifecycle transitions (all times IST)."
        actions={
          <>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setRescheduleTarget(null);
                setSelectedTestId(validatedTests[0]?.testId || '');
                setOpensAt('');
                setClosesAt('');
                setDurationMin(
                  String(validatedTests[0]?.validation?.summary?.durationMin || 60),
                );
                setEnabled(true);
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842]"
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule Exam
            </button>
          </>
        }
      />

      {error && <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner>}
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      <div className="inline-flex rounded-lg bg-slate-200/70 p-1">
        {(
          [
            ['upcoming', 'Upcoming / Active'],
            ['all', 'All'],
            ['past', 'Past / Closed'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setView(val)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              view === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingRows rows={4} />
      ) : schedules.length === 0 ? (
        <EmptyState
          title="No schedules in this view"
          description="Only validated tests can be scheduled. DB-en holds one published test at a time, so schedules cannot overlap."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Examination</th>
                  <th className="px-4 py-3">Window (IST)</th>
                  <th className="px-4 py-3 text-right">Duration</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedules.map((s) => (
                  <tr key={s.scheduleId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-900">{s.testTitle}</p>
                      <p className="font-mono text-xs text-slate-500">
                        {s.scheduleId} · {s.enabled ? 'Enabled' : 'Disabled'}
                      </p>
                      {s.lastError && <p className="mt-0.5 text-xs text-red-700">{s.lastError}</p>}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      <div>{s.opensAtIst}</div>
                      <div className="text-slate-400">to {s.closesAtIst}</div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-700">
                      {s.durationMin}m
                    </td>
                    <td className={`px-4 py-3.5 text-xs font-semibold ${statusColorClass(s.status)}`}>
                      {s.status}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-semibold">
                        {['SCHEDULED', 'PUBLISH_FAILED', 'PUBLISHED'].includes(s.status) && (
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTarget(s);
                              setSelectedTestId(s.testId);
                              setOpensAt(toIstDatetimeLocal(s.opensAt));
                              setClosesAt(toIstDatetimeLocal(s.closesAt));
                              setDurationMin(String(s.durationMin));
                              setCreateOpen(true);
                            }}
                            className="text-[#1e3a5f] hover:underline"
                          >
                            Edit
                          </button>
                        )}
                        {['SCHEDULED', 'PUBLISHED', 'AVAILABLE'].includes(s.status) && (
                          <button
                            type="button"
                            disabled={busyId === s.scheduleId}
                            onClick={() =>
                              void runOp(s.scheduleId, 'setEnabled', { enabled: !s.enabled })
                            }
                            className="text-slate-600 hover:underline"
                          >
                            {s.enabled ? 'Disable' : 'Enable'}
                          </button>
                        )}
                        {s.status === 'AVAILABLE' && (
                          <button
                            type="button"
                            disabled={busyId === s.scheduleId}
                            onClick={() => void runOp(s.scheduleId, 'closeNow')}
                            className="text-amber-700 hover:underline"
                          >
                            Close Now
                          </button>
                        )}
                        {['SCHEDULED', 'PUBLISH_FAILED', 'PUBLISHED'].includes(s.status) && (
                          <button
                            type="button"
                            disabled={busyId === s.scheduleId}
                            onClick={() => void runOp(s.scheduleId, 'cancel')}
                            className="text-red-700 hover:underline"
                          >
                            Cancel
                          </button>
                        )}
                        {['CLOSED', 'CANCELLED'].includes(s.status) && (
                          <button
                            type="button"
                            disabled={busyId === s.scheduleId}
                            onClick={() => void runOp(s.scheduleId, 'archive')}
                            className="text-slate-500 hover:underline"
                          >
                            Archive
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={rescheduleTarget ? `Reschedule ${rescheduleTarget.scheduleId}` : 'Schedule Examination'}
        description="Times are interpreted in Asia/Kolkata (IST)."
      >
        <form onSubmit={handleCreateOrUpdate} className="space-y-4">
          {!rescheduleTarget && (
            <div>
              <label className="block text-sm font-medium text-slate-700">Validated test</label>
              <select
                required
                value={selectedTestId}
                onChange={(e) => {
                  setSelectedTestId(e.target.value);
                  const found = validatedTests.find((t) => t.testId === e.target.value);
                  if (found?.validation?.summary?.durationMin) {
                    setDurationMin(String(found.validation.summary.durationMin));
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
              >
                <option value="">Select a validated test…</option>
                {validatedTests.map((t) => (
                  <option key={t.testId} value={t.testId}>
                    {t.title} ({t.testId})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Opens at (IST)</label>
              <input
                type="datetime-local"
                required
                value={opensAt}
                onChange={(e) => setOpensAt(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Closes at (IST)</label>
              <input
                type="datetime-local"
                required
                value={closesAt}
                onChange={(e) => setClosesAt(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700">Duration (minutes)</label>
            <input
              type="number"
              min={1}
              max={300}
              required
              value={durationMin}
              onChange={(e) => setDurationMin(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>

          {!rescheduleTarget && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f]"
              />
              Enable automatic publishing and student access
            </label>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'form'}
              className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
            >
              {busyId === 'form' ? 'Saving…' : rescheduleTarget ? 'Save Changes' : 'Create Schedule'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
