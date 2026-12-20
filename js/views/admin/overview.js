import { getPortalSettings } from '../../config.js';
import { listAllLinkedEmails } from '../../email-links.js';
import { auth, getFirestoreConnectionStatus } from '../../firebase.js';
import {
  exchangeFirebaseTokenForGas,
  getFirestoreFreeTierMetrics,
  getStudentCountsFromFirestore,
} from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime, statusClass } from '../../utils.js';

export function mountOverview(container, { token, isSuperAdmin, getBackend, attachGasToken, navigate }) {
  let data = null;
  let fsCounts = null;
  let loading = true;
  let error = null;

  async function load() {
    loading = true;
    error = null;
    paint();
    try {
      let activeToken = token;
      if (!activeToken && auth.currentUser) {
        const ex = await exchangeFirebaseTokenForGas(auth.currentUser, 'admin');
        if (ex?.token) {
          attachGasToken?.(ex.token, ex.expiresAt);
          return;
        }
      }
      const [counts, gasRes] = await Promise.all([
        getStudentCountsFromFirestore().catch(() => null),
        activeToken ? gasCall('admin/dashboard', {}, { token: activeToken }) : Promise.resolve(null),
      ]);
      fsCounts = counts;
      if (gasRes?.data) data = gasRes.data;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load dashboard overview.';
    } finally {
      loading = false;
      paint();
    }
  }

  function paint() {
    const ps = getPortalSettings();
    const fbConn = getFirestoreConnectionStatus();
    const linkedEmailCount = fsCounts?.linkedEmails ?? listAllLinkedEmails().length;
    const activeStudents = fsCounts?.active ?? data?.totals?.activeStudents ?? 0;
    const totalStudents = fsCounts?.total ?? data?.totals?.students ?? 0;

    const header = pageHeaderHtml({
      title: 'Overview',
      description: isSuperAdmin
        ? 'Super Admin command center — Firebase accounts & policies paired with Apps Script exams and backups.'
        : 'Live operational totals, integration readiness, and recent audit activity.',
      actionsHtml: `<button type="button" class="btn btn-secondary btn-xs" id="ov-refresh">${ICONS.refresh(loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>`,
    });

    const quickBar = `
      <section class="card card-pad-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs fw-600 text-muted">Quick Actions</span>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="btn btn-secondary btn-xs" data-nav="tests">${ICONS.fileText('icon-sm')} Tests</button>
            <button type="button" class="btn btn-secondary btn-xs" data-nav="schedules">${ICONS.calendar('icon-sm')} Scheduler</button>
            <button type="button" class="btn btn-secondary btn-xs" data-nav="students">${ICONS.users('icon-sm')} Students &amp; Emails</button>
            <button type="button" class="btn btn-secondary btn-xs" data-nav="results">${ICONS.clipboard('icon-sm')} Results</button>
            <button type="button" class="btn btn-secondary btn-xs" data-nav="portal-controls">${ICONS.shieldCheck('icon-sm')} Portal Controls</button>
            ${
              isSuperAdmin
                ? `<button type="button" class="btn btn-primary btn-xs" data-nav="accounts">${ICONS.shield('icon-sm')} Admin Accounts</button>
                   <button type="button" class="btn btn-secondary btn-xs" data-nav="backups">${ICONS.database('icon-sm')} Backups</button>`
                : ''
            }
          </div>
        </div>
      </section>
    `;

    let body = '';
    if (loading && !data && !fsCounts) {
      body = loadingRowsHtml(6);
    } else {
      const metrics = [
        { label: 'Active students (Firebase)', val: activeStudents, sub: `${totalStudents} total · ${linkedEmailCount} Gmails`, nav: 'students' },
        { label: 'Total tests', val: data ? data.totals.examinations : '—', sub: data ? `${data.totals.draftTests} drafts` : 'Connect Exam Engine', nav: 'tests' },
        { label: 'Scheduled exams', val: data ? data.totals.scheduledTests : '—', sub: data ? `${data.totals.completedExaminations} completed` : 'Connect Exam Engine', nav: 'schedules' },
        { label: 'Submissions', val: data ? data.totals.submissions : '—', sub: data ? `${data.totals.publishedTests} publications` : 'Connect Exam Engine', nav: 'results' },
      ];
      const discordList = data
        ? [
            data.integrations.discord.submission && 'Submissions',
            data.integrations.discord.security && 'Security',
            data.integrations.discord.system && 'System',
          ]
            .filter(Boolean)
            .join(', ')
        : '';

      body = `
        <div class="grid-4">
          ${metrics
            .map(
              (m) => `<button type="button" class="kpi-card" data-nav="${m.nav}">
                <div class="flex items-center justify-between gap-2 w-full">
                  <div class="kpi-label">${esc(m.label)}</div>
                  <span class="text-muted">${ICONS.arrowRight('icon-sm')}</span>
                </div>
                <div class="kpi-value">${m.val}</div>
                <div class="kpi-sub tabular">${esc(m.sub)}</div>
              </button>`,
            )
            .join('')}
        </div>

        ${
          !token
            ? bannerHtml(
                'info',
                `Signed in via Firebase Auth &amp; Firestore${getBackend?.()?.version ? ` (Apps Script deployment detected: <span class="mono">v${esc(getBackend().version)}</span>)` : ''}. To connect Google Drive, Sheets, GitHub, and Discord telemetry automatically with Google Sign-In, redeploy <span class="mono">Code.gs (v1.4.0)</span> on your existing Apps Script deployment or <button type="button" class="btn-link" data-nav="integrations">connect manually</button>.`,
              )
            : ''
        }

        <div class="grid-7-5 stack-sm" style="margin-top:0;">
          <section class="card" style="overflow:hidden;">
            <div class="card-header">
              <h2 class="text-sm fw-600">Recent activity</h2>
              <button type="button" class="btn-link" data-nav="audit-logs">View all logs</button>
            </div>
            ${
              !data || data.recentActivity.length === 0
                ? `<p class="text-sm text-muted" style="padding:28px 20px;">${token ? 'No audit entries recorded yet.' : 'Open Audit Logs to view Firebase authentication & account activity.'}</p>`
                : `<div class="table-scroll"><table class="data-table compact">
                    <thead><tr><th>Action</th><th>Target</th><th>Outcome</th><th class="text-right">Time</th></tr></thead>
                    <tbody>
                      ${data.recentActivity
                        .map(
                          (e) => `<tr>
                            <td class="mono">${esc(e.action)}</td>
                            <td class="text-muted truncate" style="max-width:160px;">${esc(e.target || '—')}</td>
                            <td class="fw-600 ${statusClass(e.outcome)}">${esc(e.outcome)}</td>
                            <td class="text-right text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(e.timestamp))}</td>
                          </tr>`,
                        )
                        .join('')}
                    </tbody>
                  </table></div>`
            }
          </section>

          <section class="card" style="margin-top:0;">
            <div class="card-header">
              <h2 class="text-sm fw-600">Service &amp; Policy Status</h2>
              <button type="button" class="btn-link" data-nav="${isSuperAdmin ? 'portal-controls' : 'integrations'}">${isSuperAdmin ? 'Edit Controls' : 'Manage'}</button>
            </div>
            <dl class="kv-list">
              <div class="kv-row"><dt class="text-muted">Storage Tier</dt><dd class="mono text-xs st-ok">Firebase Hot + Drive Unlimited Cold</dd></div>
              <div class="kv-row"><dt class="text-muted">Free-Tier Shield</dt><dd class="mono text-xs st-ok">${getFirestoreFreeTierMetrics().readsPrevented} reads protected</dd></div>
              <div class="kv-row"><dt class="text-muted">Firebase Auth &amp; Firestore</dt><dd class="fw-600 ${fbConn.checked ? (fbConn.ok && !fbConn.rulesPending ? 'st-ok' : 'st-warn') : 'text-muted'}">${fbConn.checked ? (fbConn.ok ? (fbConn.rulesPending ? 'Connected (Publish Rules)' : 'Connected') : 'Offline') : 'Initializing'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Apps Script Exam Engine</dt><dd class="fw-600 ${data ? 'st-ok' : getBackend?.()?.reachable ? 'st-warn' : 'text-muted'}">${data ? `Connected (${esc(data.version || 'OK')})` : getBackend?.()?.reachable ? `v${esc(getBackend().version || '?')} · Engine Auth Required` : 'Checking…'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Google Drive store</dt><dd class="fw-600 ${data ? (data.integrations.drive.ok ? 'st-ok' : 'st-err') : 'text-muted'}">${data ? (data.integrations.drive.ok ? 'Connected' : 'Unreachable') : 'Pending Engine Auth'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Google Sheets ledger</dt><dd class="fw-600 ${data ? (data.integrations.sheets.ok ? 'st-ok' : 'st-err') : 'text-muted'}">${data ? (data.integrations.sheets.ok ? 'Connected' : 'Unreachable') : 'Pending Engine Auth'}</dd></div>
              <div class="kv-row"><dt class="text-muted">GitHub publishing token</dt><dd class="fw-600 ${data ? (data.integrations.github.tokenConfigured ? 'st-ok' : 'st-warn') : 'text-muted'}">${data ? (data.integrations.github.tokenConfigured ? 'Configured' : 'Missing') : 'Pending Engine Auth'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Discord webhooks</dt><dd class="text-xs text-muted">${esc(discordList || (data ? 'None configured' : 'Pending Engine Auth'))}</dd></div>
              <div class="kv-row"><dt class="text-muted">Max Sneak-Outs / Gmails</dt><dd class="mono text-xs fw-600">${ps.maxSneakOuts} switches · ${ps.maxLinkedEmails} Gmails</dd></div>
              <div class="kv-row"><dt class="text-muted">Google Gate / OS Gate</dt><dd class="mono text-xs">${ps.requireGoogleGate ? 'Google ON' : 'Google OFF'} · ${ps.enforceOsGate ? 'OS Strict' : 'Desktop OK'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Cookie Login / No-Answers</dt><dd class="mono text-xs">${ps.allowCookieLogin ? 'Cookie ON' : 'Cookie OFF'} · ${ps.strictNoAnswers ? 'Hidden' : 'Shown'}</dd></div>
              ${data ? `<div class="kv-row"><dt class="text-muted">Repository target</dt><dd class="mono text-xs">${esc(data.integrations.github.repo)} (${esc(data.integrations.github.branch)})</dd></div>` : ''}
            </dl>
          </section>
        </div>
      `;
    }

    container.innerHTML = `<div class="stack">${header}${quickBar}${error ? bannerHtml('error', esc(error)) : ''}${body}</div>`;
    container.querySelector('#ov-refresh')?.addEventListener('click', () => void load());
    container.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => navigate(el.dataset.nav));
    });
  }

  void load();
}
