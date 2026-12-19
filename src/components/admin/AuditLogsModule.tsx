import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { AuditEntry } from '../../types/api';
import { formatIstDateTime, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';

export const AuditLogsModule: React.FC<{ token: string }> = ({ token }) => {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [scope, setScope] = useState<'all' | 'own'>('own');
  const [limit, setLimit] = useState(100);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await gasCall<{ entries: AuditEntry[]; scope: 'all' | 'own' }>(
        'admin/audit-logs',
        { limit },
        { token },
      );
      setEntries(res.data.entries || []);
      setScope(res.data.scope);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, [token, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = entries.filter((e) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return (
      e.action.toLowerCase().includes(q) ||
      e.actorId.toLowerCase().includes(q) ||
      e.target.toLowerCase().includes(q) ||
      e.detail.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description={
          scope === 'all'
            ? 'Showing system-wide audit records (Super Admin view).'
            : 'Showing your own account audit records (Admin scope).'
        }
        actions={
          <div className="flex items-center gap-2">
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value={50}>Latest 50</option>
              <option value={100}>Latest 100</option>
              <option value={250}>Latest 250</option>
              <option value={500}>Latest 500</option>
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

      <div className="relative max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter action, actor, or target…"
          className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#1e3a5f] focus:outline-none"
        />
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : visible.length === 0 ? (
        <EmptyState
          title="No audit entries found"
          description="Operational actions will be recorded here automatically."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp (IST)</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Outcome</th>
                  <th className="px-4 py-3">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((e, i) => (
                  <tr key={`${e.timestamp}-${i}`} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIstDateTime(e.timestamp)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                      {e.actorType}: {e.actorId}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                      {e.action}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">{e.target || '—'}</td>
                    <td className={`px-4 py-2.5 font-semibold ${statusColorClass(e.outcome)}`}>
                      {e.outcome}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 max-w-xs truncate">
                      {e.detail || '—'}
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
