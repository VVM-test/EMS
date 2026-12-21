import { getUserContactEmail, saveUserContactEmail } from '../../extras.js';
import { auth } from '../../firebase.js';
import {
  createAdminAccount,
  exchangeFirebaseTokenForGas,
  listAdminAccounts,
  reconcileGasAdminsIntoFirestore,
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

export function mountAccounts(container, { token, currentAdminId, currentAdminUid, currentAdminEmail, attachGasToken }) {
  let activeToken = token || null;
  let tokenExpiresAt = null;
  const actor = { type: 'admin', id: currentAdminId, uid: currentAdminUid, email: currentAdminEmail };
  const s = { accounts: [], loading: true, busy: null, importing: false, error: null, notice: null };

  async function ensureGasToken() {
    if (activeToken) return activeToken;
    if (auth.currentUser) {
      const ex = await exchangeFirebaseTokenForGas(auth.currentUser, 'admin');
      if (ex?.token) {
        activeToken = ex.token;
        tokenExpiresAt = ex.expiresAt || null;
        return activeToken;
      }
    }
    return null;
  }

  async function load() {
    s.loading = true;
    s.error = null;
    paint();
    const hadToken = Boolean(activeToken);
    let acquiredToken = null;
    try {
      const tok = await ensureGasToken();
      if (tok && !hadToken) acquiredToken = tok;
      s.accounts = await listAdminAccounts();
      if (tok) {
        const gasRes = await gasCall('admin/accounts', { op: 'list' }, { token: tok, skipAuthHandler: true }).catch(() => null);
        const gasList = gasRes?.data?.accounts || [];
        const reconciled = await reconcileGasAdminsIntoFirestore(s.accounts, gasList, actor);
        if (reconciled) {
          s.accounts = await listAdminAccounts();
        }
      }
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load administrator accounts from Firestore.';
    } finally {
      s.loading = false;
      paint();
      if (acquiredToken && attachGasToken) {
        attachGasToken(acquiredToken, tokenExpiresAt);
      }
    }
  }

  function openCreate() {
    openModal({
      title: 'Create Admin Account',
      description: 'Set a username, role, and initial password. Their real Gmail ID will be collected automatically when they first sign in.',
      bodyHtml: `
        <form id="acc-form" class="stack-sm">
          <div><label class="field-label">Username</label><input class="input" name="username" minlength="3" required placeholder="e.g. nkarthika" /></div>
          <div><label class="field-label">Display Name</label><input class="input" name="displayName" placeholder="Full Name" /></div>
          <div><label class="field-label">Role</label><select class="select" name="role"><option value="ADMIN">ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></select></div>
          <div><label class="field-label">Initial Password (min 10 chars)</label><input class="input" type="password" name="password" minlength="10" required placeholder="At least 10 characters" /></div>
          <p class="text-xs text-muted">No placeholder Firebase account is created—the Exam Engine verifies their password on first login and prompts for their Google account.</p>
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
          const role = String(fd.get('role') || 'ADMIN');
          const password = String(fd.get('password') || '');
          const hadToken = Boolean(activeToken);
          try {
            const tok = await ensureGasToken();
            if (!tok) {
              throw new Error('Connect the Exam Engine first (via Overview or Integrations) so the new administrator password can be stored in Apps Script.');
            }
            const gasRes = await gasCall(
              'admin/accounts',
              { op: 'create', username, displayName, role, password },
              { token: tok, skipAuthHandler: true },
            );
            const res = await createAdminAccount(
              {
                adminId: gasRes?.data?.adminId || '',
                username,
                displayName,
                role,
                password,
                hasGasEngine: true,
              },
              actor,
            );
            s.notice = `Created ${role} account "${res.account.username}".${res.authProvisionNote || ''}`;
            close();
            if (!hadToken && tok && attachGasToken) {
              attachGasToken(tok, tokenExpiresAt);
            } else {
              void load();
            }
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
      description: 'Update administrator display name or linked Google sign-in email (collected automatically on first login if left blank).',
      bodyHtml: `
        <form id="edit-acc-form" class="stack-sm">
          <div><label class="field-label">Username</label><input class="input mono" value="${esc(a.username)}" disabled /></div>
          <div><label class="field-label">Display Name</label><input class="input" name="displayName" value="${esc(a.displayName || '')}" required /></div>
          <div><label class="field-label">Linked Google Email (optional)</label><input class="input mono" type="email" name="contactEmail" value="${esc(currentEmail)}" placeholder="Collected on first login if blank" /></div>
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
            if (activeToken) {
              try {
                await gasCall('admin/accounts', { op: 'update', adminId: a.adminId, displayName, contactEmail: email }, { token: activeToken, skipAuthHandler: true });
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
    const authIdentifierLabel = hasRealAuthEmail ? a.authEmail : a.contactEmail || a.username;
    openModal({
      title: `Password & Session Control: ${a.username}`,
      description: 'Update the Exam Engine password, send a Firebase password reset email, or revoke active sessions.',
      bodyHtml: `
        <div class="stack-sm">
          <div class="summary-box text-xs stack-xs">
            <div><span class="text-muted">Auth Identifier:</span> <span class="mono">${esc(authIdentifierLabel)}</span></div>
            <div><span class="text-muted">Linked Google Email:</span> <span class="mono">${esc(a.contactEmail || 'Pending first login')}</span></div>
          </div>
          ${
            resetTarget
              ? `<p class="text-xs text-muted">Send a Firebase password reset link directly to <strong class="mono">${esc(resetTarget)}</strong>.</p>`
              : `<p class="text-xs text-muted">Email link pending: this administrator will verify and link their real Google account on first login (or sign in via Exam Engine password).</p>`
          }
          ${
            activeToken
              ? `<form id="rst-gas-form" class="stack-sm mt-2">
                  <div><label class="field-label">Apps Script Engine Password (min 10 chars)</label><input class="input" type="password" name="password" minlength="10" required /></div>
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
            await gasCall('admin/accounts', { op: 'resetPassword', adminId: a.adminId, password: fd.get('password') }, { token: activeToken, skipAuthHandler: true });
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
      if (activeToken) {
        await gasCall('admin/accounts', { op, adminId, ...extra }, { token: activeToken, skipAuthHandler: true }).catch(() => {});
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
    const tok = await ensureGasToken();
    if (!tok) return;
    s.importing = true;
    s.error = null;
    s.notice = null;
    paint();
    try {
      const res = await syncAccountsFromGasToFirestore({ token: tok, includeStudents: false, includeAdmins: true }, actor);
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
      title: 'Admin Accounts',
      description: 'Manage administrator credentials, roles, first-login Gmail links, and session revocation.',
      actionsHtml: `
        ${activeToken ? `<button type="button" class="btn btn-secondary btn-xs" id="acc-sync-gas" ${s.importing ? 'disabled' : ''}>${ICONS.download('icon-sm')} ${s.importing ? 'Syncing…' : 'Sync from GAS'}</button>` : ''}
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
                <td class="text-xs fw-600 ${a.active ? 'st-ok' : 'st-neutral'}">${a.active ? 'Active' : 'Inactive'}</td>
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
