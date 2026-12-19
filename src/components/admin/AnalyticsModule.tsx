import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { gasCall } from '../../services/gasClient';
import type { AnalyticsResponse, TestSummary } from '../../types/api';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';

export const AnalyticsModule: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [tests, setTests] = useState<TestSummary[]>([]);
  const [testId, setTestId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = testId ? { testId } : {};
      const res = await gasCall<AnalyticsResponse>('admin/analytics', payload, { token });
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [token, testId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    gasCall<{ tests: TestSummary[] }>('admin/tests', { op: 'list' }, { token })
      .then((res) => setTests(res.data.tests || []))
      .catch(() => {});
  }, [token]);

  const distributionData =
    data && data.tests.length > 0
      ? Array.from({ length: 10 }, (_, i) => ({
          bucket: `${i * 10}–${i === 9 ? 100 : i * 10 + 9}%`,
          count: data.tests.reduce((acc, t) => acc + (t.distribution[i] || 0), 0),
        }))
      : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analytics"
        description="Aggregated score distributions, category accuracy, and submission trends computed from ledger rows."
        actions={
          <div className="flex items-center gap-2">
            <select
              value={testId}
              onChange={(e) => setTestId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="">All tests</option>
              {tests.map((t) => (
                <option key={t.testId} value={t.testId}>
                  {t.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}

      {loading && !data ? (
        <LoadingRows rows={6} />
      ) : !data || data.totalSubmissions === 0 ? (
        <EmptyState
          title="No submission data yet"
          description="Charts and participation metrics populate automatically once students submit examinations."
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Total submissions</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.totalSubmissions}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Active students</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.activeStudents}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Tests represented</p>
              <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.tests.length}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Score distribution</h2>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={distributionData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#1e3a5f" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Daily submission trend</h2>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="submissions"
                      stroke="#1e3a5f"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>

          {data.categories.length > 0 && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Category accuracy</h2>
              <div className="mt-4 space-y-3">
                {data.categories.map((c) => (
                  <div key={c.category} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-800">{c.category}</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {c.correct}/{c.total} ({c.accuracy.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1e3a5f]"
                        style={{ width: `${Math.min(100, c.accuracy)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Test</th>
                    <th className="px-4 py-3 text-right">Submissions</th>
                    <th className="px-4 py-3 text-right">Average</th>
                    <th className="px-4 py-3 text-right">Min / Max</th>
                    <th className="px-4 py-3 text-right">Participation</th>
                    <th className="px-5 py-3 text-right">Completion</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.tests.map((t) => (
                    <tr key={t.testId} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{t.title}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {t.submissions}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {t.averagePercentage.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {t.minPercentage.toFixed(1)}% / {t.maxPercentage.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {t.participationRate !== null ? `${t.participationRate.toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">
                        {t.submissionRate !== null ? `${t.submissionRate.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <Banner tone="info">{data.note}</Banner>
        </div>
      )}
    </div>
  );
};
