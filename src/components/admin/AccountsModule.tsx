import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { AdminUser } from '../../types/api';
import { formatIstDateTime } from '../../utils/format';
import { Banner, LoadingRows, PageHeader } from '../ui/Feedback';
import { Modal } from '../ui/Modal';

export const AccountsModule: React.FC<{ token: string; currentAdminId: string }> = ({
  token,
  currentAdminId,
}) => {
  const [accounts, setAccounts] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'ADMIN' | 'SUPER_ADMIN'>('ADMIN');
  const [password, setPassword] = useState('');

  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await gasCall<{ accounts: AdminUser[] }>('admin/accounts', { op: 'list' }, { token });
      setAccounts(res.data.accounts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load administrator accounts.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    setError(null);
    setNotice(null);
    try {
      await gasCall(
        'admin/accounts',
        { op: 'create', username, displayName: displayName || username, role, password },
        { token },
      );
      setNotice(`Created ${role} account "${username}".`);
      setCreateOpen(false);
      setUsername('');
      setDisplayName('');
      setPassword('');
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create administrator.');
    } finally {
      setBusyId(null);
    }
  };

  const runOp = async (
    adminId: string,
    op: 'setRole' | 'setActive' | 'revokeSessions',
    extra: Record<string, unknown> = {},
  ) => {
    setBusyId(adminId);
    setError(null);
    setNotice(null);
    try {
      await gasCall('admin/accounts', { op, adminId, ...extra }, { token });
      setNotice(`Updated account ${adminId}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetPw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusyId(resetTarget.adminId);
    setError(null);
    setNotice(null);
    try {
      await gasCall(
        'admin/accounts',
        { op: 'resetPassword', adminId: resetTarget.adminId, password: resetPassword },
        { token },
      );
      setNotice(`Password reset for ${resetTarget.username}; active sessions revoked.`);
      setResetTarget(null);
      setResetPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Accounts"
        description="Super Admin-only management of administrator roles, status, passwords, and active sessions."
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
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Account
            </button>
          </>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {loading ? (
        <LoadingRows rows={4} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Account</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Login (IST)</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((a) => {
                  const isSelf = a.adminId === currentAdminId;
                  return (
                    <tr key={a.adminId} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-slate-900">
                          {a.displayName} {isSelf ? '(You)' : ''}
                        </p>
                        <p className="font-mono text-xs text-slate-500">{a.username}</p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-slate-800">
                        {a.role}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-xs font-semibold ${
                          a.active ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {a.active ? 'ACTIVE' : 'INACTIVE'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatIstDateTime(a.lastLoginAt)}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(a);
                              setResetPassword('');
                            }}
                            className="text-[#1e3a5f] hover:underline"
                          >
                            Reset PW
                          </button>
                          <button
                            type="button"
                            disabled={busyId === a.adminId}
                            onClick={() => void runOp(a.adminId, 'revokeSessions')}
                            className="text-amber-700 hover:underline"
                          >
                            Revoke
                          </button>
                          {!isSelf && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === a.adminId}
                                onClick={() =>
                                  void runOp(a.adminId, 'setRole', {
                                    role: a.role === 'ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
                                  })
                                }
                                className="text-slate-700 hover:underline"
                              >
                                Make {a.role === 'ADMIN' ? 'Super' : 'Admin'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === a.adminId}
                                onClick={() =>
                                  void runOp(a.adminId, 'setActive', { active: !a.active })
                                }
                                className={
                                  a.active
                                    ? 'text-red-700 hover:underline'
                                    : 'text-emerald-700 hover:underline'
                                }
                              >
                                {a.active ? 'Deactivate' : 'Activate'}
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Admin Account">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Username</label>
            <input
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'ADMIN' | 'SUPER_ADMIN')}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="ADMIN">ADMIN</option>
              <option value="SUPER_ADMIN">SUPER_ADMIN</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">
              Password (min 10 characters)
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              Create Account
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `Reset password: ${resetTarget.username}` : 'Reset password'}
      >
        <form onSubmit={handleResetPw} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">
              New Password (min 10 characters)
            </label>
            <input
              type="password"
              required
              minLength={10}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId !== null}
              className="rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
            >
              Reset Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
