import { gasCall } from '../../gas-client.js';
import { ICONS } from '../../icons.js';
import { bannerHtml, loadingRowsHtml, openModal, pageHeaderHtml } from '../../ui.js';
import { esc, formatIstDateTime } from '../../utils.js';

export function mountAccounts(container, { token, currentAdminId }) {
  const s = { accounts: [], loading: true, busy: null, error: null, notice: null };

  async function load() {
    s.loading = true; s.error = null; paint();
    try {
      const res = await gasCall('admin/accounts', { op: 'list' }, { token });
      s.accounts = res.data.accounts || [];
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Failed to load administrator accounts.';
    } finally {
      s.loading = false; paint();
    }
  }

  function openCreate() {
    openModal({
      title: 'Create Admin Account',
      bodyHtml: `
        <form id="acc-form" class="stack-sm">
          <div><label class="field-label">Username</label><input class="input" name="username" minlength="3" required /></div>
          <div><label class="field-label">Display Name</label><input class="input" name="displayName" /></div>
          <div><label class="field-label">Role</label><select class="select" name="role"><option value="ADMIN">ADMIN</option><option value="SUPER_ADMIN">SUPER_ADMIN</option></select></div>
          <div><label class="field-label">Password (min 10 characters)</label><input class="input" type="password" name="password" minlength="10" required /></div>
          <div class="modal-foot"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Create Account</button></div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#acc-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await gasCall('admin/accounts', { op: 'create', username: fd.get('username'), displayName: fd.get('displayName') || fd.get('username'), role: fd.get('role'), password: fd.get('password') }, { token });
            s.notice = `Created ${fd.get('role')} account "${fd.get('username')}".`;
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

  function openReset(a) {
    openModal({
      title: `Reset password: ${a.username}`,
      bodyHtml: `
        <form id="rst-form" class="stack-sm">
          <div><label class="field-label">New Password (min 10 characters)</label><input class="input" type="password" name="password" minlength="10" required /></div>
          <div class="modal-foot"><button type="button" class="btn btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn btn-primary">Reset Password</button></div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#rst-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await gasCall('admin/accounts', { op: 'resetPassword', adminId: a.adminId, password: fd.get('password') }, { token });
            s.notice = `Password reset for ${a.username}; active sessions revoked.`;
            close();
            paint();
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
    s.busy = adminId; s.error = null; s.notice = null; paint();
    try {
      await gasCall('admin/accounts', { op, adminId, ...extra }, { token });
      s.notice = `Updated account ${adminId}.`;
      void load();
    } catch (err) {
      s.error = err instanceof Error ? err.message : 'Account update failed.';
    } finally { s.busy = null; paint(); }
  }

  function paint() {
    const header = pageHeaderHtml({
      title: 'Admin Accounts',
      description: 'Super Admin-only management of administrator roles, status, passwords, and active sessions.',
      actionsHtml: `
        <button type="button" class="btn btn-secondary btn-xs" id="acc-refresh">${ICONS.refresh(s.loading ? 'icon-sm spin' : 'icon-sm')} Refresh</button>
        <button type="button" class="btn btn-primary btn-xs" id="acc-new">${ICONS.plus('icon-sm')} New Account</button>
      `,
    });

    const table = s.loading
      ? loadingRowsHtml(4)
      : `<div class="table-wrap"><div class="table-scroll"><table class="data-table">
          <thead><tr><th>Account</th><th>Role</th><th>Status</th><th>Last Login (IST)</th><th class="text-right">Actions</th></tr></thead>
          <tbody>
            ${s.accounts
              .map((a) => {
                const isSelf = a.adminId === currentAdminId;
                return `<tr>
                  <td><div class="fw-500">${esc(a.displayName)} ${isSelf ? '(You)' : ''}</div><div class="mono text-xs text-muted">${esc(a.username)}</div></td>
                  <td class="mono text-xs fw-600">${esc(a.role)}</td>
                  <td class="text-xs fw-600 ${a.active ? 'st-ok' : 'st-neutral'}">${a.active ? 'ACTIVE' : 'INACTIVE'}</td>
                  <td class="text-xs text-muted tabular" style="white-space:nowrap;">${esc(formatIstDateTime(a.lastLoginAt))}</td>
                  <td class="text-right" style="white-space:nowrap;">
                    <div class="inline-flex items-center gap-3">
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

    container.innerHTML = `<div class="stack">${header}${s.error ? bannerHtml('error', esc(s.error)) : ''}${s.notice ? bannerHtml('success', esc(s.notice)) : ''}${table}</div>`;
    container.querySelector('#acc-refresh')?.addEventListener('click', () => void load());
    container.querySelector('#acc-new')?.addEventListener('click', openCreate);
    container.querySelectorAll('[data-rst]').forEach((b) => b.addEventListener('click', () => openReset(s.accounts.find((x) => x.adminId === b.dataset.rst))));
    container.querySelectorAll('[data-rev]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.rev, 'revokeSessions')));
    container.querySelectorAll('[data-role]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.role, 'setRole', { role: b.dataset.to })));
    container.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => void runOp(b.dataset.act, 'setActive', { active: b.dataset.flag === 'true' })));
  }

  void load();
}
