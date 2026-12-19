import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Search, Upload } from 'lucide-react';
import { ENV } from '../../config/env';
import { gasCall } from '../../services/gasClient';
import type {
  PaginatedResponse,
  StudentHistoryResponse,
  StudentUser,
} from '../../types/api';
import { formatIstDateTime, parseStudentCsv, statusColorClass } from '../../utils/format';
import { Banner, EmptyState, LoadingRows, PageHeader, PaginationBar } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const StudentsModule: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<PaginatedResponse<StudentUser>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 25,
  });
  const [q, setQ] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create/Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<StudentUser | null>(null);
  const [rollNumber, setRollNumber] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');

  // Temporary password dialog
  const [tempCred, setTempCred] = useState<{ rollNumber: string; password: string } | null>(null);

  // Bulk CSV Import Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<
    Array<{ row: number; ok: boolean; rollNumber?: string; error?: string }>
  >([]);

  // History Modal
  const [historyData, setHistoryData] = useState<StudentHistoryResponse | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { op: 'list', page, pageSize: 25 };
      if (q.trim()) payload.q = q.trim();
      if (activeFilter === 'active') payload.active = true;
      if (activeFilter === 'inactive') payload.active = false;
      const res = await gasCall<PaginatedResponse<StudentUser>>('admin/students', payload, {
        token,
      });
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [token, page, q, activeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('form');
    setError(null);
    setNotice(null);
    try {
      if (editTarget) {
        await gasCall(
          'admin/students',
          { op: 'update', studentId: editTarget.studentId, rollNumber, name },
          { token },
        );
        setNotice(`Updated student ${rollNumber}.`);
      } else {
        await gasCall(
          'admin/students',
          { op: 'create', rollNumber, name, password },
          { token },
        );
        setNotice(`Created student ${rollNumber}.`);
      }
      setFormOpen(false);
      setEditTarget(null);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save student.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (s: StudentUser) => {
    setBusyId(s.studentId);
    setError(null);
    setNotice(null);
    try {
      await gasCall(
        'admin/students',
        { op: 'setActive', studentId: s.studentId, active: !s.active },
        { token },
      );
      setNotice(`${!s.active ? 'Reactivated' : 'Deactivated'} ${s.rollNumber}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPassword = async (s: StudentUser) => {
    setBusyId(s.studentId);
    setError(null);
    try {
      const res = await gasCall<{ studentId: string; temporaryPassword?: string }>(
        'admin/students',
        { op: 'resetPassword', studentId: s.studentId },
        { token },
      );
      if (res.data.temporaryPassword) {
        setTempCred({ rollNumber: s.rollNumber, password: res.data.temporaryPassword });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenHistory = async (s: StudentUser) => {
    setBusyId(s.studentId);
    setError(null);
    try {
      const res = await gasCall<StudentHistoryResponse>(
        'admin/students',
        { op: 'history', studentId: s.studentId },
        { token },
      );
      setHistoryData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load student history.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkImport = async () => {
    const rows = parseStudentCsv(importText).filter((r) => r.rollNumber || r.name || r.password);
    if (rows.length === 0) {
      setError('No student rows detected. Provide CSV lines as rollNumber,name,password.');
      return;
    }

    setBusyId('import');
    setError(null);
    setImportSummary([]);
    const allResults: Array<{ row: number; ok: boolean; rollNumber?: string; error?: string }> = [];

    try {
      for (let i = 0; i < rows.length; i += ENV.IMPORT_CHUNK_SIZE) {
        const chunk = rows.slice(i, i + ENV.IMPORT_CHUNK_SIZE);
        setImportProgress(
          `Importing rows ${i + 1}–${Math.min(i + chunk.length, rows.length)} of ${rows.length}…`,
        );
        const res = await gasCall<{
          results: Array<{ row: number; ok: boolean; rollNumber?: string; error?: string }>;
          imported: number;
        }>('admin/students', { op: 'import', rows: chunk }, { token });
        res.data.results.forEach((r) => allResults.push({ ...r, row: r.row + i }));
      }
      setImportSummary(allResults);
      const importedCount = allResults.filter((r) => r.ok).length;
      setNotice(`Imported ${importedCount} of ${allResults.length} students.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk import stopped with an error.');
    } finally {
      setImportProgress(null);
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Students"
        description="Create, update, deactivate, import in 30-row chunks, and inspect student attempt history."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setImportSummary([]);
                setImportText('');
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setEditTarget(null);
                setRollNumber('');
                setName('');
                setPassword('');
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Student
            </button>
          </>
        }
      />

      {error && <Banner tone="error" onDismiss={() => setError(null)}>{error}</Banner>}
      {notice && <Banner tone="success" onDismiss={() => setNotice(null)}>{notice}</Banner>}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-sm flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
            placeholder="Search roll number or name…"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-[#1e3a5f] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-200/70 p-1">
            {(
              [
                ['all', 'All'],
                ['active', 'Active'],
                ['inactive', 'Inactive'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setPage(1);
                  setActiveFilter(val);
                }}
                className={`rounded-md px-3 py-1 text-xs font-medium ${
                  activeFilter === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
            aria-label="Refresh students"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingRows rows={5} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title="No students found"
          description="Add students individually or import them from a CSV file (rollNumber,name,password)."
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Roll Number</th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Login (IST)</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((s) => (
                  <tr key={s.studentId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900">
                      {s.rollNumber}
                    </td>
                    <td className="px-4 py-3 text-slate-800">{s.name}</td>
                    <td
                      className={`px-4 py-3 text-xs font-semibold ${
                        s.active ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {s.active ? 'ACTIVE' : 'INACTIVE'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatIstDateTime(s.lastLoginAt)}
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-3 text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => void handleOpenHistory(s)}
                          className="text-[#1e3a5f] hover:underline"
                        >
                          History
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditTarget(s);
                            setRollNumber(s.rollNumber);
                            setName(s.name);
                            setPassword('');
                            setFormOpen(true);
                          }}
                          className="text-slate-700 hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busyId === s.studentId}
                          onClick={() => void handleResetPassword(s)}
                          className="text-amber-700 hover:underline"
                        >
                          Reset PW
                        </button>
                        <button
                          type="button"
                          disabled={busyId === s.studentId}
                          onClick={() => void handleToggleActive(s)}
                          className={s.active ? 'text-red-700 hover:underline' : 'text-emerald-700 hover:underline'}
                        >
                          {s.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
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

      {/* Add / Edit Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editTarget ? `Edit ${editTarget.rollNumber}` : 'Add Student'}
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Roll Number</label>
            <input
              type="text"
              required
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value)}
              placeholder="e.g. 10B01"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Full Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Student full name"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          {!editTarget && (
            <div>
              <label className="block text-sm font-medium text-slate-700">
                Initial Password (min 8 characters)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'form'}
              className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
            >
              {busyId === 'form' ? 'Saving…' : editTarget ? 'Save Changes' : 'Create Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* One-time temporary password modal */}
      <Modal
        open={!!tempCred}
        onClose={() => setTempCred(null)}
        title="Temporary password generated"
        description="Copy this password now. It is hashed on the server and will not be shown again."
      >
        {tempCred && (
          <div className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-sm">
              <p className="text-slate-500">Roll: <span className="text-slate-900">{tempCred.rollNumber}</span></p>
              <p className="mt-1 text-slate-500">
                Password: <span className="font-semibold text-slate-900 select-all">{tempCred.password}</span>
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setTempCred(null)}
                className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => busyId !== 'import' && setImportOpen(false)}
        title="Bulk Student CSV Import"
        description="Columns: rollNumber,name,password (minimum 8-character password). Automatically chunked in batches of 30."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex justify-end">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
              Choose CSV File
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setImportText(String(reader.result || ''));
                  reader.readAsText(file);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <textarea
            rows={8}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={`rollNumber,name,password\n10B01,Student Name,Pass@1234`}
            className="custom-scroll w-full rounded-lg border border-slate-300 p-3 font-mono text-xs focus:border-[#1e3a5f] focus:outline-none"
          />
          {importProgress && <Banner tone="info">{importProgress}</Banner>}
          {importSummary.length > 0 && (
            <div className="custom-scroll max-h-48 overflow-y-auto rounded-lg border border-slate-200 p-3 text-xs">
              {importSummary.map((r) => (
                <p
                  key={`${r.row}-${r.rollNumber}`}
                  className={r.ok ? 'text-emerald-700' : 'text-red-700'}
                >
                  Row {r.row}: {r.ok ? `Imported ${r.rollNumber}` : r.error}
                </p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              disabled={busyId === 'import'}
              onClick={() => setImportOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busyId === 'import' || !importText.trim()}
              onClick={() => void handleBulkImport()}
              className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
            >
              {busyId === 'import' ? 'Importing…' : 'Run Import'}
            </button>
          </div>
        </div>
      </Modal>

      {/* History Modal */}
      <Modal
        open={!!historyData}
        onClose={() => setHistoryData(null)}
        title={
          historyData
            ? `${historyData.student.name} (${historyData.student.rollNumber})`
            : 'Student History'
        }
        maxWidthClass="max-w-2xl"
      >
        {historyData && (
          <div className="space-y-5 text-sm">
            <div>
              <h3 className="font-semibold text-slate-900">Eligibility</h3>
              {historyData.eligibility.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No active or upcoming schedules.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {historyData.eligibility.map((e) => (
                    <li key={e.scheduleId} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="font-medium text-slate-800">{e.testTitle}</span>
                      <span className={statusColorClass(e.attemptStatus)}>
                        {e.eligible ? 'Eligible' : 'Ineligible'} · {e.attemptStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-semibold text-slate-900">Results ({historyData.results.length})</h3>
              {historyData.results.length === 0 ? (
                <p className="mt-1 text-xs text-slate-500">No recorded results.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {historyData.results.map((r) => (
                    <li key={r.submissionId} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span>{r.testId} · {formatIstDateTime(r.submittedAt)}</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {r.score}/{r.totalMarks} ({r.percentage}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
