import { getUserContactEmail, saveUserContactEmail } from '../../extras.js';
import {
  createAdminAccount,
  listAdminAccounts,
  revokeAdminSessions,
  sendFirebasePasswordReset,
  setAdminActive,
  setAdminRole,
  syncAccountsFromGasToFirestore,
  updateAdminAccount,
} from '../../firebase-auth-db.js';
import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, emptyStateHtml, loadingRowsHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime } from '../../utils.js';

export function mountAccounts(container, { token, currentAdminId, currentAdminUid, currentAdminEmail }) {
  const actor = { type: 'admin', id: currentAdminId, uid: currentAdminUid, email: currentAdminEmail };
  const s = { accounts: [], loading: true, busy: null, importing: false, error: null, notice: null };

  async function load() {
    s.loading = true;
    s.error = null;
    paint();
    try {
      s.accounts = await listAdminAccounts();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load administrator accounts from Firestore.';
    } finally {
      s.loading = false;
      paint();
    }
  }

  function openCreate() {
    openModal({
      title: 'Create Admin Account (Firebase)',
      description: 'Provide a password (for Username login) and/or a Google Email (for instant Sign in with Google).',
      bodyHtml: `
        <form id="acc-form" class="stack-sm">
          <div><label class="field-label">Username</label><input class="input" name="username" minlength="3" required placeholder="e.g. coordinator1" /></div>
          <div><label class="field-label">Display Name</label><input class="input" name="displayName" placeholder="Full Name" /></div>
          <div><label class="field-label">Google / Contact Email (for Sign in with Google)</label><input class="input mono" type="email" name="contactEmail" placeholder="teacher@gmail.com" /></div>
          <div><label class="field-label">Role</label><select class="select" name="role"><option value="ADMIN">ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></select></div>
          <div><label class="field-label">Password (min 10 chars, optional if Google email set)</label><input class="input" type="password" name="password" minlength="10" placeholder="Leave blank for Google Sign-In only" /></div>
          <div class="modal-foot"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Create Account</button></div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#acc-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const username = String(fd.get('username') || '').trim();
          const displayName = String(fd.get('displayName') || username).trim();
          const contactEmail = String(fd.get('contactEmail') || '').trim().toLowerCase();
          const role = String(fd.get('role') || 'ADMIN');
          const password = String(fd.get('password') || '');
          try {
            const res = await createAdminAccount({ username, displayName, role, contactEmail, password }, actor);
            if (contactEmail) saveUserContactEmail(role, username, contactEmail, displayName);
            if (token && password) {
              try {
                await gasCall('admin/accounts', { op: 'create', username, displayName, role, password }, { token, skipAuthHandler: true });
              } catch {
                // optional GAS mirror
              }
            }
            s.notice = `Created ${role} account "${res.account.username}" in Firebase.${res.authProvisionNote || ''}`;
            close();
            void load();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Create failed.';
            close();
            paint();
          }
        });
      },
    });
  }

  function openEdit(a) {
    const saved = getUserContactEmail(a.role, a.username) || getUserContactEmail('ADMIN', a.username) || getUserContactEmail('SUPER_ADMIN', a.username);
    const currentEmail = a.contactEmail || saved?.email || '';
    openModal({
      title: `Edit Admin: ${a.username}`,
      description: 'Update administrator display name and linked Google sign-in email in Firestore.',
      bodyHtml: `
        <form id="edit-acc-form" class="stack-sm">
          <div><label class="field-label">Username</label><input class="input mono" value="${esc(a.username)}" disabled /></div>
          <div><label class="field-label">Display Name</label><input class="input" name="displayName" value="${esc(a.displayName || '')}" required /></div>
          <div><label class="field-label">Google / Contact Email</label><input class="input mono" type="email" name="contactEmail" value="${esc(currentEmail)}" placeholder="admin@school.org" /></div>
          <div class="modal-foot"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Save Changes</button></div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#edit-acc-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const displayName = String(fd.get('displayName') || '').trim();
          const email = String(fd.get('contactEmail') || '').trim().toLowerCase();
          try {
            await updateAdminAccount({ adminId: a.adminId, displayName, contactEmail: email }, actor);
            if (email) saveUserContactEmail(a.role, a.username, email, displayName);
            if (token) {
              try {
                await gasCall('admin/accounts', { op: 'update', adminId: a.adminId, displayName, contactEmail: email }, { token, skipAuthHandler: true });
              } catch {
                // optional GAS mirror
              }
            }
            s.notice = `Updated ${a.username} in Firebase Firestore.`;
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Update failed.';
          }
          close();
          void load();
        });
      },
    });
  }

  function openReset(a) {
    const hasRealAuthEmail = a.authEmail && !a.authEmail.endsWith('.vvm-lms.local');
    const resetTarget = a.contactEmail || (hasRealAuthEmail ? a.authEmail : '');
    openModal({
      title: `Password & Session Control: ${a.username}`,
      description: 'Firebase Auth enforces client-safe password resets via verified email or session revocation.',
      bodyHtml: `
        <div class="stack-sm">
          <div class="summary-box text-xs stack-xs">
            <div><span class="text-muted">Auth Identifier:</span> <span class="mono">${esc(a.authEmail || a.username)}</span></div>
            <div><span class="text-muted">Contact Google Email:</span> <span class="mono">${esc(a.contactEmail || 'None set')}</span></div>
          </div>
          ${
            hasRealAuthEmail
              ? `<p class="text-xs text-muted">Send a Firebase password reset link directly to <strong class="mono">${esc(resetTarget)}</strong>.</p>`
              : `<p class="text-xs text-muted">This account signs in with synthetic ID <code class="mono">${esc(a.authEmail || `${a.username}@admin.vvm-lms.local`)}</code> or Google Sign-In. You can update its password in Firebase Console → Authentication → Users, or revoke all active sessions below.</p>`
          }
          ${
            token
              ? `<form id="rst-gas-form" class="stack-sm mt-2">
                  <div><label class="field-label">Apps Script Engine Password (optional mirror, min 10 chars)</label><input class="input" type="password" name="password" minlength="10" required /></div>
                  <div class="modal-foot" style="justify-content:space-between;">
                    <button type="button" class="btn btn-secondary btn-xs" data-cancel>Close</button>
                    <button type="submit" class="btn btn-primary btn-xs">Update GAS Password</button>
                  </div>
                </form>`
              : `<div class="modal-foot" style="justify-content:space-between;">
                  <button type="button" class="btn btn-secondary btn-xs" data-cancel>Close</button>
                  ${hasRealAuthEmail ? `<button type="button" class="btn btn-primary btn-xs" id="btn-fb-send-reset">Send Reset Email</button>` : ''}
                </div>`
          }
        </div>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#btn-fb-send-reset')?.addEventListener('click', async () => {
          try {
            await sendFirebasePasswordReset(resetTarget);
            s.notice = `Sent Firebase password reset email to ${resetTarget}.`;
            close();
            paint();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Failed to send password reset email.';
            close();
            paint();
          }
        });
        mRoot.querySelector('#rst-gas-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await gasCall('admin/accounts', { op: 'resetPassword', adminId: a.adminId, password: fd.get('password') }, { token, skipAuthHandler: true });
            await revokeAdminSessions({ adminId: a.adminId }, actor);
            s.notice = `Updated Apps Script password and revoked active sessions for ${a.username}.`;
            close();
            void load();
          } catch (err) {
            s.error = err instanceof Error ? err.message : 'Reset failed.';
            close();
            paint();
          }
        });
      },
    });
  }

  async function runOp(adminId, op, extra = {}) {
    s.busy = adminId;
    s.error = null;
    s.notice = null;
    paint();
    try {
      if (op === 'revokeSessions') {
        await revokeAdminSessions({ adminId }, actor);
        s.notice = `Revoked active Firebase sessions for ${adminId}.`;
      } else if (op === 'setRole') {
        await setAdminRole({ adminId, role: extra.role, currentAdminId }, actor);
        s.notice = `Updated role for ${adminId} to ${extra.role}.`;
      } else if (op === 'setActive') {
        await setAdminActive({ adminId, active: extra.active, currentAdminId }, actor);
        s.notice = `${extra.active ? 'Activated' : 'Deactivated'} account ${adminId}.`;
      }
      if (token) {
        await gasCall('admin/accounts', { op, adminId, ...extra }, { token, skipAuthHandler: true }).catch(() => {});
      }
      await load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Account update failed.';
    } finally {
      s.busy = null;
      paint();
    }
  }

  async function handleGasSync() {
    if (!token) return;
    s.importing = true;
    s.error = null;
    s.notice = null;
    paint();
    try {
      const res = await syncAccountsFromGasToFirestore({ token, includeStudents: false, includeAdmins: true }, actor);
      s.notice = `Imported ${res.adminsSynced} administrator account(s) from Apps Script into Firestore.`;
      await load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to import admin accounts from Apps Script.';
    } finally {
      s.importing = false;
      paint();
    }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Admin Accounts (Firebase)',
      description: 'Super Admin management of administrator roles, Google sign-in links, status, and Firebase session revocation.',
      actionsHtml: `
        ${token ? `<button type="button" class="btn btn-secondary btn-xs" id="acc-sync-gas" ${s.importing ? 'disabled' : ''}>${ICONS.download('icon-sm')} ${s.importing ? 'Syncing…' : 'Sync from GAS'}</button>` : ''}
        <button type="button" class="btn btn-secondary btn-xs" id="acc-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
        <button type="button" class="btn btn-primary btn-xs" id="acc-new">${ICONS.plus('icon-sm')} New Account</button>
      `,
    });

    let table = '';
    if (s.loading) {
      table = loadingRowsHtml(4);
    } else if (!s.accounts.length) {
      table = emptyStateHtml(
        'No administrator accounts in Firestore yet',
        'Create a new administrator account or sync existing accounts from Apps Script.',
      );
    } else {
      table = `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
        <thead><tr><th>Account</th><th>Role</th><th>Status</th><th>Last Login (IST)</th><th class="text-right">Actions</th></tr></thead>
        <tbody>
          ${s.accounts
            .map((a) => {
              const isSelf = a.adminId === currentAdminId;
              const saved = getUserContactEmail(a.role, a.username) || getUserContactEmail('ADMIN', a.username) || getUserContactEmail('SUPER_ADMIN', a.username);
              const emailLabel = a.contactEmail || saved?.email || '';
              return `<tr>
                <td>
                  <div class="fw-500">${esc(a.displayName)} ${isSelf ? '(You)' : ''}</div>
                  <div class="mono text-xs text-muted">${esc(a.username)}${emailLabel ? ` · ${esc(emailLabel)}` : ''}</div>
                </td>
                <td class="mono text-xs fw-600">${esc(a.role)}</td>
                <td class="text-xs fw-600 ${a.active ? 'st-ok' : 'st-neutral'}">${a.active ? 'ACTIVE' : 'INACTIVE'}</td>
                <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(a.lastLoginAt))}</td>
                <td class="text-right" style="white-space:nowrap;">
                  <div class="inline-flex items-center gap-3">
                    <button type="button" class="btn-link" data-edit-acc="${esc(a.adminId)}">Edit</button>
                    <button type="button" class="btn-link" data-rst="${esc(a.adminId)}">Reset PW</button>
                    <button type="button" class="btn-link warn" data-rev="${esc(a.adminId)}" ${s.busy === a.adminId ? 'disabled' : ''}>Revoke</button>
                    ${
                      !isSelf
                        ? `<button type="button" class="btn-link muted" data-role="${esc(a.adminId)}" data-to="${a.role === 'ADMIN' ? 'SUPER_ADMIN' : 'ADMIN'}">Make ${a.role === 'ADMIN' ? 'Super' : 'Admin'}</button>
                           <button type="button" class="btn-link ${a.active ? 'err' : 'ok'}" data-act="${esc(a.adminId)}" data-flag="${!a.active}">${a.active ? 'Deactivate' : 'Activate'}</button>`
                        : ''
                    }
                  </div>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table></div></div>`;
    }

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${table}</div>`;
    container.querySelector('#acc-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#acc-sync-gas')?.addEventListener('click', () => void handleGasSync());
    container.querySelector('#acc-new')?.addEventListener('click', openCreate);
    container.querySelectorAll('[data-edit-acc]').forEach((b) => b.addEventListener('click', () => openEdit(s.accounts.find((x) => x.adminId === b.dataset.editAcc))));
    container.querySelectorAll('[data-rst]').forEach((b) => b.addEventListener('click', () => openReset(s.accounts.find((x) => x.adminId === b.dataset.rst))));
    container.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.rev, 'revokeSessions')));
    container.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.role, 'setRole', { role: b.dataset.to })));
    container.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.act, 'setActive', { active: b.dataset.flag === 'true' })));
  }

  void load();
}
