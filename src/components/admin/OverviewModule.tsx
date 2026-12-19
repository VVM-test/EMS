import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { DashboardResponse } from '../../types/api';
import { formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, LoadingRows, PageHeader } from '../ui/Feedback';

export const OverviewModule: React.FC<{
  token: string;
  onNavigate: (section: string) => void;
}> = ({ token, onNavigate }) => {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await gasCall<DashboardResponse>('admin/dashboard', {}, { token });
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const metrics = data
    ? [
        { label: 'Active students', value: data.totals.activeStudents, sub: `${data.totals.students} total`, target: 'students' },
        { label: 'Total tests', value: data.totals.examinations, sub: `${data.totals.draftTests} drafts`, target: 'tests' },
        { label: 'Scheduled exams', value: data.totals.scheduledTests, sub: `${data.totals.completedExaminations} completed`, target: 'schedules' },
        { label: 'Submissions', value: data.totals.submissions, sub: `${data.totals.publishedTests} publications`, target: 'results' },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        description="Live operational totals, integration readiness, and recent audit activity."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}

      {loading && !data ? (
        <LoadingRows rows={6} />
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {metrics.map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={() => onNavigate(m.target)}
                className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-slate-300"
              >
                <p className="text-xs font-medium text-slate-500">{m.label}</p>
                <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  {m.value}
                </p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">{m.sub}</p>
              </button>
            ))}
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <section className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-900">Recent activity</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('audit-logs')}
                  className="text-xs font-medium text-[#1e3a5f] hover:underline"
                >
                  View all logs
                </button>
              </div>
              {data.recentActivity.length === 0 ? (
                <p className="px-5 py-8 text-sm text-slate-500">No audit entries recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-100 text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Action</th>
                        <th className="px-4 py-2.5 font-medium">Target</th>
                        <th className="px-4 py-2.5 font-medium">Outcome</th>
                        <th className="px-5 py-2.5 font-medium text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.recentActivity.map((entry, idx) => (
                        <tr key={`${entry.timestamp}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="px-5 py-2.5 font-mono text-slate-800">{entry.action}</td>
                          <td className="px-4 py-2.5 text-slate-600 truncate max-w-[160px]">
                            {entry.target || '—'}
                          </td>
                          <td className={`px-4 py-2.5 font-medium ${statusColorClass(entry.outcome)}`}>
                            {entry.outcome}
                          </td>
                          <td className="px-5 py-2.5 text-right text-slate-500 tabular-nums whitespace-nowrap">
                            {formatIstDateTime(entry.timestamp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <h2 className="text-sm font-semibold text-slate-900">Service readiness</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('integrations')}
                  className="text-xs font-medium text-[#1e3a5f] hover:underline"
                >
                  Manage
                </button>
              </div>
              <dl className="divide-y divide-slate-100 text-sm">
                <div className="flex items-center justify-between px-5 py-3.5">
                  <dt className="text-slate-600">Google Drive store</dt>
                  <dd className={`font-medium ${data.integrations.drive.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                    {data.integrations.drive.ok ? 'Connected' : 'Unreachable'}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-5 py-3.5">
                  <dt className="text-slate-600">Google Sheets ledger</dt>
                  <dd className={`font-medium ${data.integrations.sheets.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                    {data.integrations.sheets.ok ? 'Connected' : 'Unreachable'}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-5 py-3.5">
                  <dt className="text-slate-600">GitHub publishing token</dt>
                  <dd className={`font-medium ${data.integrations.github.tokenConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {data.integrations.github.tokenConfigured ? 'Configured' : 'Missing'}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-5 py-3.5">
                  <dt className="text-slate-600">Discord webhooks</dt>
                  <dd className="text-xs text-slate-600">
                    {[
                      data.integrations.discord.submission && 'Submissions',
                      data.integrations.discord.security && 'Security',
                      data.integrations.discord.system && 'System',
                    ]
                      .filter(Boolean)
                      .join(', ') || 'None configured'}
                  </dd>
                </div>
                <div className="flex items-center justify-between px-5 py-3.5">
                  <dt className="text-slate-600">Repository target</dt>
                  <dd className="font-mono text-xs text-slate-800">
                    {data.integrations.github.repo} ({data.integrations.github.branch})
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
};
