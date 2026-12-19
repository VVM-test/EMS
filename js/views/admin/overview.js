import { getPortalSettings } from '../../config.js';
import { listAllLinkedEmails } from '../../email-links.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime, statusClass } from '../../utils.js';

export function mountOverview(container, { token, isSuperAdmin, navigate }) {
  let data = null;
  let loading = true;
  let error = null;

  async function load() {
    loading = true;
    error = null;
    paint();
    try {
      const res = await gasCall('admin/dashboard', {}, { token });
      data = res.data;
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load dashboard overview.';
    } finally {
      loading = false;
      paint();
    }
  }

  function paint() {
    const ps = getPortalSettings();
    const linkedEmailCount = listAllLinkedEmails().length;
    const header = pageHeaderHtml({
      title: 'Overview',
      description: isSuperAdmin
        ? 'Super Admin command center — full control over tests, schedules, students, emails, policies, and backups.'
        : 'Live operational totals, integration readiness, and recent audit activity.',
      actionsHtml: `<button type="button" class="btn btn-secondary btn-xs" id="ov-refresh">${ICONS.refresh(loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>`,
    });

    const quickBar = `
      <section class="card card-pad-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-xs fw-600 text-muted" style="text-transform:uppercase;letter-spacing:0.04em;">Quick Controls</span>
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
    if (loading && !data) body = loadingRowsHtml(6);
    else if (data) {
      const metrics = [
        { label: 'Active students', val: data.totals.activeStudents, sub: `${data.totals.students} total · ${linkedEmailCount} Gmails`, nav: 'students' },
        { label: 'Total tests', val: data.totals.examinations, sub: `${data.totals.draftTests} drafts`, nav: 'tests' },
        { label: 'Scheduled exams', val: data.totals.scheduledTests, sub: `${data.totals.completedExaminations} completed`, nav: 'schedules' },
        { label: 'Submissions', val: data.totals.submissions, sub: `${data.totals.publishedTests} publications`, nav: 'results' },
      ];
      const discordList = [
        data.integrations.discord.submission && 'Submissions',
        data.integrations.discord.security && 'Security',
        data.integrations.discord.system && 'System',
      ]
        .filter(Boolean)
        .join(', ');

      body = `
        <div class="grid-4">
          ${metrics
            .map(
              (m) => `<button type="button" class="kpi-card" data-nav="${m.nav}">
                <div class="kpi-label">${esc(m.label)}</div>
                <div class="kpi-value">${m.val}</div>
                <div class="kpi-sub tabular">${esc(m.sub)}</div>
              </button>`,
            )
            .join('')}
        </div>

        <div class="grid-7-5 stack-sm" style="margin-top:0;">
          <section class="card" style="overflow:hidden;">
            <div class="card-header">
              <h2 class="text-sm fw-600">Recent activity</h2>
              <button type="button" class="btn-link" data-nav="audit-logs">View all logs</button>
            </div>
            ${
              data.recentActivity.length === 0
                ? `<p class="text-sm text-muted" style="padding:28px 20px;">No audit entries recorded yet.</p>`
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
              <div class="kv-row"><dt class="text-muted">Google Drive store</dt><dd class="fw-600 ${data.integrations.drive.ok ? 'st-ok' : 'st-err'}">${data.integrations.drive.ok ? 'Connected' : 'Unreachable'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Google Sheets ledger</dt><dd class="fw-600 ${data.integrations.sheets.ok ? 'st-ok' : 'st-err'}">${data.integrations.sheets.ok ? 'Connected' : 'Unreachable'}</dd></div>
              <div class="kv-row"><dt class="text-muted">GitHub publishing token</dt><dd class="fw-600 ${data.integrations.github.tokenConfigured ? 'st-ok' : 'st-warn'}">${data.integrations.github.tokenConfigured ? 'Configured' : 'Missing'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Discord webhooks</dt><dd class="text-xs text-muted">${esc(discordList || 'None configured')}</dd></div>
              <div class="kv-row"><dt class="text-muted">Max Sneak-Outs / Gmails</dt><dd class="mono text-xs fw-600">${ps.maxSneakOuts} switches · ${ps.maxLinkedEmails} Gmails</dd></div>
              <div class="kv-row"><dt class="text-muted">Google Gate / OS Gate</dt><dd class="mono text-xs">${ps.requireGoogleGate ? 'Google ON' : 'Google OFF'} · ${ps.enforceOsGate ? 'OS Strict' : 'Desktop OK'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Cookie Login / No-Answers</dt><dd class="mono text-xs">${ps.allowCookieLogin ? 'Cookie ON' : 'Cookie OFF'} · ${ps.strictNoAnswers ? 'Hidden' : 'Shown'}</dd></div>
              <div class="kv-row"><dt class="text-muted">Repository target</dt><dd class="mono text-xs">${esc(data.integrations.github.repo)} (${esc(data.integrations.github.branch)})</dd></div>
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
