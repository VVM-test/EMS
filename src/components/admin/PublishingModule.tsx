import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, RefreshCw } from 'lucide-react';
import { ENV } from '../../config/env';
import { gasCall } from '../../services/gasClient';
import type { PublicationRecord } from '../../types/api';
import { formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';

export const PublishingModule: React.FC<{ token: string }> = ({ token }) => {
  const [publications, setPublications] = useState<PublicationRecord[]>([]);
  const [current, setCurrent] = useState<PublicationRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await gasCall<{
        publications: PublicationRecord[];
        current: PublicationRecord | null;
      }>('admin/tests/publish', { op: 'history' }, { token });
      setPublications(res.data.publications || []);
      setCurrent(res.data.current || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load publishing status.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleVerify = async (publicationId: string) => {
    setVerifyingId(publicationId);
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{ publicationId: string; visible: boolean; note: string }>(
        'admin/tests/publish',
        { op: 'verify', publicationId },
        { token },
      );
      setNotice(
        `${publicationId}: ${res.data.visible ? 'Visible on public CDN.' : 'Not yet propagated.'} ${res.data.note}`,
      );
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Visibility check failed.');
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Repository Publishing"
        description="Atomic two-file commits (questions.txt and answers.txt only) to VVM-test/DB-en and CDN visibility verification."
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
      {notice && <Banner tone="info">{notice}</Banner>}

      {current && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Latest published pair ·{' '}
                <span className={current.visible ? 'text-emerald-700' : 'text-amber-700'}>
                  {current.visible ? 'Visible on Pages CDN' : 'Pending CDN propagation'}
                </span>
              </p>
              <h2 className="mt-1 text-xl font-semibold text-slate-900">{current.title}</h2>
              <p className="mt-1 font-mono text-xs text-slate-500">
                {current.publicationId} · Commit {current.commitSha?.slice(0, 7) || '—'} ·{' '}
                {current.questionCount} questions
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={ENV.DB_REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Open DB-en
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                disabled={verifyingId === current.publicationId}
                onClick={() => void handleVerify(current.publicationId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#142842] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {verifyingId === current.publicationId ? 'Checking…' : 'Verify Visibility'}
              </button>
            </div>
          </div>
          <div className="mt-5 grid gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-2">
            <div>
              <p className="text-slate-500">questions.txt SHA-256</p>
              <p className="mt-0.5 break-all font-mono text-slate-800">{current.questionsSha256}</p>
            </div>
            <div>
              <p className="text-slate-500">answers.txt SHA-256</p>
              <p className="mt-0.5 break-all font-mono text-slate-800">{current.answersSha256}</p>
            </div>
          </div>
        </section>
      )}

      {loading ? (
        <LoadingRows rows={4} />
      ) : publications.length === 0 ? (
        <EmptyState
          title="No publications yet"
          description="Publish a validated test from the Test Workspace or allow a scheduled window to publish automatically."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Publication</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Commit</th>
                  <th className="px-4 py-3">Public visibility</th>
                  <th className="px-4 py-3">Started</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {publications.map((p) => (
                  <tr key={p.publicationId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-900">{p.title}</p>
                      <p className="font-mono text-xs text-slate-500">{p.publicationId}</p>
                      {p.error && <p className="mt-0.5 text-xs text-red-700">{p.error}</p>}
                    </td>
                    <td className={`px-4 py-3 text-xs font-semibold ${statusColorClass(p.status)}`}>
                      {p.status}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {p.commitSha ? p.commitSha.slice(0, 7) : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className={p.visible ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                        {p.visible ? 'Verified' : 'Pending'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIstDateTime(p.startedAt)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {p.status === 'PUBLISHED' && (
                        <button
                          type="button"
                          disabled={verifyingId === p.publicationId}
                          onClick={() => void handleVerify(p.publicationId)}
                          className="text-xs font-semibold text-[#1e3a5f] hover:underline disabled:opacity-50"
                        >
                          {verifyingId === p.publicationId ? 'Checking…' : 'Check CDN'}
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
    </div>
  );
};
