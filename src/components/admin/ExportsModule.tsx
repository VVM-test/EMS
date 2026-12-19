import React, { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { ExportCsvResponse, TestSummary } from '../../types/api';
import { triggerCsvDownload } from '../../utils/format';
import { Banner, PageHeader } from '../ui/Feedback';

export const ExportsModule: React.FC<{ token: string }> = ({ token }) => {
  const [tests, setTests] = useState<TestSummary[]>([]);
  const [testId, setTestId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    gasCall<{ tests: TestSummary[] }>('admin/tests', { op: 'list' }, { token })
      .then((res) => setTests(res.data.tests || []))
      .catch(() => {});
  }, [token]);

  const handleExport = async (kind: 'results' | 'students') => {
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = { kind };
      if (kind === 'results') {
        if (testId) payload.testId = testId;
        if (from) payload.from = from;
        if (to) payload.to = to;
      }
      const res = await gasCall<ExportCsvResponse>('admin/exports', payload, { token });
      triggerCsvDownload(res.data.filename, res.data.content, res.data.mimeType);
      setNotice(`Downloaded ${res.data.filename} (${res.data.rows} rows).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Export Centre"
        description="Generate Excel-safe UTF-8 CSV exports with formula-injection protection directly from the backend."
      />

      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Results CSV</h2>
            <p className="mt-1 text-sm text-slate-500">
              Exports submission ledger rows including gradingSource and verificationStatus columns.
            </p>
          </div>
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600">Test filter</label>
              <select
                value={testId}
                onChange={(e) => setTestId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
              >
                <option value="">All examinations</option>
                {tests.map((t) => (
                  <option key={t.testId} value={t.testId}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600">From date</label>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600">To date</label>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
                />
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void handleExport('results')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            {busy === 'results' ? 'Exporting…' : 'Download Results CSV'}
          </button>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Student Roster CSV</h2>
            <p className="mt-1 text-sm text-slate-500">
              Exports non-secret student metadata (studentId, rollNumber, name, active status,
              createdAt, lastLoginAt). Password hashes are never exported.
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleExport('students')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              {busy === 'students' ? 'Exporting…' : 'Download Students CSV'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
