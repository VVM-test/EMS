import { CONFIG } from '../../config.js';
import { bindDropZone, getUserContactEmail } from '../../extras.js';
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

  function paint() {
    const header = pageHeaderHtml({
      title: 'Students',
      description: 'Create, update, deactivate, import in 30-row chunks, and inspect student attempt history.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="stu-imp">${ICONS.upload('icon-sm')} Import CSV</button>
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
        <thead><tr><th>Roll Number</th><th>Name</th><th>Status</th><th>Last Login (IST)</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.data.items
            .map((st) => {
              const saved = getUserContactEmail('STUDENT', st.rollNumber);
              const email = st.contactEmail || saved?.email || '';
              return `<tr>
                <td class="mono text-xs fw-600">${esc(st.rollNumber)}</td>
                <td>
                  <div>${esc(st.name)}</div>
                  ${email ? `<div class="text-xs text-muted mono truncate" style="max-width:220px;" title="${esc(email)}">${esc(email)}${!st.contactEmail ? '*' : ''}</div>` : ''}
                </td>
                <td class="text-xs fw-600 ${st.active ? 'st-ok' : 'st-neutral'}">${st.active ? 'ACTIVE' : 'INACTIVE'}</td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(st.lastLoginAt))}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <div class="inline-flex items-center gap-3">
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
      </table></div>${paginationHtml(s.data.page, s.data.pageSize, s.data.total)}</div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${toolbar}${table}</div>`;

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

    container.querySelectorAll('[data-hist]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const res = await gasCall('admin/students', { op: 'history', studentId: b.dataset.hist }, { token });
          const h = res.data;
          const savedEmail = getUserContactEmail('STUDENT', h.student.rollNumber);
          const contactEmail = h.student.contactEmail || savedEmail?.email || '';
          openModal({
            title: `${h.student.name} (${h.student.rollNumber})`,
            wide: true,
            bodyHtml: `<div class="stack-sm">
              ${contactEmail ? `<div class="summary-box text-xs"><div class="text-muted">Verified Google Contact Email${!h.student.contactEmail ? ' (this browser)' : ''}</div><div class="mono fw-600 mt-1">${esc(contactEmail)}</div></div>` : ''}
              <div>
                <h3 class="text-sm fw-600">Eligibility</h3>
                ${h.eligibility.length ? `<ul class="list-simple mt-2">${h.eligibility.map((e) => `<li><span class="fw-500">${esc(e.testTitle)}</span><span class="${statusClass(e.attemptStatus)}">${e.eligible ? 'Eligible' : 'Ineligible'} · ${esc(e.attemptStatus)}</span></li>`).join('')}</ul>` : '<p class="text-xs text-muted mt-1">No active or upcoming schedules.</p>'}
              </div>
              <div>
                <h3 class="text-sm fw-600">Results (${h.results.length})</h3>
                ${h.results.length ? `<ul class="list-simple mt-2">${h.results.map((r) => `<li><span>${esc(r.testId)} · ${esc(formatIstDateTime(r.submittedAt))}</span><span class="mono fw-600 tabular">${r.score}/${r.totalMarks} (${r.percentage}%)</span></li>`).join('')}</ul>` : '<p class="text-xs text-muted mt-1">No recorded results.</p>'}
              </div>
            </div>`,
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
