import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc, formatBytes, formatIstDateTime } from '../../utils.js';

export function mountBackups(container, { token }) {
  const s = { backups: [], kind: 'full', loading: true, busy: null, error: null, notice: null };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const res = await gasCall('admin/backups', { op: 'list' }, { token });
      s.backups = res.data.backups || [];
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load backups.';
    } finally {
      s.loading = false; paint();
    }
  }

  function openRestore(b) {
    openModal({
      title: `Restore ${b.backupId}`,
      description: 'A full safety backup will be created automatically before overwriting current stores.',
      bodyHtml: `
        <form id="rest-form" class="stack-sm">
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="restoreResults" checked /> Merge missing result ledger rows</label>
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="includeAdmins" /> Also overwrite administrator accounts</label>
          <div>
            <label class="field-label">Type <span class="mono fw-600">RESTORE ${esc(b.backupId)}</span> to confirm</label>
            <input class="input mono" name="confirm" required />
          </div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
            <button type="submit" class="btn btn-danger" id="rest-submit" disabled>Confirm Restore</button>
          </div>
        </form>
      `,
      onMount(mRoot, close) {
        const expected = `RESTORE ${b.backupId}`;
        const input = mRoot.querySelector('[name="confirm"]');
        const submitBtn = mRoot.querySelector('#rest-submit');
        input?.addEventListener('input', () => { submitBtn.disabled = input.value !== expected; });
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#rest-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          submitBtn.disabled = true;
          try {
            const res = await gasCall('admin/backups', { op: 'restore', backupId: b.backupId, confirm: fd.get('confirm'), includeAdmins: fd.get('includeAdmins') === 'on', restoreResults: fd.get('restoreResults') === 'on' }, { token });
            s.notice = `Restored ${res.data.restored.join(', ') || 'no stores'} (+${res.data.resultRowsAdded} result rows). Safety backup: ${res.data.safetyBackup}.`;
            close();
            void load();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Restore failed.';
            close();
            paint();
          }
        });
      },
    });
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Backup & Recovery',
      description: 'Super Admin-only Google Drive snapshots with SHA-256 checksum validation and safety backups before restore.',
      actionsHtml: `
        <select class="select select-sm" id="bk-kind" style="width:auto;">
          ${[
            ['full', 'Full backup'],
            ['config', 'Config only'],
            ['students', 'Students only'],
            ['drafts', 'Test drafts only'],
            ['results', 'Results only'],
          ]
            .map(([v, lbl]) => `<option value="${v}" ${s.kind === v ? 'selected' : ''}>${lbl}</option>`)
            .join('')}
        </select>
        <button type="button" class="btn btn-primary btn-xs" id="bk-create" ${s.busy ? 'disabled' : ''}>${ICONS.plus('icon-sm')} ${s.busy === 'create' ? 'Creating…' : 'Create Backup'}</button>
        <button type="button" class="btn btn-secondary btn-xs" id="bk-refresh" aria-label="Refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')}</button>
      `,
    });

    let table = '';
    if (s.loading) table = loadingRowsHtml(4);
    else if (!s.backups.length) {
      table = emptyStateHtml('No backups yet', 'Automatic full backups run daily around 02:00 IST once triggers are installed, or create a snapshot now.');
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Backup ID</th><th>Kind</th><th class="text-right">Size</th><th>Created (IST)</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.backups
            .map(
              (b) => `<tr>
                <td class="mono text-xs fw-600">${esc(b.backupId)}</td>
                <td class="mono text-xs text-muted">${esc(String(b.kind || '').charAt(0).toUpperCase() + String(b.kind || '').slice(1))}</td>
                <td class="text-right mono text-xs tabular">${formatBytes(b.size)}</td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(b.createdAt))}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <div class="inline-flex items-center gap-3">
                    <button type="button" class="btn-link" data-val="${esc(b.backupId)}" ${s.busy ? 'disabled' : ''}>Validate</button>
                    <button type="button" class="btn-link err" data-rest="${esc(b.backupId)}" ${s.busy ? 'disabled' : ''}>Restore</button>
                  </div>
                </td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table></div></div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${table}</div>`;
    container.querySelector('#bk-kind')?.addEventListener('change', (e) => { s.kind = e.target.value; });
    container.querySelector('#bk-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#bk-create')?.addEventListener('click', async () => {
      s.busy = 'create'; s.error = null; s.notice = null; paint();
      try {
        const res = await gasCall('admin/backups', { op: 'create', kind: s.kind }, { token });
        s.notice = `Created ${res.data.kind} backup ${res.data.backupId} (${formatBytes(res.data.size)}).`;
        void load();
      } catch (err) {
        s.error = err instanceof Error ? err.message : 'Backup creation failed.';
      } finally { s.busy = null; paint(); }
    });
    container.querySelectorAll('[data-val]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const res = await gasCall('admin/backups', { op: 'validate', backupId: b.dataset.val }, { token });
          const v = res.data;
          openModal({
            title: `Validation: ${b.dataset.val}`,
            bodyHtml: `<div class="stack-sm text-sm">
              <p class="fw-600 ${v.valid ? 'st-ok' : 'st-err'}">${v.valid ? 'Checksum and envelopes valid.' : 'Backup validation failed.'}</p>
              <p class="text-xs text-muted">Stores: ${esc(v.stores?.join(', ') || 'none')} · Result rows: ${v.resultRows ?? 0}</p>
              ${v.problems.length ? `<ul class="issue-list err">${v.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
            </div>`,
          });
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Validation failed.';
          paint();
        }
      });
    });
    container.querySelectorAll('[data-rest]').forEach((b) => {
      b.addEventListener('click', () => {
        const found = s.backups.find((x) => x.backupId === b.dataset.rest);
        if (found) openRestore(found);
      });
    });
  }

  void load();
}
