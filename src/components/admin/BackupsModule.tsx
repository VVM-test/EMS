import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { BackupRecord, BackupValidationResult } from '../../types/api';
import { formatBytes, formatIstDateTime } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const BackupsModule: React.FC<{ token: string }> = ({ token }) => {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [kind, setKind] = useState<'full' | 'config' | 'students' | 'drafts' | 'results'>('full');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [validation, setValidation] = useState<{
    backupId: string;
    result: BackupValidationResult;
  } | null>(null);

  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [includeAdmins, setIncludeAdmins] = useState(false);
  const [restoreResults, setRestoreResults] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await gasCall<{ backups: BackupRecord[] }>('admin/backups', { op: 'list' }, { token });
      setBackups(res.data.backups || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load backups.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    setBusy('create');
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{ backupId: string; kind: string; file: string; size: number }>(
        'admin/backups',
        { op: 'create', kind },
        { token },
      );
      setNotice(`Created ${res.data.kind} backup ${res.data.backupId} (${formatBytes(res.data.size)}).`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup creation failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleValidate = async (backupId: string) => {
    setBusy(`val-${backupId}`);
    setError(null);
    try {
      const res = await gasCall<BackupValidationResult>(
        'admin/backups',
        { op: 'validate', backupId },
        { token },
      );
      setValidation({ backupId, result: res.data });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget) return;
    setBusy('restore');
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{
        restored: string[];
        resultRowsAdded: number;
        safetyBackup: string;
      }>(
        'admin/backups',
        {
          op: 'restore',
          backupId: restoreTarget.backupId,
          confirm: confirmText,
          includeAdmins,
          restoreResults,
        },
        { token },
      );
      setNotice(
        `Restored ${res.data.restored.join(', ') || 'no stores'} (+${
          res.data.resultRowsAdded
        } result rows). Safety backup created: ${res.data.safetyBackup}.`,
      );
      setRestoreTarget(null);
      setConfirmText('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Backup & Recovery"
        description="Super Admin-only Google Drive snapshots with SHA-256 checksum validation and safety backups before restore."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="full">Full backup</option>
              <option value="config">Config only</option>
              <option value="students">Students only</option>
              <option value="drafts">Test drafts only</option>
              <option value="results">Results only</option>
            </select>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleCreate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
            >
              <Plus className="h-3.5 w-3.5" />
              {busy === 'create' ? 'Creating…' : 'Create Backup'}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
              aria-label="Refresh backups"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {loading ? (
        <LoadingRows rows={4} />
      ) : backups.length === 0 ? (
        <EmptyState
          title="No backups yet"
          description="Automatic full backups run daily around 02:00 IST once triggers are installed, or create a snapshot now."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Backup ID</th>
                  <th className="px-4 py-3">Kind</th>
                  <th className="px-4 py-3 text-right">Size</th>
                  <th className="px-4 py-3">Created (IST)</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {backups.map((b) => (
                  <tr key={b.backupId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900">
                      {b.backupId}
                    </td>
                    <td className="px-4 py-3 text-xs uppercase text-slate-600">{b.kind}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {formatBytes(b.size)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIstDateTime(b.createdAt)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void handleValidate(b.backupId)}
                          className="text-[#1e3a5f] hover:underline"
                        >
                          {busy === `val-${b.backupId}` ? 'Checking…' : 'Validate'}
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => {
                            setRestoreTarget(b);
                            setConfirmText('');
                            setIncludeAdmins(false);
                            setRestoreResults(true);
                          }}
                          className="text-red-700 hover:underline"
                        >
                          Restore
                        </button>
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
        open={!!validation}
        onClose={() => setValidation(null)}
        title={validation ? `Validation: ${validation.backupId}` : 'Validation'}
      >
        {validation && (
          <div className="space-y-3 text-sm">
            <p className={`font-semibold ${validation.result.valid ? 'text-emerald-700' : 'text-red-700'}`}>
              {validation.result.valid ? 'Checksum and envelopes valid.' : 'Backup validation failed.'}
            </p>
            <p className="text-xs text-slate-600">
              Stores: {validation.result.stores?.join(', ') || 'none'} · Result rows:{' '}
              {validation.result.resultRows ?? 0}
            </p>
            {validation.result.problems.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-red-700">
                {validation.result.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={!!restoreTarget}
        onClose={() => setRestoreTarget(null)}
        title={restoreTarget ? `Restore ${restoreTarget.backupId}` : 'Restore backup'}
        description="A full safety backup will be created automatically before overwriting current stores."
      >
        {restoreTarget && (
          <form onSubmit={handleRestore} className="space-y-4">
            <div className="space-y-2 text-sm text-slate-700">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={restoreResults}
                  onChange={(e) => setRestoreResults(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f]"
                />
                Merge missing result ledger rows
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeAdmins}
                  onChange={(e) => setIncludeAdmins(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f]"
                />
                Also overwrite administrator accounts
              </label>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Type <span className="font-mono font-semibold">RESTORE {restoreTarget.backupId}</span> to confirm
              </label>
              <input
                type="text"
                required
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm focus:border-red-600 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === 'restore' || confirmText !== `RESTORE ${restoreTarget.backupId}`}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {busy === 'restore' ? 'Restoring…' : 'Confirm Restore'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
