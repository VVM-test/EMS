import { CONFIG } from '../../config.js';
import {
  bulkImportEmailsCsv,
  clearAllPasswordCookiesForStudent,
  getLinkedEmails,
  getMaxLinkedEmails,
  hasPasswordCookieForEmail,
  linkEmailToStudent,
  listAllLinkedEmails,
  unlinkEmailFromStudent,
} from '../../email-links.js';
import { bindDropZone, clearLocalAttemptLocksForRoll, getUserContactEmail } from '../../extras.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml, paginationHtml } from '../../ui.js';
import { esc, formatIstDateTime, parseStudentCsv, statusClass } from '../../utils.js';

export function mountStudents(container, { token }) {
  const s = {
    data: { items: [], total: 0, page: 1, pageSize: 25 },
    q: '',
    activeFilter: 'all',
    page: 1,
    loading: true,
    busy: null,
    error: null,
    notice: null,
  };

  function mergedEmailsFor(st) {
    const map = new Map();
    const serverList = Array.isArray(st?.linkedEmails) ? st.linkedEmails : [];
    serverList.forEach((e) => {
      const email = String(typeof e === 'string' ? e : e?.email || '').trim().toLowerCase();
      if (!email) return;
      map.set(email, {
        email,
        verified: Boolean(typeof e === 'object' && e?.verified),
        addedBy: (typeof e === 'object' && e?.addedBy) || 'server',
        addedAt: (typeof e === 'object' && e?.addedAt) || '',
        synced: true,
      });
    });
    if (st?.contactEmail) {
      const ce = String(st.contactEmail).trim().toLowerCase();
      if (ce && !map.has(ce)) {
        map.set(ce, { email: ce, verified: true, addedBy: 'server', addedAt: '', synced: true });
      }
    }
    getLinkedEmails(st?.rollNumber || '').forEach((e) => {
      const email = String(e.email || '').trim().toLowerCase();
      if (!email) return;
      if (!map.has(email)) {
        map.set(email, { email, verified: Boolean(e.verified), addedBy: e.addedBy || 'local', addedAt: e.addedAt || '', synced: false });
      }
    });
    return Array.from(map.values());
  }

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const payload = { op: 'list', page: s.page, pageSize: 25 };
      if (s.q.trim()) payload.q = s.q.trim();
      if (s.activeFilter === 'active') payload.active = true;
      if (s.activeFilter === 'inactive') payload.active = false;
      const res = await gasCall('admin/students', payload, { token });
      s.data = res.data;
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load students.';
    } finally {
      s.loading = false; paint();
    }
  }

  function openStudentForm(target = null) {
    openModal({
      title: target ? `Edit ${target.rollNumber}` : 'Add Student',
      bodyHtml: `
        <form id="stu-form" class="stack-sm">
          <div><label class="field-label">Roll Number</label><input class="input" name="rollNumber" value="${esc(target?.rollNumber || '')}" placeholder="e.g. 10B01" required /></div>
          <div><label class="field-label">Full Name</label><input class="input" name="name" value="${esc(target?.name || '')}" placeholder="Student full name" required /></div>
          ${!target ? `<div><label class="field-label">Initial Password (min 8 characters)</label><input class="input" type="password" name="password" minlength="8" required /></div>` : ''}
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
            <button type="submit" class="btn btn-primary">${target ? 'Save Changes' : 'Create Student'}</button>
          </div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#stu-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          s.error = null; s.notice = null;
          try {
            if (target) {
              await gasCall('admin/students', { op: 'update', studentId: target.studentId, rollNumber: fd.get('rollNumber'), name: fd.get('name') }, { token });
              s.notice = `Updated student ${fd.get('rollNumber')}.`;
            } else {
              await gasCall('admin/students', { op: 'create', rollNumber: fd.get('rollNumber'), name: fd.get('name'), password: fd.get('password') }, { token });
              s.notice = `Created student ${fd.get('rollNumber')}.`;
            }
            close();
            void load();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Could not save student.';
            close();
            paint();
          }
        });
      },
    });
  }

  function openImportModal() {
    openModal({
      title: 'Bulk Student CSV Import',
      description: 'Columns: rollNumber,name,password (minimum 8-character password). Automatically chunked in batches of 30.',
      wide: true,
      bodyHtml: `
        <div class="stack-sm">
          <div class="drop-zone" id="imp-drop-zone">
            <span>${ICONS.upload('icon-sm')} Drag &amp; drop a <strong>.csv</strong> roster file here, or choose one</span>
            <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Choose CSV<input type="file" accept=".csv,text/csv" hidden id="imp-file" /></label>
          </div>
          <textarea rows="8" class="textarea textarea-code" id="imp-text" placeholder="rollNumber,name,password\n10B01,Student Name,Pass@1234"></textarea>
          <div id="imp-status"></div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel>Close</button>
            <button type="button" class="btn btn-primary" id="imp-run">Run Import</button>
          </div>
        </div>
      `,
      onMount(mRoot, close) {
        const textEl = mRoot.querySelector('#imp-text');
        const statusEl = mRoot.querySelector('#imp-status');
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        bindDropZone(mRoot.querySelector('#imp-drop-zone'), mRoot.querySelector('#imp-file'), {
          acceptExtensions: ['.csv'],
          onLoaded(text, file) {
            textEl.value = text;
            statusEl.innerHTML = bannerHtml('info', `Loaded <strong>${esc(file.name)}</strong>. Review and click <strong>Run Import</strong>.`);
          },
          onError(msg) {
            statusEl.innerHTML = bannerHtml('error', esc(msg));
          },
        });
        mRoot.querySelector('#imp-run')?.addEventListener('click', async (e) => {
          const rows = parseStudentCsv(textEl.value).filter((r) => r.rollNumber || r.name || r.password);
          if (!rows.length) { statusEl.innerHTML = bannerHtml('error', 'No rows detected. Provide rollNumber,name,password CSV lines.'); return; }
          e.target.disabled = true;
          const all = [];
          try {
            for (let i = 0; i < rows.length; i += CONFIG.IMPORT_CHUNK_SIZE) {
              const chunk = rows.slice(i, i + CONFIG.IMPORT_CHUNK_SIZE);
              statusEl.innerHTML = bannerHtml('info', `Importing rows ${i + 1}–${Math.min(i + chunk.length, rows.length)} of ${rows.length}…`);
              const res = await gasCall('admin/students', { op: 'import', rows: chunk }, { token });
              (res.data.results || []).forEach((r) => all.push({ ...r, row: r.row + i }));
            }
            const okCount = all.filter((r) => r.ok).length;
            statusEl.innerHTML = `${bannerHtml('success', `Imported ${okCount} of ${all.length} students.`)}<div class="mt-2 text-xs" style="max-height:160px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:10px;">${all.map((r) => `<div class="${r.ok ? 'st-ok' : 'st-err'}">Row ${r.row}: ${r.ok ? `Imported ${esc(r.rollNumber)}` : esc(r.error)}</div>`).join('')}</div>`;
            void load();
          } catch (err) {
            statusEl.innerHTML = bannerHtml('error', esc(err instanceof Error ? err.message : 'Import failed.'));
          } finally {
            e.target.disabled = false;
          }
        });
      },
    });
  }

  function openEmailImportModal() {
    const maxEmails = getMaxLinkedEmails();
    openModal({
      title: 'Bulk Import Linked Gmail IDs (CSV)',
      description: `Columns: rollNumber,email (max ${maxEmails} Gmail accounts per student). Duplicates are skipped automatically.`,
      wide: true,
      bodyHtml: `
        <div class="stack-sm">
          <div class="drop-zone" id="eimp-drop-zone">
            <span>${ICONS.upload('icon-sm')} Drag &amp; drop a <strong>.csv</strong> email mapping file here, or choose one</span>
            <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Choose CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" hidden id="eimp-file" /></label>
          </div>
          <textarea rows="8" class="textarea textarea-code" id="eimp-text" placeholder="rollNumber,email\n10B01,student@gmail.com\n10B01,parent@gmail.com"></textarea>
          <div id="eimp-status"></div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel>Close</button>
            <button type="button" class="btn btn-primary" id="eimp-run">Import Gmail List</button>
          </div>
        </div>
      `,
      onMount(mRoot, close) {
        const textEl = mRoot.querySelector('#eimp-text');
        const statusEl = mRoot.querySelector('#eimp-status');
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        bindDropZone(mRoot.querySelector('#eimp-drop-zone'), mRoot.querySelector('#eimp-file'), {
          acceptExtensions: ['.csv', '.txt'],
          onLoaded(text, file) {
            textEl.value = text;
            statusEl.innerHTML = bannerHtml('info', `Loaded <strong>${esc(file.name)}</strong>. Review and click <strong>Import Gmail List</strong>.`);
          },
          onError(msg) {
            statusEl.innerHTML = bannerHtml('error', esc(msg));
          },
        });
        mRoot.querySelector('#eimp-run')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          const results = bulkImportEmailsCsv(textEl.value, 'admin_csv');
          if (!results.length) {
            btn.disabled = false;
            statusEl.innerHTML = bannerHtml('error', 'No valid rows detected. Provide rollNumber,email CSV lines.');
            return;
          }
          let serverNote = '';
          try {
            const payloadRows = results.filter((r) => r.roll && r.email).map((r) => ({ rollNumber: r.roll, email: r.email }));
            if (payloadRows.length) {
              const sRes = await gasCall('admin/students', { op: 'bulkImportEmails', rows: payloadRows }, { token, skipAuthHandler: true });
              const sAdded = (sRes.data?.results || []).filter((r) => r.ok && !r.alreadyLinked).length;
              serverNote = ` · Synced to server (${sAdded} new).`;
            }
          } catch (syncErr) {
            if (syncErr?.code !== 'BAD_OP' && syncErr?.code !== 'UNKNOWN_ACTION') {
              serverNote = ` · Server sync note: ${syncErr.message}`;
            } else {
              serverNote = ' · Saved on this browser (deploy Code.gs v1.3.0 to sync globally).';
            }
          } finally {
            btn.disabled = false;
          }
          const added = results.filter((r) => r.ok && !r.alreadyLinked).length;
          const dupes = results.filter((r) => r.ok && r.alreadyLinked).length;
          const failed = results.filter((r) => !r.ok).length;
          statusEl.innerHTML = `${bannerHtml(
            failed ? 'warning' : 'success',
            `Linked ${added} new Gmail(s) · ${dupes} already linked · ${failed} failed${esc(serverNote)}`,
          )}<div class="mt-2 text-xs" style="max-height:170px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:10px;">${results
            .map(
              (r) =>
                `<div class="${r.ok ? 'st-ok' : 'st-err'}">Row ${r.row}: ${esc(r.roll)} → ${esc(r.email)} · ${
                  r.ok ? (r.alreadyLinked ? 'Already linked' : 'Linked') : esc(r.error)
                }</div>`,
            )
            .join('')}</div>`;
          void load();
        });
      },
    });
  }

  function exportEmailsCsv() {
    const rows = listAllLinkedEmails();
    const lines = ['rollNumber,email,verified,addedBy,addedAt'];
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    rows.forEach((r) => {
      lines.push([q(r.rollNumber), q(r.email), r.verified ? 'true' : 'false', q(r.addedBy), q(r.addedAt)].join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vvm-linked-gmails-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    s.notice = `Exported ${rows.length} linked Gmail mapping(s) as CSV.`;
    paint();
  }

  function paint() {
    const maxEmails = getMaxLinkedEmails();
    const header = pageHeaderHtml({
      title: 'Students',
      description: 'Create, update, deactivate, import rosters or Gmail lists, and inspect student attempt history.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="stu-email-exp">${ICONS.download('icon-sm')} Export Gmails</button>
        <button type="button" class="btn btn-secondary btn-xs" id="stu-email-imp">${ICONS.upload('icon-sm')} Import Gmails CSV</button>
        <button type="button" class="btn btn-secondary btn-xs" id="stu-imp">${ICONS.upload('icon-sm')} Import Students</button>
        <button type="button" class="btn btn-primary btn-xs" id="stu-add">${ICONS.plus('icon-sm')} Add Student</button>
      `,
    });

    const toolbar = `
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="search-wrap" style="flex:1;max-width:340px;">
          ${ICONS.search()}
          <input type="search" class="input input-sm" id="stu-search" value="${esc(s.q)}" placeholder="Search roll number or name…" />
        </div>
        <div class="flex items-center gap-2">
          <div class="segmented">
            ${[
              ['all', 'All'],
              ['active', 'Active'],
              ['inactive', 'Inactive'],
            ]
              .map(([v, lbl]) => `<button type="button" class="seg-btn ${s.activeFilter === v ? 'active' : ''}" data-af="${v}">${lbl}</button>`)
              .join('')}
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="stu-refresh" aria-label="Refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')}</button>
        </div>
      </div>
    `;

    let table = '';
    if (s.loading) table = loadingRowsHtml(5);
    else if (!s.data.items.length) {
      table = emptyStateHtml('No students found', 'Add students individually or import them from a CSV file (rollNumber,name,password).');
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Roll Number</th><th>Name &amp; Linked Gmails</th><th>Status</th><th>Last Login (IST)</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.data.items
            .map((st) => {
              const linked = mergedEmailsFor(st);
              const saved = getUserContactEmail('STUDENT', st.rollNumber);
              const primaryEmail = st.contactEmail || linked[0]?.email || saved?.email || '';
              const hasUnsynced = linked.some((e) => !e.synced) || (!st.contactEmail && Boolean(saved?.email));
              return `<tr>
                <td class="mono text-xs fw-600">${esc(st.rollNumber)}</td>
                <td>
                  <div class="flex flex-wrap items-center gap-2">
                    <span>${esc(st.name)}</span>
                    <span class="email-count-badge ${linked.length >= maxEmails ? 'full' : ''}" title="${linked.length} of ${maxEmails} Gmail accounts linked">${linked.length}/${maxEmails} Gmail</span>
                  </div>
                  ${primaryEmail ? `<div class="text-xs text-muted mono truncate" style="max-width:260px;" title="${esc(linked.map((e) => e.email).join(', ') || primaryEmail)}">${esc(primaryEmail)}${linked.length > 1 ? ` +${linked.length - 1} more` : ''}${hasUnsynced ? '*' : ''}</div>` : ''}
                </td>
                <td class="text-xs fw-600 ${st.active ? 'st-ok' : 'st-neutral'}">${st.active ? 'ACTIVE' : 'INACTIVE'}</td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(st.lastLoginAt))}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <div class="inline-flex items-center gap-3">
                    <button type="button" class="btn-link" data-emails="${esc(st.studentId)}">Emails</button>
                    <button type="button" class="btn-link" data-hist="${esc(st.studentId)}">History</button>
                    <button type="button" class="btn-link muted" data-edit="${esc(st.studentId)}">Edit</button>
                    <button type="button" class="btn-link warn" data-reset="${esc(st.studentId)}" ${s.busy === st.studentId ? 'disabled' : ''}>Reset PW</button>
                    <button type="button" class="btn-link ${st.active ? 'err' : 'ok'}" data-toggle="${esc(st.studentId)}" data-act="${!st.active}" ${s.busy === st.studentId ? 'disabled' : ''}>${st.active ? 'Deactivate' : 'Reactivate'}</button>
                  </div>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table></div>${paginationHtml(s.data.page, s.data.pageSize, s.data.total)}</div>
      ${bannerHtml('info', `Each student can link up to <strong>${maxEmails} Gmail accounts</strong> for Sign in with Google. Changes sync globally on <code>Code.gs v1.3.0</code> (entries marked <strong>*</strong> are stored on this browser only).`)}`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${toolbar}${table}</div>`;

    container.querySelector('#stu-email-exp')?.addEventListener('click', exportEmailsCsv);
    container.querySelector('#stu-email-imp')?.addEventListener('click', openEmailImportModal);
    container.querySelector('#stu-imp')?.addEventListener('click', openImportModal);
    container.querySelector('#stu-add')?.addEventListener('click', () => openStudentForm(null));
    container.querySelector('#stu-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#stu-search')?.addEventListener('change', (e) => { s.q = e.target.value; s.page = 1; void load(); });
    container.querySelectorAll('[data-af]').forEach((b) => b.addEventListener('click', () => { s.activeFilter = b.dataset.af; s.page = 1; void load(); }));
    container.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { s.page = Number(b.dataset.page); void load(); }));
    container.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => openStudentForm(s.data.items.find((x) => x.studentId === b.dataset.edit))));

    container.querySelectorAll('[data-toggle]').forEach((b) => {
      b.addEventListener('click', async () => {
        s.busy = b.dataset.toggle; paint();
        try {
          await gasCall('admin/students', { op: 'setActive', studentId: b.dataset.toggle, active: b.dataset.act === 'true' }, { token });
          s.notice = `Student status updated.`;
          void load();
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Action failed.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    container.querySelectorAll('[data-reset]').forEach((b) => {
      b.addEventListener('click', async () => {
        const st = s.data.items.find((x) => x.studentId === b.dataset.reset);
        s.busy = st.studentId; paint();
        try {
          const res = await gasCall('admin/students', { op: 'resetPassword', studentId: st.studentId }, { token });
          openModal({
            title: 'Temporary password generated',
            description: 'Copy this password now. It is hashed on the server and will not be shown again.',
            bodyHtml: `<div class="summary-box mono text-sm"><div><span class="text-muted">Roll:</span> ${esc(st.rollNumber)}</div><div class="mt-2"><span class="text-muted">Password:</span> <strong style="user-select:all;">${esc(res.data.temporaryPassword || '—')}</strong></div></div>`,
          });
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Password reset failed.';
        } finally {
          s.busy = null; paint();
        }
      });
    });

    async function openManageEmailsModal(st) {
      let currentStu = st;
      const renderInner = async (mRoot, close, msg = null) => {
        const list = mergedEmailsFor(currentStu);
        const cookieFlags = await Promise.all(list.map((e) => hasPasswordCookieForEmail(e.email)));
        const full = list.length >= maxEmails;
        const rowsHtml = list.length
          ? `<ul class="linked-email-list">${list
              .map(
                (entry, idx) => `<li class="linked-email-row">
                  <div class="flex-1 min-w-0">
                    <div class="mono text-xs fw-600 truncate">${esc(entry.email)}</div>
                    <div class="text-xs text-muted mt-1">
                      ${entry.verified ? '<span class="st-ok fw-500">Google Verified</span>' : 'Pre-linked by Admin'}
                      ${entry.synced ? ' · Synced' : ' · Local*'}
                      ${cookieFlags[idx] ? ' · <span class="fw-500">Cookie Saved</span>' : ''}
                    </div>
                  </div>
                  <button type="button" class="btn-link err text-xs" data-rm-email="${esc(entry.email)}">Remove</button>
                </li>`,
              )
              .join('')}</ul>`
          : `<p class="text-xs text-muted" style="padding:10px 0;">No Gmail accounts linked yet. Add up to ${maxEmails} Gmail IDs below.</p>`;

        const body = mRoot.querySelector('#manage-emails-body');
        if (!body) return;
        body.innerHTML = `
          <div class="stack-sm">
            ${msg ? bannerHtml(msg.type, esc(msg.text)) : ''}
            <div class="flex items-center justify-between">
              <span class="text-xs text-muted">Linked Gmail Accounts</span>
              <span class="email-count-badge ${full ? 'full' : ''}">${list.length} / ${maxEmails} used</span>
            </div>
            ${rowsHtml}
            <form id="add-email-form" class="flex gap-2 mt-2">
              <input class="input input-sm flex-1" type="email" name="email" placeholder="student@gmail.com" required ${full ? 'disabled' : ''} />
              <button type="submit" class="btn btn-primary btn-xs" ${full ? 'disabled' : ''}>${ICONS.plus('icon-sm')} Add</button>
            </form>
            ${full ? `<p class="text-xs st-warn">Maximum of ${maxEmails} Gmail accounts reached. Remove one before adding another.</p>` : ''}
            <div class="modal-foot flex-wrap" style="justify-content:space-between;">
              <div class="flex flex-wrap gap-2">
                <button type="button" class="btn btn-secondary btn-xs" id="btn-clear-stu-cookies" ${!cookieFlags.some(Boolean) ? 'disabled' : ''}>Clear Cookies</button>
                <button type="button" class="btn btn-secondary btn-xs" id="btn-unlock-stu-locks">Unlock Local Locks</button>
              </div>
              <button type="button" class="btn btn-secondary btn-xs" data-close-emails>Done</button>
            </div>
          </div>
        `;
        body.querySelector('[data-close-emails]')?.addEventListener('click', () => {
          close();
          paint();
        });
        body.querySelector('#btn-clear-stu-cookies')?.addEventListener('click', async () => {
          await clearAllPasswordCookiesForStudent(currentStu.rollNumber);
          await renderInner(mRoot, close, { type: 'success', text: `Cleared saved login cookies for ${currentStu.rollNumber} on this device.` });
        });
        body.querySelector('#btn-unlock-stu-locks')?.addEventListener('click', async () => {
          const count = clearLocalAttemptLocksForRoll(currentStu.rollNumber);
          await renderInner(mRoot, close, {
            type: 'info',
            text: count ? `Cleared ${count} local attempt lock(s) for ${currentStu.rollNumber} on this browser.` : `No local attempt locks found for ${currentStu.rollNumber} on this browser.`,
          });
        });
        body.querySelectorAll('[data-rm-email]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const emailVal = btn.dataset.rmEmail;
            await unlinkEmailFromStudent(currentStu.rollNumber, emailVal);
            let syncedNote = '';
            try {
              const sRes = await gasCall('admin/students', { op: 'unlinkEmail', studentId: currentStu.studentId, email: emailVal }, { token, skipAuthHandler: true });
              if (sRes.data?.student) {
                currentStu = sRes.data.student;
                const idx = s.data.items.findIndex((x) => x.studentId === currentStu.studentId);
                if (idx >= 0) s.data.items[idx] = currentStu;
                syncedNote = ' (synced globally)';
              }
            } catch {
              // keep local removal on v1.2.0
            }
            paint();
            await renderInner(mRoot, close, { type: 'info', text: `Removed ${emailVal}${syncedNote}.` });
          });
        });
        body.querySelector('#add-email-form')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const emailVal = String(new FormData(ev.target).get('email') || '').trim().toLowerCase();
          const localRes = linkEmailToStudent(currentStu.rollNumber, emailVal, { addedBy: 'admin', verified: false });
          if (!localRes.ok) {
            await renderInner(mRoot, close, { type: 'error', text: localRes.error });
            return;
          }
          let syncedNote = '';
          try {
            const sRes = await gasCall('admin/students', { op: 'linkEmail', studentId: currentStu.studentId, email: emailVal, verified: false }, { token, skipAuthHandler: true });
            if (sRes.data?.student) {
              currentStu = sRes.data.student;
              const idx = s.data.items.findIndex((x) => x.studentId === currentStu.studentId);
              if (idx >= 0) s.data.items[idx] = currentStu;
              syncedNote = ' (synced globally)';
            }
          } catch (syncErr) {
            if (syncErr?.code === 'EMAIL_LINK_ERROR') {
              await unlinkEmailFromStudent(currentStu.rollNumber, emailVal);
              await renderInner(mRoot, close, { type: 'error', text: syncErr.message });
              return;
            }
          }
          paint();
          await renderInner(mRoot, close, {
            type: 'success',
            text: localRes.alreadyLinked ? `${emailVal} is already linked${syncedNote}.` : `Added ${emailVal} for Roll ${currentStu.rollNumber}${syncedNote}.`,
          });
        });
      };

      openModal({
        title: `Linked Gmails — ${st.name} (${st.rollNumber})`,
        description: `Manage up to ${maxEmails} Gmail accounts allowed to sign in for this student.`,
        bodyHtml: `<div id="manage-emails-body"><p class="text-xs text-muted">Loading…</p></div>`,
        onMount(mRoot, close) {
          void renderInner(mRoot, close);
        },
      });
    }

    container.querySelectorAll('[data-emails]').forEach((b) => {
      b.addEventListener('click', () => {
        const st = s.data.items.find((x) => x.studentId === b.dataset.emails);
        if (st) void openManageEmailsModal(st);
      });
    });

    container.querySelectorAll('[data-hist]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const res = await gasCall('admin/students', { op: 'history', studentId: b.dataset.hist }, { token });
          const h = res.data;
          const linked = mergedEmailsFor(h.student);
          const savedEmail = getUserContactEmail('STUDENT', h.student.rollNumber);
          const fallbackEmail = h.student.contactEmail || savedEmail?.email || '';
          openModal({
            title: `${h.student.name} (${h.student.rollNumber})`,
            wide: true,
            bodyHtml: `<div class="stack-sm">
              ${
                linked.length || fallbackEmail
                  ? `<div class="summary-box text-xs">
                      <div class="flex items-center justify-between">
                        <span class="text-muted">Linked Gmail Accounts${linked.every((e) => !e.synced) && !h.student.contactEmail ? ' (this browser)' : ''}</span>
                        <span class="mono fw-600">${linked.length || 1}/${maxEmails}</span>
                      </div>
                      <div class="mono mt-2" style="line-height:1.6;">
                        ${(linked.length ? linked.map((e) => esc(e.email)) : [esc(fallbackEmail)]).join('<br />')}
                      </div>
                    </div>`
                  : ''
              }
              <div>
                <h3 class="text-sm fw-600">Eligibility</h3>
                ${h.eligibility.length ? `<ul class="list-simple mt-2">${h.eligibility.map((e) => `<li><span class="fw-500">${esc(e.testTitle)}</span><span class="${statusClass(e.attemptStatus)}">${e.eligible ? 'Eligible' : 'Ineligible'} · ${esc(e.attemptStatus)}</span></li>`).join('')}</ul>` : '<p class="text-xs text-muted mt-1">No active or upcoming schedules.</p>'}
              </div>
              <div>
                <h3 class="text-sm fw-600">Results (${h.results.length})</h3>
                ${h.results.length ? `<ul class="list-simple mt-2">${h.results.map((r) => `<li><span>${esc(r.testId)} · ${esc(formatIstDateTime(r.submittedAt))}</span><span class="mono fw-600 tabular">${r.score}/${r.totalMarks} (${r.percentage}%)</span></li>`).join('')}</ul>` : '<p class="text-xs text-muted mt-1">No recorded results.</p>'}
              </div>
              <div class="modal-foot" style="justify-content:space-between;">
                <button type="button" class="btn btn-secondary btn-xs" id="hist-unlock-locks">Unlock Local Attempt Locks</button>
                <button type="button" class="btn btn-secondary btn-xs" data-hist-close>Close</button>
              </div>
            </div>`,
            onMount(mRoot, close) {
              mRoot.querySelector('[data-hist-close]')?.addEventListener('click', close);
              mRoot.querySelector('#hist-unlock-locks')?.addEventListener('click', () => {
                const count = clearLocalAttemptLocksForRoll(h.student.rollNumber);
                s.notice = count
                  ? `Cleared ${count} local attempt lock(s) for ${h.student.rollNumber} on this browser.`
                  : `No local attempt locks found for ${h.student.rollNumber} on this browser.`;
                close();
                paint();
              });
            },
          });
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Could not load history.';
          paint();
        }
      });
    });
  }

  void load();
}
