/**
 * Super Admin Portal & Security Controls
 * Central control panel to edit every client-side policy, branding label,
 * exam proctoring setting, linked Gmail directory, and device-local state
 * using Firebase Firestore as the source of truth.
 */
import {
  getPortalSettings,
  resetPortalSettings,
  savePortalSettings,
} from '../../config.js';
import {
  clearAllPasswordCookiesOnDevice,
  hasPasswordCookieForEmail,
  importEmailDirectoryJson,
  listAllLinkedEmails,
  unlinkEmailFromStudent,
} from '../../email-links.js';
import {
  bindDropZone,
  clearAllLocalAttemptLocks,
  clearAllLocalIntegrity,
} from '../../extras.js';
import {
  bulkImportStudentEmailsToFirestore,
  listAllEmailLinksFromFirestore,
  resetPortalSettingsInFirestore,
  savePortalSettingsToFirestore,
  unlinkStudentEmail,
} from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc } from '../../utils.js';

function downloadFile(filename, content, mime = 'application/json;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function mountPortalControls(container, { token, isSuperAdmin, currentAdminId, currentAdminUid, currentAdminEmail, onSettingsChanged }) {
  const actor = { type: 'admin', id: currentAdminId, uid: currentAdminUid, email: currentAdminEmail };
  const s = {
    settings: getPortalSettings(),
    emails: listAllLinkedEmails(),
    cookieMap: {},
    q: '',
    saving: false,
    error: null,
    notice: null,
  };

  async function refreshEmails() {
    const map = new Map();
    listAllLinkedEmails().forEach((row) => {
      map.set(`STUDENT||${row.rollNumber}||${row.email}`, { ...row, ownerType: 'STUDENT', synced: false });
    });
    try {
      const fsRows = await listAllEmailLinksFromFirestore();
      (fsRows || []).forEach((row) => {
        const ownerKey = row.ownerType === 'ADMIN' ? row.username || row.ownerId : row.rollNumber;
        const key = `${row.ownerType}||${ownerKey}||${row.email}`;
        map.set(key, {
          ownerType: row.ownerType || 'STUDENT',
          ownerId: row.ownerId || '',
          rollNumber: row.rollNumber || '',
          username: row.username || '',
          email: row.email,
          verified: Boolean(row.verified),
          addedBy: row.addedBy || 'firebase',
          addedAt: row.addedAt || '',
          synced: true,
        });
      });
    } catch {
      // keep local cache if Firestore read fails
    }

    s.emails = Array.from(map.values()).sort(
      (a, b) =>
        (a.rollNumber || a.username).localeCompare(b.rollNumber || b.username, undefined, { numeric: true }) ||
        a.email.localeCompare(b.email),
    );
    const pairs = await Promise.all(
      s.emails.map(async (row) => [row.email, await hasPasswordCookieForEmail(row.email)]),
    );
    s.cookieMap = Object.fromEntries(pairs);
    paint();
  }

  function exportDirectoryJson() {
    const directory = {};
    s.emails
      .filter((row) => row.ownerType === 'STUDENT' && row.rollNumber)
      .forEach((row) => {
        if (!directory[row.rollNumber]) directory[row.rollNumber] = [];
        directory[row.rollNumber].push({
          email: row.email,
          verified: Boolean(row.verified),
          addedBy: row.addedBy || 'firebase',
          addedAt: row.addedAt || '',
        });
      });
    return JSON.stringify({ exportedAt: new Date().toISOString(), directory }, null, 2);
  }

  function paint() {
    const dis = isSuperAdmin ? '' : 'disabled';
    const filteredEmails = s.emails.filter((row) => {
      if (!s.q.trim()) return true;
      const needle = s.q.trim().toLowerCase();
      return (
        (row.rollNumber || '').toLowerCase().includes(needle) ||
        (row.username || '').toLowerCase().includes(needle) ||
        row.email.toLowerCase().includes(needle) ||
        (row.addedBy || '').toLowerCase().includes(needle)
      );
    });

    const header = pageHeaderHtml({
      title: 'Portal & Security Controls',
      description: isSuperAdmin
        ? 'Super Admin master panel — edit branding, proctoring rules, authentication policies, and the Firestore linked Gmail directory.'
        : 'Read-only overview of active portal and security policies. Only Super Admins can edit global settings.',
      actionsHtml: isSuperAdmin
        ? `<button type="button" class="btn btn-secondary btn-xs" id="pc-reset-defaults">${ICONS.refresh('icon-sm')} Reset Defaults</button>`
        : '',
    });

    const readOnlyNotice = !isSuperAdmin
      ? bannerHtml('info', 'You are signed in as <strong>Admin</strong>. You can manage tests, schedules, students, emails, and results, while global portal edits require a <strong>Super Admin</strong> account.')
      : '';

    const settingsForms = `
      <form id="pc-settings-form" class="stack">
        <div class="grid-2">
          <section class="card card-pad stack-sm">
            <div>
              <h2 style="font-size:16px;">Branding &amp; Landing Page</h2>
              <p class="text-xs text-muted mt-1">Updates titles, landing headline, and credits across the portal for all users via Firestore.</p>
            </div>
            <div>
              <label class="field-label-sm">Portal Name</label>
              <input class="input input-sm" name="appName" value="${esc(s.settings.appName)}" required ${dis} />
            </div>
            <div class="grid-2">
              <div>
                <label class="field-label-sm">Institution Name</label>
                <input class="input input-sm" name="institutionName" value="${esc(s.settings.institutionName)}" required ${dis} />
              </div>
              <div>
                <label class="field-label-sm">Short Code</label>
                <input class="input input-sm mono" name="institutionShort" value="${esc(s.settings.institutionShort)}" required ${dis} />
              </div>
            </div>
            <div>
              <label class="field-label-sm">Subtitle</label>
              <input class="input input-sm" name="subtitle" value="${esc(s.settings.subtitle)}" required ${dis} />
            </div>
            <div>
              <label class="field-label-sm">Landing Headline</label>
              <input class="input input-sm" name="heroTitle" value="${esc(s.settings.heroTitle)}" required ${dis} />
            </div>
            <div>
              <label class="field-label-sm">Landing Description</label>
              <textarea class="textarea" rows="2" name="heroLead" required ${dis}>${esc(s.settings.heroLead)}</textarea>
            </div>
            <div>
              <label class="field-label-sm">Footer Credit</label>
              <input class="input input-sm" name="developedBy" value="${esc(s.settings.developedBy)}" required ${dis} />
            </div>
          </section>

          <section class="card card-pad stack-sm">
            <div>
              <h2 style="font-size:16px;">Exam Security &amp; Auth Policies</h2>
              <p class="text-xs text-muted mt-1">Applied immediately and persisted globally in Firebase Firestore.</p>
            </div>
            <div class="grid-2">
              <div>
                <label class="field-label-sm">Max Sneak-Outs (1–20)</label>
                <input class="input input-sm tabular" type="number" min="1" max="20" name="maxSneakOuts" value="${s.settings.maxSneakOuts}" required ${dis} />
              </div>
              <div>
                <label class="field-label-sm">Max Gmails / Student (1–10)</label>
                <input class="input input-sm tabular" type="number" min="1" max="10" name="maxLinkedEmails" value="${s.settings.maxLinkedEmails}" required ${dis} />
              </div>
            </div>

            <div class="stack-xs mt-2">
              <label class="remember-cookie-row">
                <input type="checkbox" name="requireGoogleGate" ${s.settings.requireGoogleGate ? 'checked' : ''} ${dis} />
                <span>Require Google Sign-In verification step (Step 2 of 2) after password login</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="allowCookieLogin" ${s.settings.allowCookieLogin ? 'checked' : ''} ${dis} />
                <span>Allow encrypted browser cookies for one-tap Google Sign-In on student login</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="enforceOsGate" ${s.settings.enforceOsGate ? 'checked' : ''} ${dis} />
                <span>Strictly enforce Android &amp; Linux OS Gate (redirect Windows/macOS/iOS students to warning page)</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="shortcutBlocker" ${s.settings.shortcutBlocker ? 'checked' : ''} ${dis} />
                <span>Block DevTools shortcuts, right-click, copy/cut, save, and print during active exams</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="devtoolsHeuristic" ${s.settings.devtoolsHeuristic ? 'checked' : ''} ${dis} />
                <span>Enable docked DevTools dimension check on Linux desktop browsers</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="strictNoAnswers" ${s.settings.strictNoAnswers ? 'checked' : ''} ${dis} />
                <span>Strict No-Answers Policy (withhold answer keys on student score receipts)</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="enableDriveOffload" ${s.settings.enableDriveOffload ? 'checked' : ''} ${dis} />
                <span>Enable Google Drive Storage Offloader (preserve Firebase Free-Tier Spark Plan limits)</span>
              </label>
              <label class="remember-cookie-row">
                <input type="checkbox" name="autoSyncDriveArchive" ${s.settings.autoSyncDriveArchive ? 'checked' : ''} ${dis} />
                <span>Auto-sync roster and policy snapshots to Google Drive extensions store</span>
              </label>
            </div>
          </section>
        </div>

        <section class="card card-pad stack-sm">
          <div>
            <h2 style="font-size:16px;">Pre-Exam Global Notice (Optional)</h2>
            <p class="text-xs text-muted mt-1">Shown in every student's exam lobby alongside the schedule's own instructions.</p>
          </div>
          <textarea class="textarea" rows="3" name="defaultStrategyNote" placeholder="e.g. Keep your device charged and stay on the exam tab at all times." ${dis}>${esc(s.settings.defaultStrategyNote)}</textarea>
          ${
            isSuperAdmin
              ? `<div class="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <span class="text-xs text-muted">Saves globally in Firebase Firestore across all devices.</span>
                  <button type="submit" class="btn btn-primary btn-xs" ${s.saving ? 'disabled' : ''}>${ICONS.save('icon-sm')} ${s.saving ? 'Saving…' : 'Save All Portal Controls'}</button>
                </div>`
              : ''
          }
        </section>
      </form>
    `;

    const directoryCard = `
      <section class="card card-pad stack-sm">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 style="font-size:16px;">Global Linked Gmail Directory (${s.emails.length})</h2>
            <p class="text-xs text-muted mt-1">All linked Google accounts synced in Firebase Firestore across student and administrator accounts.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" class="btn btn-secondary btn-xs" id="pc-export-emails">${ICONS.download('icon-sm')} Export JSON</button>
            ${
              isSuperAdmin
                ? `<button type="button" class="btn btn-secondary btn-xs" id="pc-import-emails">${ICONS.upload('icon-sm')} Import JSON</button>`
                : ''
            }
          </div>
        </div>
        <div class="search-wrap" style="max-width:340px;">
          ${ICONS.search()}
          <input type="search" class="input input-sm" id="pc-email-search" value="${esc(s.q)}" placeholder="Filter by roll number, username, or Gmail…" />
        </div>
        ${
          filteredEmails.length === 0
            ? emptyStateHtml('No linked Gmail accounts found', 'Link emails via Student Login, Admin Accounts, or Admin → Students → Emails.')
            : `<div class="table-wrap"><div class="table-scroll"><table class="data-table compact">
                <thead><tr><th>Account</th><th>Gmail Address</th><th>Source</th><th>Cookie</th><th class="text-right">Action</th></tr></thead>
                <tbody>
                  ${filteredEmails
                    .map(
                      (row) => `<tr>
                        <td class="mono fw-600">${esc(row.ownerType === 'ADMIN' ? `Admin: ${row.username || row.ownerId}` : row.rollNumber)}</td>
                        <td class="mono text-xs">${esc(row.email)}</td>
                        <td class="text-xs ${row.verified ? 'st-ok fw-500' : 'text-muted'}">${row.verified ? 'Google Verified' : esc(row.addedBy)}</td>
                        <td class="text-xs">${s.cookieMap[row.email] ? '<span class="st-ok fw-500">Saved</span>' : '<span class="text-muted">—</span>'}</td>
                        <td class="text-right">
                          ${
                            isSuperAdmin && row.ownerType === 'STUDENT'
                              ? `<button type="button" class="btn-link err text-xs" data-pc-rm="${esc(row.rollNumber)}||${esc(row.email)}">Remove</button>`
                              : `<span class="text-xs text-muted">${row.ownerType === 'ADMIN' ? 'Admin' : 'Super Admin'}</span>`
                          }
                        </td>
                      </tr>`,
                    )
                    .join('')}
                </tbody>
              </table></div></div>`
        }
      </section>
    `;

    const maintenanceCard = isSuperAdmin
      ? `
      <section class="card card-pad stack-sm">
        <div>
          <h2 style="font-size:16px;">Device Maintenance &amp; Reset Controls (Super Admin)</h2>
          <p class="text-xs text-muted mt-1">Manage browser-local caches, attempt locks, integrity logs, and encrypted login cookies.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" class="btn btn-secondary btn-xs" id="pc-clear-locks">Unlock All Local Attempt Locks</button>
          <button type="button" class="btn btn-secondary btn-xs" id="pc-clear-integrity">Clear Local Integrity / Sneak Logs</button>
          <button type="button" class="btn btn-danger btn-xs" id="pc-clear-cookies">Clear All Saved Login Cookies</button>
        </div>
      </section>`
      : '';

    container.innerHTML = `<div class="stack">${header}${readOnlyNotice}${s.error ? bannerHtml('error', esc(s.error), { dismissId: 'pc-err' }) : ''}${s.notice ? bannerHtml('success', esc(s.notice), { dismissId: 'pc-ok' }) : ''}${settingsForms}${directoryCard}${maintenanceCard}</div>`;

    container.querySelector('[data-dismiss="pc-err"]')?.addEventListener('click', () => { s.error = null; paint(); });
    container.querySelector('[data-dismiss="pc-ok"]')?.addEventListener('click', () => { s.notice = null; paint(); });
    container.querySelector('#pc-email-search')?.addEventListener('input', (e) => {
      s.q = e.target.value;
      paint();
    });

    container.querySelector('#pc-export-emails')?.addEventListener('click', () => {
      downloadFile('vvm_linked_gmails_backup.json', exportDirectoryJson());
      s.notice = 'Downloaded linked Gmail directory backup (JSON).';
      paint();
    });

    if (!isSuperAdmin) return;

    container.querySelector('#pc-settings-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const next = savePortalSettings({
        appName: String(fd.get('appName') || ''),
        institutionName: String(fd.get('institutionName') || ''),
        institutionShort: String(fd.get('institutionShort') || ''),
        subtitle: String(fd.get('subtitle') || ''),
        heroTitle: String(fd.get('heroTitle') || ''),
        heroLead: String(fd.get('heroLead') || ''),
        developedBy: String(fd.get('developedBy') || ''),
        maxSneakOuts: Number(fd.get('maxSneakOuts')),
        maxLinkedEmails: Number(fd.get('maxLinkedEmails')),
        requireGoogleGate: fd.get('requireGoogleGate') === 'on',
        allowCookieLogin: fd.get('allowCookieLogin') === 'on',
        enforceOsGate: fd.get('enforceOsGate') === 'on',
        shortcutBlocker: fd.get('shortcutBlocker') === 'on',
        devtoolsHeuristic: fd.get('devtoolsHeuristic') === 'on',
        strictNoAnswers: fd.get('strictNoAnswers') === 'on',
        enableDriveOffload: fd.get('enableDriveOffload') === 'on',
        autoSyncDriveArchive: fd.get('autoSyncDriveArchive') === 'on',
        defaultStrategyNote: String(fd.get('defaultStrategyNote') || ''),
      });
      s.settings = next;
      s.error = null;
      s.saving = true;
      paint();
      try {
        s.settings = await savePortalSettingsToFirestore(next, actor);
        if (token) {
          await gasCall('admin/system', { op: 'update', portalSettings: next }, { token, skipAuthHandler: true }).catch(() => {});
        }
        s.notice = 'Portal & security controls saved and synced globally via Firebase Firestore.';
      } catch (err) {
        s.error = err instanceof Error ? `${err.message} (Saved locally on this browser.)` : 'Saved locally; Firestore sync failed.';
      } finally {
        s.saving = false;
        onSettingsChanged?.();
        paint();
      }
    });

    container.querySelector('#pc-reset-defaults')?.addEventListener('click', async () => {
      s.settings = resetPortalSettings();
      s.error = null;
      s.saving = true;
      paint();
      try {
        s.settings = await resetPortalSettingsInFirestore(actor);
        if (token) {
          await gasCall('admin/system', { op: 'update', resetPortalSettings: true }, { token, skipAuthHandler: true }).catch(() => {});
        }
        s.notice = 'Restored default portal settings globally in Firebase Firestore.';
      } catch (err) {
        s.error = err instanceof Error ? `${err.message} (Reset locally.)` : 'Reset locally; Firestore sync failed.';
      } finally {
        s.saving = false;
        onSettingsChanged?.();
        paint();
      }
    });

    container.querySelector('#pc-import-emails')?.addEventListener('click', () => {
      openModal({
        title: 'Import Linked Gmail Directory (JSON → Firestore)',
        description: 'Merge a previously exported JSON backup of student Gmail mappings (respects max Gmail cap per student).',
        bodyHtml: `
          <div class="stack-sm">
            <div class="drop-zone" id="pc-imp-zone">
              <span>${ICONS.upload('icon-sm')} Drag &amp; drop a <strong>.json</strong> file or browse</span>
              <label class="btn btn-secondary btn-xs" style="cursor:pointer;">Choose JSON<input type="file" accept=".json,application/json" hidden id="pc-imp-file" /></label>
            </div>
            <textarea class="textarea textarea-code" rows="8" id="pc-imp-text" placeholder='{"directory":{"10B01":[{"email":"student@gmail.com"}]}}'></textarea>
            <div id="pc-imp-msg"></div>
            <div class="modal-foot">
              <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
              <button type="button" class="btn btn-primary" id="pc-imp-run">Import &amp; Merge</button>
            </div>
          </div>
        `,
        onMount(mRoot, close) {
          const textEl = mRoot.querySelector('#pc-imp-text');
          const msgEl = mRoot.querySelector('#pc-imp-msg');
          mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
          bindDropZone(mRoot.querySelector('#pc-imp-zone'), mRoot.querySelector('#pc-imp-file'), {
            acceptExtensions: ['.json'],
            onLoaded(text, file) {
              textEl.value = text;
              msgEl.innerHTML = bannerHtml('info', `Loaded <strong>${esc(file.name)}</strong>.`);
            },
            onError(msg) {
              msgEl.innerHTML = bannerHtml('error', esc(msg));
            },
          });
          mRoot.querySelector('#pc-imp-run')?.addEventListener('click', async () => {
            const rawText = textEl.value;
            const res = importEmailDirectoryJson(rawText);
            if (!res.ok) {
              msgEl.innerHTML = bannerHtml('error', esc(res.error));
              return;
            }
            let syncedNote = '';
            try {
              const parsed = JSON.parse(rawText);
              const dir = parsed?.directory && typeof parsed.directory === 'object' ? parsed.directory : parsed;
              const rows = [];
              if (dir && typeof dir === 'object') {
                Object.entries(dir).forEach(([rollNumber, list]) => {
                  if (!Array.isArray(list)) return;
                  list.forEach((item) => {
                    const email = typeof item === 'string' ? item : item?.email;
                    if (email) rows.push({ rollNumber, email, verified: Boolean(item?.verified), displayName: item?.displayName || '' });
                  });
                });
              }
              if (rows.length) {
                const fsRes = await bulkImportStudentEmailsToFirestore(rows.slice(0, 500), 'admin_json', actor);
                const sAdded = fsRes.filter((r) => r.ok && !r.alreadyLinked).length;
                syncedNote = ` (Synced ${sAdded} new in Firestore.)`;
                if (token) {
                  await gasCall('admin/students', { op: 'bulkImportEmails', rows: rows.slice(0, 500) }, { token, skipAuthHandler: true }).catch(() => {});
                }
              }
            } catch (err) {
              syncedNote = ` (${err instanceof Error ? err.message : 'Firestore sync partial.'})`;
            }
            s.notice = `Merged linked Gmail directory: ${res.added} added, ${res.skipped} skipped.${syncedNote}`;
            close();
            await refreshEmails();
          });
        },
      });
    });

    container.querySelectorAll('[data-pc-rm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const [roll, email] = btn.dataset.pcRm.split('||');
        await unlinkStudentEmail({ rollNumber: roll, email }, actor).catch(() => {});
        await unlinkEmailFromStudent(roll, email);
        if (token) {
          await gasCall('admin/students', { op: 'unlinkEmail', rollNumber: roll, email }, { token, skipAuthHandler: true }).catch(() => {});
        }
        s.notice = `Unlinked ${email} from Roll ${roll} in Firestore.`;
        await refreshEmails();
      });
    });

    container.querySelector('#pc-clear-locks')?.addEventListener('click', () => {
      const n = clearAllLocalAttemptLocks();
      s.notice = `Cleared ${n} local attempt lock(s) on this browser.`;
      paint();
    });

    container.querySelector('#pc-clear-integrity')?.addEventListener('click', () => {
      const n = clearAllLocalIntegrity();
      s.notice = `Cleared ${n} local integrity/sneak-out record(s) on this browser.`;
      paint();
    });

    container.querySelector('#pc-clear-cookies')?.addEventListener('click', async () => {
      clearAllPasswordCookiesOnDevice();
      s.notice = 'Cleared all saved encrypted login cookies on this browser.';
      await refreshEmails();
    });
  }

  void refreshEmails();
}
