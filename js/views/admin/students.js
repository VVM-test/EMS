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
import {
  bulkImportStudentEmailsToFirestore,
  createStudentInFirestore,
  importStudentsChunkInFirestore,
  linkStudentEmail,
  listAllEmailLinksFromFirestore,
  listStudentsFromFirestore,
  sendFirebasePasswordReset,
  setStudentActiveInFirestore,
  studentSyntheticAuthEmail,
  syncAccountsFromGasToFirestore,
  unlinkStudentEmail,
  updateStudentInFirestore,
} from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml, paginationHtml } from '../../ui.js';
import { esc, formatIstDateTime, parseStudentCsv, statusClass } from '../../utils.js';

export function mountStudents(container, { token, currentAdminId, currentAdminUid, currentAdminEmail }) {
  const actor = { type: 'admin', id: currentAdminId, uid: currentAdminUid, email: currentAdminEmail };
  const s = {
    data: { items: [], total: 0, page: 1, pageSize: 25 },
    q: '',
    activeFilter: 'all',
    page: 1,
    loading: true,
    busy: null,
    syncingGas: false,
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
        addedBy: (typeof e === 'object' && e?.addedBy) || 'firebase',
        addedAt: (typeof e === 'object' && e?.addedAt) || '',
        synced: true,
      });
    });
    if (st?.contactEmail) {
      const ce = String(st.contactEmail).trim().toLowerCase();
      if (ce && !map.has(ce)) {
        map.set(ce, { email: ce, verified: true, addedBy: 'firebase', addedAt: '', synced: true });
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
    s.loading = true;
    s.error = null;
    paint();
    try {
      s.data = await listStudentsFromFirestore({
        q: s.q.trim(),
        activeFilter: s.activeFilter,
        page: s.page,
        pageSize: 25,
      });
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load students from Firestore.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  function openStudentForm(target = null) {
    openModal({
      title: target ? `Edit ${target.rollNumber}` : 'Add Student (Firebase)',
      description: target
        ? 'Update student roll number and full name in Firestore.'
        : 'Create a student account in Firebase Auth & Firestore. Optionally pre-link a Gmail for instant Google Sign-In.',
      bodyHtml: `
        <form id="stu-form" class="stack-sm">
          <div><label class="field-label">Roll Number</label><input class="input" name="rollNumber" value="${esc(target?.rollNumber || '')}" placeholder="e.g. 10B01" required /></div>
          <div><label class="field-label">Full Name</label><input class="input" name="name" value="${esc(target?.name || '')}" placeholder="Student full name" required /></div>
          ${
            !target
              ? `<div><label class="field-label">Initial Password (min 8 chars, optional if Gmail pre-linked)</label><input class="input" type="password" name="password" minlength="8" placeholder="Leave blank for Google Sign-In only" /></div>
                 <div><label class="field-label">Pre-link Gmail (optional)</label><input class="input mono" type="email" name="contactEmail" placeholder="student@gmail.com" /></div>`
              : ''
          }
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
          s.error = null;
          s.notice = null;
          const rollNumber = String(fd.get('rollNumber') || '').trim();
          const name = String(fd.get('name') || '').trim();
          const password = String(fd.get('password') || '');
          const contactEmail = String(fd.get('contactEmail') || '').trim().toLowerCase();
          try {
            if (target) {
              await updateStudentInFirestore({ studentId: target.studentId, rollNumber, name }, actor);
              if (token) {
                await gasCall('admin/students', { op: 'update', studentId: target.studentId, rollNumber, name }, { token, skipAuthHandler: true }).catch(() => {});
              }
              s.notice = `Updated student ${rollNumber} in Firestore.`;
            } else {
              const res = await createStudentInFirestore({ rollNumber, name, password, contactEmail }, actor);
              if (contactEmail) {
                linkEmailToStudent(res.student.rollNumber, contactEmail, { addedBy: 'admin', verified: false });
              }
              if (token && password) {
                await gasCall('admin/students', { op: 'create', rollNumber, name, password }, { token, skipAuthHandler: true }).catch(() => {});
              }
              s.notice = `Created student ${res.student.rollNumber} in Firebase.${res.authProvisionNote || ''}`;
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
      title: 'Bulk Student CSV Import (Firebase)',
      description: 'Columns: rollNumber,name,password (optional 8+ char password). Automatically chunked in batches of 30.',
      wide: true,
      bodyHtml: `
        <div class="stack-sm">
          <div class="drop-zone" id="imp-drop-zone">
            <span>${ICONS.upload('icon-sm')} Drag &amp; drop a <strong>.csv</strong> roster file here, or choose one</span>
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" class="btn btn-secondary btn-xs" id="imp-load-bundled">Load Class 10B &amp; 10C CSV</button>
              <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Choose CSV<input type="file" accept=".csv,text/csv" hidden id="imp-file" /></label>
            </div>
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
        mRoot.querySelector('#imp-load-bundled')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget;
          btn.disabled = true;
          try {
            const resp = await fetch('./public/assets/aistudio/students_10BC-v3__1__41193095.csv');
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            const csvText = await resp.text();
            textEl.value = csvText;
            const parsedCount = parseStudentCsv(csvText).filter((r) => r.rollNumber).length;
            statusEl.innerHTML = bannerHtml('info', `Loaded Class 10B &amp; 10C roster (<strong>${parsedCount}</strong> students). Review and click <strong>Run Import</strong>.`);
          } catch (err) {
            statusEl.innerHTML = bannerHtml('error', esc(err instanceof Error ? err.message : 'Could not load attached CSV roster.'));
          } finally {
            btn.disabled = false;
          }
        });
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
          if (!rows.length) {
            statusEl.innerHTML = bannerHtml('error', 'No rows detected. Provide rollNumber,name,password CSV lines.');
            return;
          }
          e.target.disabled = true;
          const all = [];
          try {
            for (let i = 0; i < rows.length; i += CONFIG.IMPORT_CHUNK_SIZE) {
              const chunk = rows.slice(i, i + CONFIG.IMPORT_CHUNK_SIZE);
              statusEl.innerHTML = bannerHtml('info', `Importing rows ${i + 1}–${Math.min(i + chunk.length, rows.length)} of ${rows.length} into Firebase…`);
              const chunkRes = await importStudentsChunkInFirestore(chunk, actor);
              chunkRes.forEach((r) => all.push({ ...r, row: r.row + i }));
              if (token) {
                await gasCall('admin/students', { op: 'import', rows: chunk }, { token, skipAuthHandler: true }).catch(() => {});
              }
            }
            const okCount = all.filter((r) => r.ok).length;
            statusEl.innerHTML = `${bannerHtml('success', `Imported ${okCount} of ${all.length} students into Firebase.`) }<div class="mt-2 text-xs" style="max-height:160px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:10px;">${all.map((r) => `<div class="${r.ok ? 'st-ok' : 'st-err'}">Row ${r.row}: ${r.ok ? `Imported ${esc(r.rollNumber)}` : esc(r.error)}</div>`).join('')}</div>`;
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
      title: 'Bulk Import Linked Gmail IDs (CSV → Firestore)',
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
          const localResults = bulkImportEmailsCsv(textEl.value, 'admin_csv');
          if (!localResults.length) {
            btn.disabled = false;
            statusEl.innerHTML = bannerHtml('error', 'No valid rows detected. Provide rollNumber,email CSV lines.');
            return;
          }
          let results = localResults;
          try {
            const payloadRows = localResults.filter((r) => r.roll && r.email).map((r) => ({ rollNumber: r.roll, email: r.email }));
            if (payloadRows.length) {
              results = await bulkImportStudentEmailsToFirestore(payloadRows, 'admin_csv', actor);
              if (token) {
                await gasCall('admin/students', { op: 'bulkImportEmails', rows: payloadRows }, { token, skipAuthHandler: true }).catch(() => {});
              }
            }
          } catch (syncErr) {
            btn.disabled = false;
            statusEl.innerHTML = bannerHtml('error', esc(syncErr instanceof Error ? syncErr.message : 'Firestore import failed.'));
            return;
          } finally {
            btn.disabled = false;
          }
          const added = results.filter((r) => r.ok && !r.alreadyLinked).length;
          const dupes = results.filter((r) => r.ok && r.alreadyLinked).length;
          const failed = results.filter((r) => !r.ok).length;
          statusEl.innerHTML = `${bannerHtml(
            failed ? 'warning' : 'success',
            `Linked ${added} new Gmail(s) in Firestore · ${dupes} already linked · ${failed} failed`,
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

  async function exportEmailsCsv() {
    let rows = [];
    try {
      const fsRows = await listAllEmailLinksFromFirestore();
      rows = fsRows.filter((r) => r.ownerType === 'STUDENT');
    } catch {
      rows = listAllLinkedEmails();
    }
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

  async function handleGasSync() {
    if (!token) return;
    s.syncingGas = true;
    s.error = null;
    s.notice = null;
    paint();
    try {
      const res = await syncAccountsFromGasToFirestore({ token, includeStudents: true, includeAdmins: false }, actor);
      s.notice = `Synced ${res.studentsSynced} student record(s) from Apps Script into Firestore.`;
      await load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to sync students from Apps Script.';
    } finally {
      s.syncingGas = false;
      paint();
    }
  }

  function paint() {
    const maxEmails = getMaxLinkedEmails();
    const header = pageHeaderHtml({
      title: 'Students (Firebase)',
      description: 'Create, update, deactivate, import rosters or Gmail lists in Firestore, and inspect student attempt history.',
      actionsHtml: `
        ${token ? `<button type="button" class="btn btn-secondary btn-xs" id="stu-sync-gas" ${s.syncingGas ? 'disabled' : ''}>${ICONS.refresh(s.syncingGas ? 'icon-sm spin' : 'icon-sm')} ${s.syncingGas ? 'Syncing…' : 'Sync from GAS'}</button>` : ''}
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
          <input type="search" class="input input-sm" id="stu-search" value="${esc(s.q)}" placeholder="Search roll number, name, or Gmail…" />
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
      table = emptyStateHtml(
        'No students in Firestore yet',
        token
          ? 'Add students individually, import a CSV roster, or click "Sync from GAS" above to migrate your existing roster.'
          : 'Add students individually or import them from a CSV file (rollNumber,name,password).',
      );
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Roll Number</th><th>Name &amp; Linked Gmails</th><th>Status</th><th>Last Login (IST)</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.data.items
            .map((st) => {
              const linked = mergedEmailsFor(st);
              const saved = getUserContactEmail('STUDENT', st.rollNumber);
              const primaryEmail = st.contactEmail || linked[0]?.email || saved?.email || '';
              return `<tr>
                <td class="mono text-xs fw-600">${esc(st.rollNumber)}</td>
                <td>
                  <div class="flex flex-wrap items-center gap-2">
                    <span>${esc(st.name)}</span>
                    <span class="email-count-badge ${linked.length >= maxEmails ? 'full' : ''}" title="${linked.length} of ${maxEmails} Gmail accounts linked">${linked.length}/${maxEmails} Gmail</span>
                  </div>
                  ${primaryEmail ? `<div class="text-xs text-muted mono truncate" style="max-width:260px;" title="${esc(linked.map((e) => e.email).join(', ') || primaryEmail)}">${esc(primaryEmail)}${linked.length > 1 ? ` +${linked.length - 1} more` : ''}</div>` : ''}
                </td>
                <td class="text-xs fw-600 ${st.active ? 'st-ok' : 'st-neutral'}">${st.active ? 'Active' : 'Inactive'}</td>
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
      ${bannerHtml('info', `Each student can link up to <strong>${maxEmails} Gmail accounts</strong> in Firebase Firestore for Sign in with Google across all devices.`)}`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${toolbar}${table}</div>`;

    container.querySelector('#stu-sync-gas')?.addEventListener('click', () => void handleGasSync());
    container.querySelector('#stu-email-exp')?.addEventListener('click', () => void exportEmailsCsv());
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
        const studentId = b.dataset.toggle;
        const active = b.dataset.act === 'true';
        s.busy = studentId;
        paint();
        try {
          await setStudentActiveInFirestore({ studentId, active }, actor);
          if (token) {
            await gasCall('admin/students', { op: 'setActive', studentId, active }, { token, skipAuthHandler: true }).catch(() => {});
          }
          s.notice = `Student status updated in Firebase.`;
          void load();
        } catch (err) {
          s.error = err instanceof Error ? err.message : 'Action failed.';
        } finally {
          s.busy = null;
          paint();
        }
      });
    });

    container.querySelectorAll('[data-reset]').forEach((b) => {
      b.addEventListener('click', async () => {
        const st = s.data.items.find((x) => x.studentId === b.dataset.reset);
        if (!st) return;
        const synthEmail = studentSyntheticAuthEmail(st.rollNumber);
        const linked = mergedEmailsFor(st);
        const resetEmail = linked.find((e) => e.email && !e.email.endsWith('.vvm-lms.local'))?.email || '';

        let gasTempPw = null;
        if (token) {
          s.busy = st.studentId;
          paint();
          try {
            const res = await gasCall('admin/students', { op: 'resetPassword', studentId: st.studentId }, { token, skipAuthHandler: true });
            gasTempPw = res.data?.temporaryPassword || null;
          } catch {
            gasTempPw = null;
          } finally {
            s.busy = null;
            paint();
          }
        }

        openModal({
          title: `Password & Auth Access: ${st.rollNumber}`,
          description: 'Students can sign in seamlessly via Google Sign-In using any linked Gmail below, or use Roll Number + Password.',
          bodyHtml: `
            <div class="stack-sm">
              <div class="summary-box mono text-xs stack-xs">
                <div><span class="text-muted">Roll:</span> ${esc(st.rollNumber)}</div>
                <div><span class="text-muted">Firebase Auth ID:</span> ${esc(st.authEmail || synthEmail)}</div>
                <div><span class="text-muted">Linked Gmail:</span> ${esc(resetEmail || 'None linked yet')}</div>
                ${gasTempPw ? `<div class="mt-2"><span class="text-muted">New GAS Engine Temp Password:</span> <strong style="user-select:all;">${esc(gasTempPw)}</strong></div>` : ''}
              </div>
              <p class="text-xs text-muted">
                If the student forgets their Firebase roll password, they can either sign in directly with a linked Gmail or you can reset their password in Firebase Console → Authentication → Users.
              </p>
              <div class="modal-foot" style="justify-content:space-between;">
                <button type="button" class="btn btn-secondary btn-xs" data-cancel-rst>Close</button>
                ${resetEmail ? `<button type="button" class="btn btn-primary btn-xs" id="btn-stu-send-reset">Send Reset Email to ${esc(resetEmail)}</button>` : ''}
              </div>
            </div>
          `,
          onMount(mRoot, close) {
            mRoot.querySelector('[data-cancel-rst]')?.addEventListener('click', close);
            mRoot.querySelector('#btn-stu-send-reset')?.addEventListener('click', async () => {
              try {
                await sendFirebasePasswordReset(resetEmail);
                s.notice = `Sent Firebase password reset email to ${resetEmail}.`;
              } catch (err) {
                s.error = err instanceof Error ? err.message : 'Could not send reset email.';
              }
              close();
              paint();
            });
          },
        });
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
                      · Firestore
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
            try {
              const fsRes = await unlinkStudentEmail(
                { studentId: currentStu.studentId, rollNumber: currentStu.rollNumber, email: emailVal },
                actor,
              );
              if (fsRes?.student) {
                currentStu = fsRes.student;
                const idx = s.data.items.findIndex((x) => x.studentId === currentStu.studentId);
                if (idx >= 0) s.data.items[idx] = currentStu;
              }
            } catch (err) {
              await renderInner(mRoot, close, { type: 'error', text: err instanceof Error ? err.message : 'Failed to unlink email.' });
              return;
            }
            await unlinkEmailFromStudent(currentStu.rollNumber, emailVal);
            if (token) {
              await gasCall('admin/students', { op: 'unlinkEmail', studentId: currentStu.studentId, email: emailVal }, { token, skipAuthHandler: true }).catch(() => {});
            }
            paint();
            await renderInner(mRoot, close, { type: 'info', text: `Removed ${emailVal} from Firestore.` });
          });
        });
        body.querySelector('#add-email-form')?.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const emailVal = String(new FormData(ev.target).get('email') || '').trim().toLowerCase();
          try {
            const fsRes = await linkStudentEmail(
              { studentId: currentStu.studentId, rollNumber: currentStu.rollNumber, email: emailVal, verified: false, addedBy: 'admin' },
              actor,
            );
            if (!fsRes.ok) {
              await renderInner(mRoot, close, { type: 'error', text: fsRes.error });
              return;
            }
            currentStu = fsRes.student;
            const idx = s.data.items.findIndex((x) => x.studentId === currentStu.studentId);
            if (idx >= 0) s.data.items[idx] = currentStu;

            linkEmailToStudent(currentStu.rollNumber, emailVal, { addedBy: 'admin', verified: false });
            if (token) {
              await gasCall('admin/students', { op: 'linkEmail', studentId: currentStu.studentId, email: emailVal, verified: false }, { token, skipAuthHandler: true }).catch(() => {});
            }
            paint();
            await renderInner(mRoot, close, {
              type: 'success',
              text: fsRes.alreadyLinked ? `${emailVal} is already linked in Firestore.` : `Added ${emailVal} for Roll ${currentStu.rollNumber} in Firestore.`,
            });
          } catch (err) {
            await renderInner(mRoot, close, { type: 'error', text: err instanceof Error ? err.message : 'Failed to link email.' });
          }
        });
      };

      openModal({
        title: `Linked Gmails — ${st.name} (${st.rollNumber})`,
        description: `Manage up to ${maxEmails} Gmail accounts allowed to sign in via Google for this student.`,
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
        const stuRow = s.data.items.find((x) => x.studentId === b.dataset.hist);
        if (!stuRow) return;
        let h = { student: stuRow, eligibility: [], results: [] };
        if (token) {
          try {
            const res = await gasCall('admin/students', { op: 'history', studentId: stuRow.studentId }, { token, skipAuthHandler: true });
            if (res.data) h = { ...res.data, student: { ...stuRow, ...(res.data.student || {}) } };
          } catch {
            // show Firestore profile even if GAS history isn't available yet
          }
        }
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
                      <span class="text-muted">Linked Gmail Accounts</span>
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
              ${
                !token
                  ? '<p class="text-xs text-muted mt-1">Connect the Apps Script exam engine to view live schedule eligibility.</p>'
                  : h.eligibility.length
                    ? `<ul class="list-simple mt-2">${h.eligibility.map((e) => `<li><span class="fw-500">${esc(e.testTitle)}</span><span class="${statusClass(e.attemptStatus)}">${e.eligible ? 'Eligible' : 'Ineligible'} · ${esc(e.attemptStatus)}</span></li>`).join('')}</ul>`
                    : '<p class="text-xs text-muted mt-1">No active or upcoming schedules.</p>'
              }
            </div>
            <div>
              <h3 class="text-sm fw-600">Results (${h.results.length})</h3>
              ${
                !token
                  ? '<p class="text-xs text-muted mt-1">Connect the Apps Script exam engine to view recorded test submissions.</p>'
                  : h.results.length
                    ? `<ul class="list-simple mt-2">${h.results.map((r) => `<li><span>${esc(r.testId)} · ${esc(formatIstDateTime(r.submittedAt))}</span><span class="mono fw-600 tabular">${r.score}/${r.totalMarks} (${r.percentage}%)</span></li>`).join('')}</ul>`
                    : '<p class="text-xs text-muted mt-1">No recorded results.</p>'
              }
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
      });
    });
  }

  void load();
}
