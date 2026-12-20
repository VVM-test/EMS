import {
  getFirestoreFreeTierMetrics,
  invalidateFirestoreCache,
  offloadFirestoreToDrive,
} from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, loadingRowsHtml, pageHeaderHtml } from '../../ui.js';
import { esc, formatBytes, formatIstDateTime } from '../../utils.js';

export function mountIntegrations(container, { token, isSuperAdmin, currentAdminId, currentAdminUid, currentAdminEmail, navigate }) {
  const actor = { type: 'admin', id: currentAdminId, uid: currentAdminUid, email: currentAdminEmail };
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
    const quota = getFirestoreFreeTierMetrics();
    const header = pageHeaderHtml({
      title: 'Integrations & System Architecture',
      description: 'Dual-Tier Cloud Architecture: hot sessions in Firebase Spark Free Tier, unlimited heavy storage offloaded to Google Drive & Sheets.',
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
        <!-- Dual-Tier Cloud Architecture & Free-Tier Quota Optimizer -->
        <section class="card card-pad stack-sm">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div class="flex items-center gap-2">
                <h2 style="font-size:16px;">Cloud Storage &amp; Free-Tier Quota Shield</h2>
                <span class="storage-tier-badge hot">Spark Tier Shield Active</span>
              </div>
              <p class="text-xs text-muted mt-1">
                Optimized to keep Firestore usage 100% free (50k daily reads / 1GB cap) by serving cached reads and offloading heavy exam files, backups, and archives to Google Drive.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-cache" ${s.busy ? 'disabled' : ''}>${ICONS.refresh('icon-sm')} Flush Read Cache</button>
              <button type="button" class="btn btn-primary btn-xs" id="btn-offload-drive" ${s.busy ? 'disabled' : ''}>${ICONS.upload('icon-sm')} ${s.busy === 'offload' ? 'Offloading to Drive…' : 'Offload Snapshot to Drive'}</button>
            </div>
          </div>

          <div class="grid-4 mt-3">
            <div class="storage-tier-card">
              <div>
                <div class="flex justify-between items-center">
                  <span class="storage-tier-badge hot">Hot Tier</span>
                  <span class="text-xs fw-600 ${s.status.firebase?.ok ? 'st-ok' : 'st-warn'}">${s.status.firebase?.ok ? 'Online' : 'Pending'}</span>
                </div>
                <div class="fw-600 text-sm mt-2">Firebase Firestore</div>
                <p class="text-xs text-muted mt-1">Auth, session security &amp; rapid student lookups.</p>
              </div>
              <div class="stack-xs pt-2" style="border-top:1px solid var(--border);">
                <div class="storage-quota-row"><span class="text-muted">Reads Protected:</span><strong class="mono st-ok tabular">${quota.readsPrevented}</strong></div>
                <div class="storage-quota-row"><span class="text-muted">Reads Executed:</span><span class="mono tabular">${quota.readsExecuted} / 50k</span></div>
                <div class="storage-quota-row"><span class="text-muted">Memory Cache:</span><span class="mono tabular">${quota.cachedKeysCount} keys</span></div>
              </div>
            </div>

            <div class="storage-tier-card">
              <div>
                <div class="flex justify-between items-center">
                  <span class="storage-tier-badge cold">Cold Tier</span>
                  <span class="text-xs fw-600 ${s.status.drive.ok ? 'st-ok' : 'st-err'}">${s.status.drive.ok ? 'Connected' : 'Offline'}</span>
                </div>
                <div class="fw-600 text-sm mt-2">Google Drive Store</div>
                <p class="text-xs text-muted mt-1">Infinite storage for test banks, question papers &amp; snapshots.</p>
              </div>
              <div class="stack-xs pt-2" style="border-top:1px solid var(--border);">
                <div class="storage-quota-row"><span class="text-muted">Folder Config:</span><span class="mono text-xs st-ok">ROOT_FOLDER_ID</span></div>
                <div class="storage-quota-row"><span class="text-muted">Cost:</span><span class="mono text-xs fw-600 st-ok">0 Firebase Bills</span></div>
                <div class="storage-quota-row"><span class="text-muted">Drive Archive:</span><span class="mono text-xs">${quota.lastOffloadToDrive ? 'Saved' : 'Ready'}</span></div>
              </div>
            </div>

            <div class="storage-tier-card">
              <div>
                <div class="flex justify-between items-center">
                  <span class="storage-tier-badge ledger">Ledger Tier</span>
                  <span class="text-xs fw-600 ${s.status.sheets.ok ? 'st-ok' : 'st-err'}">${s.status.sheets.ok ? 'Connected' : 'Offline'}</span>
                </div>
                <div class="fw-600 text-sm mt-2">Google Sheets Ledger</div>
                <p class="text-xs text-muted mt-1">Immutable submission records &amp; audit trails up to 10M cells.</p>
              </div>
              <div class="stack-xs pt-2" style="border-top:1px solid var(--border);">
                <div class="storage-quota-row"><span class="text-muted">Ledger Sheet:</span><span class="mono text-xs st-ok">RESULTS_SHEET_ID</span></div>
                <div class="storage-quota-row"><span class="text-muted">Integrity:</span><span class="mono text-xs">SHA-256 HMAC</span></div>
                <div class="storage-quota-row"><span class="text-muted">Auto-Append:</span><span class="mono text-xs st-ok">Active</span></div>
              </div>
            </div>

            <div class="storage-tier-card">
              <div>
                <div class="flex justify-between items-center">
                  <span class="storage-tier-badge edge">Edge CDN</span>
                  <span class="text-xs fw-600 ${s.status.github.tokenConfigured ? 'st-ok' : 'st-warn'}">${s.status.github.tokenConfigured ? 'Connected' : 'Token unset'}</span>
                </div>
                <div class="fw-600 text-sm mt-2">GitHub Pages Edge</div>
                <p class="text-xs text-muted mt-1">Zero-cost global CDN delivery for atomic test questions &amp; answers.</p>
              </div>
              <div class="stack-xs pt-2" style="border-top:1px solid var(--border);">
                <div class="storage-quota-row"><span class="text-muted">Target Repo:</span><span class="mono text-xs truncate">${esc(s.status.github.repo || '—')}</span></div>
                <div class="storage-quota-row"><span class="text-muted">Branch:</span><span class="mono text-xs">${esc(s.status.github.branch || 'main')}</span></div>
                <div class="storage-quota-row"><span class="text-muted">Concurrency:</span><span class="mono text-xs st-ok">Unlimited Edge</span></div>
              </div>
            </div>
          </div>
        </section>

        <div class="grid-2">
          <section class="card card-pad stack-sm">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 style="font-size:16px;">GitHub Publishing Token &amp; Branch</h2>
                <p class="mono text-xs text-muted mt-1">${esc(s.status.github.repo)} (${esc(s.status.github.branch)})</p>
              </div>
              <span class="text-xs fw-600 ${s.status.github.tokenConfigured ? 'st-ok' : 'st-warn'}">${s.status.github.tokenConfigured ? 'Token set' : 'Token missing'}</span>
            </div>
            ${s.status.github.check ? `<p class="text-xs ${s.status.github.check.ok ? 'st-ok' : 'st-err'}">Last check: ${esc(s.status.github.check.ok ? 'Push access verified' : s.status.github.check.error || s.status.github.check.message || 'Issue detected')}</p>` : ''}
            <div><button type="button" class="btn btn-secondary btn-xs" id="btn-test-gh" ${s.busy ? 'disabled' : ''}>${s.busy === 'gh' ? 'Testing…' : 'Test GitHub Connection'}</button></div>
          </section>

          <section class="card card-pad stack-sm">
            <h2 style="font-size:16px;">Discord Telemetry &amp; Security Webhooks</h2>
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
    container.querySelector('#btn-clear-cache')?.addEventListener('click', () => {
      invalidateFirestoreCache();
      s.notice = 'Flushed all in-memory Firestore read caches. Realtime queries will re-verify on next call.';
      paint();
    });
    container.querySelector('#btn-offload-drive')?.addEventListener('click', async () => {
      s.busy = 'offload'; s.error = null; s.notice = null; paint();
      try {
        const res = await offloadFirestoreToDrive({ token, actor });
        s.notice = `Successfully offloaded Firestore snapshot to Google Drive (${formatBytes(res.size)})! Safety backup created: ${res.backupId}.`;
        paint();
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Drive offload failed.';
        paint();
      } finally {
        s.busy = null; paint();
      }
    });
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
