import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type {
  PaginatedResponse,
  ResultDetailResponse,
  ResultRecord,
  TestSummary,
} from '../../types/api';
import { formatDurationSeconds, formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader, PaginationBar } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const ResultsModule: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<PaginatedResponse<ResultRecord>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 25,
  });
  const [tests, setTests] = useState<TestSummary[]>([]);
  const [q, setQ] = useState('');
  const [testId, setTestId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [minPct, setMinPct] = useState('');
  const [maxPct, setMaxPct] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ResultDetailResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { op: 'list', page, pageSize: 25 };
      if (q.trim()) payload.q = q.trim();
      if (testId) payload.testId = testId;
      if (from) payload.from = from;
      if (to) payload.to = to;
      if (minPct !== '') payload.minPct = minPct;
      if (maxPct !== '') payload.maxPct = maxPct;
      const res = await gasCall<PaginatedResponse<ResultRecord>>('admin/results', payload, { token });
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load results.');
    } finally {
      setLoading(false);
    }
  }, [token, page, q, testId, from, to, minPct, maxPct]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    gasCall<{ tests: TestSummary[] }>('admin/tests', { op: 'list' }, { token })
      .then((res) => setTests(res.data.tests || []))
      .catch(() => {});
  }, [token]);

  const openDetail = async (submissionId: string) => {
    try {
      const res = await gasCall<ResultDetailResponse>(
        'admin/results',
        { op: 'detail', submissionId },
        { token },
      );
      setDetail(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load submission detail.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Results Ledger"
        description="Search and inspect stored examination submissions from the Google Sheets ledger."
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}

      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Student name or roll…"
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-[#1e3a5f] focus:outline-none"
          />
        </div>
        <select
          value={testId}
          onChange={(e) => {
            setPage(1);
            setTestId(e.target.value);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
        >
          <option value="">All tests</option>
          {tests.map((t) => (
            <option key={t.testId} value={t.testId}>
              {t.title}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={from}
          onChange={(e) => {
            setPage(1);
            setFrom(e.target.value);
          }}
          aria-label="From date"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
        />
        <input
          type="date"
          value={to}
          onChange={(e) => {
            setPage(1);
            setTo(e.target.value);
          }}
          aria-label="To date"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
        />
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            max={100}
            placeholder="Min %"
            value={minPct}
            onChange={(e) => {
              setPage(1);
              setMinPct(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums focus:border-[#1e3a5f] focus:outline-none"
          />
          <input
            type="number"
            min={0}
            max={100}
            placeholder="Max %"
            value={maxPct}
            onChange={(e) => {
              setPage(1);
              setMaxPct(e.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm tabular-nums focus:border-[#1e3a5f] focus:outline-none"
          />
        </div>
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No submissions match these filters"
          description="Adjust your search criteria or wait for students to submit their examinations."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Student</th>
                  <th className="px-4 py-3">Test ID</th>
                  <th className="px-4 py-3 text-right">Score</th>
                  <th className="px-4 py-3 text-right">%</th>
                  <th className="px-4 py-3">Status &amp; Verification</th>
                  <th className="px-4 py-3">Submitted (IST)</th>
                  <th className="px-5 py-3 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((r) => (
                  <tr key={r.submissionId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{r.studentName}</p>
                      <p className="font-mono text-xs text-slate-500">{r.rollNumber}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{r.testId}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                      {r.score}/{r.totalMarks}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {r.percentage.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={`font-semibold ${statusColorClass(r.submissionStatus)}`}>
                        {r.submissionStatus}
                      </span>{' '}
                      <span className="text-slate-400">·</span>{' '}
                      <span className="font-mono text-slate-600">{r.gradingSource}</span> /{' '}
                      <span className="font-mono text-slate-600">{r.verificationStatus}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIstDateTime(r.submittedAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openDetail(r.submissionId)}
                        className="text-xs font-semibold text-[#1e3a5f] hover:underline"
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-5 pb-4">
            <PaginationBar
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onChange={(p) => setPage(p)}
            />
          </div>
        </div>
      )}

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? `Submission ${detail.submission.submissionId}` : 'Submission'}
        maxWidthClass="max-w-2xl"
      >
        {detail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-slate-500">Student</p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {detail.submission.studentName} ({detail.submission.rollNumber})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Score</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
                  {detail.submission.score}/{detail.submission.totalMarks} (
                  {detail.submission.percentage}%)
                </p>
              </div>
              <div>
                <p className="text-slate-500">Time Taken</p>
                <p className="mt-0.5 font-mono text-slate-900 tabular-nums">
                  {formatDurationSeconds(detail.submission.timeTaken)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Counts</p>
                <p className="mt-0.5 font-mono text-slate-900 tabular-nums">
                  {detail.submission.correctCount}✓ / {detail.submission.incorrectCount}✗ /{' '}
                  {detail.submission.unansweredCount}—
                </p>
              </div>
              <div>
                <p className="text-slate-500">Grading / Verification</p>
                <p className="mt-0.5 font-mono text-slate-900">
                  {detail.submission.gradingSource} / {detail.submission.verificationStatus}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Publication Commit</p>
                <p className="mt-0.5 font-mono text-slate-900">
                  {detail.publication?.commitSha?.slice(0, 7) || '—'}
                </p>
              </div>
            </div>

            {Object.keys(detail.submission.categoryBreakdown || {}).length > 0 && (
              <div>
                <h3 className="font-semibold text-slate-900">Category breakdown</h3>
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 text-xs">
                  {Object.entries(detail.submission.categoryBreakdown).map(([k, v]) => (
                    <li key={k} className="flex items-center justify-between px-3 py-2">
                      <span>{k}</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {v.correct}/{v.total}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <Banner tone="info">{detail.note}</Banner>
          </div>
        )}
      </Modal>
    </div>
  );
};
