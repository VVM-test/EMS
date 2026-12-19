import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import { gasCall } from '../../services/gasClient';
import type { IntegrationStatus, SystemSettings } from '../../types/api';
import { Banner, LoadingRows, PageHeader } from '../ui/Feedback';

export const IntegrationsModule: React.FC<{
  token: string;
  isSuperAdmin: boolean;
}> = ({ token, isSuperAdmin }) => {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Super Admin editable repo config
  const [ghOwner, setGhOwner] = useState('');
  const [ghRepo, setGhRepo] = useState('');
  const [ghBranch, setGhBranch] = useState('');
  const [pagesBase, setPagesBase] = useState('');

  // Super Admin editable system settings
  const [leadMin, setLeadMin] = useState('30');
  const [notifEnabled, setNotifEnabled] = useState(true);
  const [defaultInstructions, setDefaultInstructions] = useState('');

  const load = useCallback(async (deep = false) => {
    setLoading(true);
    setError(null);
    try {
      const [intRes, sysRes] = await Promise.all([
        gasCall<IntegrationStatus>('admin/integrations', { op: 'status', deep }, { token }),
        gasCall<SystemSettings>('admin/system', { op: 'get' }, { token }),
      ]);
      setStatus(intRes.data);
      setSettings(sysRes.data);
      const [owner, repo] = (intRes.data.github.repo || '').split('/');
      setGhOwner(owner || '');
      setGhRepo(repo || '');
      setGhBranch(intRes.data.github.branch || '');
      setLeadMin(String(sysRes.data.publishLeadMin));
      setNotifEnabled(sysRes.data.notificationsEnabled);
      setDefaultInstructions(sysRes.data.defaultInstructions || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load integration settings.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load(false);
  }, [load]);

  const testGithub = async () => {
    setBusy('github');
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{ ok: boolean; repo: string; canPush: boolean; message?: string }>(
        'admin/integrations',
        { op: 'testGithub' },
        { token },
      );
      setNotice(
        res.data.ok
          ? `GitHub connected to ${res.data.repo} with push access.`
          : res.data.message || 'GitHub check reported an issue.',
      );
      void load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub connectivity test failed.');
    } finally {
      setBusy(null);
    }
  };

  const testDiscord = async (kind: 'submission' | 'security' | 'system') => {
    setBusy(`discord-${kind}`);
    setError(null);
    setNotice(null);
    try {
      const res = await gasCall<{ kind: string; ok: boolean; error?: string }>(
        'admin/integrations',
        { op: 'testDiscord', kind },
        { token },
      );
      setNotice(
        res.data.ok
          ? `Discord "${kind}" webhook delivered a test message.`
          : `Discord "${kind}" failed: ${res.data.error}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `Discord ${kind} test failed.`);
    } finally {
      setBusy(null);
    }
  };

  const saveRepoConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('repo-save');
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, unknown> = {
        op: 'update',
        githubOwner: ghOwner,
        githubRepo: ghRepo,
        githubBranch: ghBranch,
      };
      if (pagesBase.trim()) payload.pagesBase = pagesBase.trim();
      await gasCall('admin/integrations', payload, { token });
      setNotice('Repository settings updated.');
      void load(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update repository settings.');
    } finally {
      setBusy(null);
    }
  };

  const saveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('sys-save');
    setError(null);
    setNotice(null);
    try {
      await gasCall(
        'admin/system',
        {
          op: 'update',
          publishLeadMin: Number(leadMin),
          notificationsEnabled: notifEnabled,
          defaultInstructions,
        },
        { token },
      );
      setNotice('System settings saved.');
      void load(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update system settings.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations & System"
        description="Verify GitHub, Discord, Drive, and Sheets health. Secrets remain stored exclusively in Apps Script Properties."
        actions={
          <button
            type="button"
            onClick={() => void load(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Deep Check
          </button>
        }
      />

      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="success">{notice}</Banner>}

      {loading && !status ? (
        <LoadingRows rows={5} />
      ) : status ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">GitHub Repository</h2>
                  <p className="mt-1 font-mono text-xs text-slate-600">
                    {status.github.repo} ({status.github.branch})
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold ${
                    status.github.tokenConfigured ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {status.github.tokenConfigured ? 'Token set' : 'Token missing'}
                </span>
              </div>
              {status.github.check && (
                <p className={`text-xs ${status.github.check.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                  Last check: {status.github.check.ok ? 'Push access verified' : status.github.check.error || status.github.check.message}
                </p>
              )}
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void testGithub()}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                {busy === 'github' ? 'Testing…' : 'Test GitHub Connection'}
              </button>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Discord Webhooks</h2>
              <div className="divide-y divide-slate-100 text-sm">
                {(['submission', 'security', 'system'] as const).map((kind) => (
                  <div key={kind} className="flex items-center justify-between py-2.5">
                    <div>
                      <span className="capitalize font-medium text-slate-800">{kind}</span>
                      <span className="mx-2 text-slate-300">·</span>
                      <span
                        className={`text-xs ${
                          status.discord[kind] ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {status.discord[kind] ? 'Configured' : 'Not set'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy !== null || !status.discord[kind]}
                      onClick={() => void testDiscord(kind)}
                      className="text-xs font-semibold text-[#1e3a5f] hover:underline disabled:text-slate-300 disabled:no-underline"
                    >
                      {busy === `discord-${kind}` ? 'Sending…' : 'Send Test'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-base font-semibold text-slate-900">Storage health</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 text-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 sm:border-b-0 sm:border-r sm:pr-6">
                <span className="text-slate-600">Google Drive JSON store</span>
                <span className={`font-semibold ${status.drive.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                  {status.drive.ok ? 'Reachable' : 'Unreachable'}
                </span>
              </div>
              <div className="flex items-center justify-between sm:pl-2">
                <span className="text-slate-600">Google Sheets ledger</span>
                <span className={`font-semibold ${status.sheets.ok ? 'text-emerald-700' : 'text-red-700'}`}>
                  {status.sheets.ok ? 'Reachable' : 'Unreachable'}
                </span>
              </div>
            </div>
          </section>

          {isSuperAdmin && settings && (
            <div className="grid gap-6 lg:grid-cols-2">
              <form
                onSubmit={saveRepoConfig}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
              >
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Repository target (Super Admin)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Changes where atomic question/answer pairs are published.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600">GitHub Owner</label>
                    <input
                      type="text"
                      required
                      value={ghOwner}
                      onChange={(e) => setGhOwner(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1e3a5f] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600">Repository</label>
                    <input
                      type="text"
                      required
                      value={ghRepo}
                      onChange={(e) => setGhRepo(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1e3a5f] focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">Branch</label>
                  <input
                    type="text"
                    required
                    value={ghBranch}
                    onChange={(e) => setGhBranch(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Pages Base URL (optional, must end with /)
                  </label>
                  <input
                    type="url"
                    value={pagesBase}
                    onChange={(e) => setPagesBase(e.target.value)}
                    placeholder="https://vvm-test.github.io/DB-en/"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Repository Settings
                </button>
              </form>

              <form
                onSubmit={saveSystemSettings}
                className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
              >
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    System parameters (Super Admin)
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Backend version {settings.version} · {settings.timezone}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Publish lead time (minutes, 5–240)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    required
                    value={leadMin}
                    onChange={(e) => setLeadMin(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tabular-nums focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={notifEnabled}
                    onChange={(e) => setNotifEnabled(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1e3a5f]"
                  />
                  Enable Discord notifications
                </label>
                <div>
                  <label className="block text-xs font-medium text-slate-600">
                    Default examination instructions
                  </label>
                  <textarea
                    rows={3}
                    value={defaultInstructions}
                    onChange={(e) => setDefaultInstructions(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#1e3a5f] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1e3a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#142842] disabled:opacity-60"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save System Settings
                </button>
              </form>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
