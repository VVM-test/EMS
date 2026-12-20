import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc } from '../../utils.js';

export function mountIntegrations(container, { token, isSuperAdmin, navigate }) {
  const s = { status: null, settings: null, loading: true, busy: null, error: null, notice: null };

  async function load(deep = false) {
    s.loading = true; s.error = null; paint();
    try {
      const [ir, sr] = await Promise.all([
        gasCall('admin/integrations', { op: 'status', deep }, { token }),
        gasCall('admin/system', { op: 'get' }, { token }),
      ]);
      s.status = ir.data;
      s.settings = sr.data;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load integration settings.';
    } finally {
      s.loading = false; paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Integrations & System',
      description: 'Verify GitHub, Discord, Drive, and Sheets health. Secrets stay exclusively in Apps Script Properties.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="int-portal-controls">${ICONS.shieldCheck('icon-sm')} Portal Controls</button>
        <button type="button" class="btn btn-secondary btn-xs" id="int-deep">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Deep Check</button>
      `,
    });

    let body = '';
    if (s.loading && !s.status) body = loadingRowsHtml(5);
    else if (s.status) {
      const [owner = '', repo = ''] = (s.status.github.repo || '').split('/');
      body = `
        <div class="grid-2">
          <section class="card card-pad stack-sm">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 style="font-size:16px;">GitHub Repository</h2>
                <p class="mono text-xs text-muted mt-1">${esc(s.status.github.repo)} (${esc(s.status.github.branch)})</p>
              </div>
              <span class="text-xs fw-600 ${s.status.github.tokenConfigured ? 'st-ok' : 'st-warn'}">${s.status.github.tokenConfigured ? 'Token set' : 'Token missing'}</span>
            </div>
            ${s.status.github.check ? `<p class="text-xs ${s.status.github.check.ok ? 'st-ok' : 'st-err'}">Last check: ${esc(s.status.github.check.ok ? 'Push access verified' : s.status.github.check.error || s.status.github.check.message || 'Issue detected')}</p>` : ''}
            <div><button type="button" class="btn btn-secondary btn-xs" id="btn-test-gh" ${s.busy ? 'disabled' : ''}>${s.busy === 'gh' ? 'Testing…' : 'Test GitHub Connection'}</button></div>
          </section>

          <section class="card card-pad stack-sm">
            <h2 style="font-size:16px;">Discord Webhooks</h2>
            <dl class="kv-list">
              ${['submission', 'security', 'system']
                .map(
                  (k) => `<div class="kv-row" style="padding-left:0;padding-right:0;">
                    <dt><span style="text-transform:capitalize;" class="fw-500">${k}</span> · <span class="text-xs ${s.status.discord[k] ? 'st-ok' : 'text-muted'}">${s.status.discord[k] ? 'Configured' : 'Not set'}</span></dt>
                    <dd><button type="button" class="btn-link" data-discord="${k}" ${s.busy || !s.status.discord[k] ? 'disabled' : ''}>${s.busy === `d-${k}` ? 'Sending…' : 'Send Test'}</button></dd>
                  </div>`,
                )
                .join('')}
            </dl>
          </section>
        </div>

        <section class="card card-pad stack-sm">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 style="font-size:16px;">Storage &amp; Firebase health</h2>
              ${s.status.firebase ? `<p class="mono text-xs text-muted mt-1">Firebase project: ${esc(s.status.firebase.projectId || '—')}</p>` : ''}
            </div>
            ${s.status.firebase ? `<button type="button" class="btn btn-secondary btn-xs" id="btn-test-fb" ${s.busy ? 'disabled' : ''}>${s.busy === 'fb' ? 'Testing…' : 'Test Firebase'}</button>` : ''}
          </div>
          <div class="grid-2 mt-2 text-sm">
            <div class="flex justify-between"><span class="text-muted">Google Drive JSON store</span><span class="fw-600 ${s.status.drive.ok ? 'st-ok' : 'st-err'}">${s.status.drive.ok ? 'Reachable' : 'Unreachable'}</span></div>
            <div class="flex justify-between"><span class="text-muted">Google Sheets ledger</span><span class="fw-600 ${s.status.sheets.ok ? 'st-ok' : 'st-err'}">${s.status.sheets.ok ? 'Reachable' : 'Unreachable'}</span></div>
            ${s.status.firebase ? `<div class="flex justify-between"><span class="text-muted">Firebase Auth &amp; Firestore</span><span class="fw-600 ${s.status.firebase.ok ? 'st-ok' : 'st-warn'}">${s.status.firebase.check ? (s.status.firebase.check.firestoreRulesPending ? 'Reachable (Publish Rules)' : s.status.firebase.ok ? 'Connected' : 'Issue detected') : s.status.firebase.apiKeyConfigured ? 'Configured' : 'Not configured'}</span></div>` : ''}
          </div>
        </section>

        ${
          isSuperAdmin && s.settings
            ? `<div class="grid-2">
                <form class="card card-pad stack-sm" id="repo-form">
                  <div><h2 style="font-size:16px;">Repository target (Super Admin)</h2><p class="text-xs text-muted mt-1">Changes where atomic question/answer pairs are published.</p></div>
                  <div class="grid-2">
                    <div><label class="field-label-sm">GitHub Owner</label><input class="input input-sm mono" name="githubOwner" value="${esc(owner)}" required /></div>
                    <div><label class="field-label-sm">Repository</label><input class="input input-sm mono" name="githubRepo" value="${esc(repo)}" required /></div>
                  </div>
                  <div><label class="field-label-sm">Branch</label><input class="input input-sm mono" name="githubBranch" value="${esc(s.status.github.branch)}" required /></div>
                  <div><label class="field-label-sm">Pages Base URL (optional, ends with /)</label><input class="input input-sm mono" type="url" name="pagesBase" placeholder="https://vvm-test.github.io/DB-en/" /></div>
                  <div><button type="submit" class="btn btn-primary btn-xs">${ICONS.save('icon-sm')} Save Repository Settings</button></div>
                </form>

                <form class="card card-pad stack-sm" id="sys-form">
                  <div><h2 style="font-size:16px;">System parameters (Super Admin)</h2><p class="text-xs text-muted mt-1">Backend version ${esc(s.settings.version)} · ${esc(s.settings.timezone)}</p></div>
                  <div><label class="field-label-sm">Publish lead time (minutes, 5–240)</label><input class="input input-sm tabular" type="number" min="5" max="240" name="publishLeadMin" value="${s.settings.publishLeadMin}" required /></div>
                  <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="notificationsEnabled" ${s.settings.notificationsEnabled ? 'checked' : ''} /> Enable Discord notifications</label>
                  <div><label class="field-label-sm">Default examination instructions</label><textarea class="textarea" rows="3" name="defaultInstructions">${esc(s.settings.defaultInstructions || '')}</textarea></div>
                  <div><button type="submit" class="btn btn-primary btn-xs">${ICONS.save('icon-sm')} Save System Settings</button></div>
                </form>
              </div>`
            : ''
        }
      `;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${body}</div>`;
    container.querySelector('#int-portal-controls')?.addEventListener('click', () => navigate?.('portal-controls'));
    container.querySelector('#int-deep')?.addEventListener('click', () => void load(true));
    container.querySelector('#btn-test-fb')?.addEventListener('click', async () => {
      s.busy = 'fb'; s.error = null; s.notice = null; paint();
      try {
        const res = await gasCall('admin/integrations', { op: 'testFirebase' }, { token });
        if (res.data?.ok) {
          s.notice = `Firebase project ${res.data.projectId} Auth & Firestore are reachable${res.data.firestoreRulesPending ? ' (publish firestore.rules in Firebase Console)' : ''}.`;
        } else {
          s.error = res.data?.authError || res.data?.firestoreError || res.data?.error || 'Firebase connectivity issue detected.';
        }
        void load(true);
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Firebase test failed.';
      } finally { s.busy = null; paint(); }
    });
    container.querySelector('#btn-test-gh')?.addEventListener('click', async () => {
      s.busy = 'gh'; s.error = null; s.notice = null; paint();
      try {
        const res = await gasCall('admin/integrations', { op: 'testGithub' }, { token });
        s.notice = res.data.ok ? `GitHub connected to ${res.data.repo} with push access.` : res.data.message || 'Issue detected.';
        void load(true);
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'GitHub test failed.';
      } finally { s.busy = null; paint(); }
    });
    container.querySelectorAll('[data-discord]').forEach((b) => {
      b.addEventListener('click', async () => {
        const kind = b.dataset.discord;
        s.busy = `d-${kind}`; s.error = null; s.notice = null; paint();
        try {
          const res = await gasCall('admin/integrations', { op: 'testDiscord', kind }, { token });
          s.notice = res.data.ok ? `Discord "${kind}" webhook delivered a test message.` : `Discord "${kind}" failed: ${res.data.error}`;
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Discord test failed.';
        } finally { s.busy = null; paint(); }
      });
    });
    container.querySelector('#repo-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = { op: 'update', githubOwner: fd.get('githubOwner'), githubRepo: fd.get('githubRepo'), githubBranch: fd.get('githubBranch') };
      if (String(fd.get('pagesBase') || '').trim()) payload.pagesBase = String(fd.get('pagesBase')).trim();
      try {
        await gasCall('admin/integrations', payload, { token });
        s.notice = 'Repository settings updated.';
        void load(false);
      } catch (err) { s.error = err instanceof Error ? err.message : 'Save failed.'; paint(); }
    });
    container.querySelector('#sys-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await gasCall('admin/system', { op: 'update', publishLeadMin: Number(fd.get('publishLeadMin')), notificationsEnabled: fd.get('notificationsEnabled') === 'on', defaultInstructions: fd.get('defaultInstructions') }, { token });
        s.notice = 'System settings saved.';
        void load(false);
      } catch (err) { s.error = err instanceof Error ? err.message : 'Save failed.'; paint(); }
    });
  }

  void load(false);
}
