import { CONFIG, getPortalSettings } from '../config.js';
import { getTheme, toggleTheme } from '../extras.js';
import { gasCall } from '../gas-client.js';
import { ICONS } from '../icons.js';
import { bannerHtml } from '../ui.js';
import { esc } from '../utils.js';
import { mountAccounts } from './admin/accounts.js';
import { mountAnalytics } from './admin/analytics.js';
import { mountAuditLogs } from './admin/audit-logs.js';
import { mountBackups } from './admin/backups.js';
import { mountExports } from './admin/exports.js';
import { mountIntegrations } from './admin/integrations.js';
import { mountOverview } from './admin/overview.js';
import { mountPortalControls } from './admin/portal-controls.js';
import { mountPublishing } from './admin/publishing.js';
import { mountResults } from './admin/results.js';
import { mountSchedules } from './admin/schedules.js';
import { mountStudents } from './admin/students.js';
import { mountTests } from './admin/tests.js';

const NAV_GROUPS = [
  {
    title: 'Operations',
    items: [
      { id: 'overview', label: 'Overview', icon: 'dashboard' },
      { id: 'tests', label: 'Test Workspace', icon: 'fileText' },
      { id: 'schedules', label: 'Scheduler', icon: 'calendar' },
      { id: 'publishing', label: 'Publishing', icon: 'branch' },
      { id: 'students', label: 'Students', icon: 'users' },
    ],
  },
  {
    title: 'Insights',
    items: [
      { id: 'results', label: 'Results', icon: 'clipboard' },
      { id: 'analytics', label: 'Analytics', icon: 'chart' },
      { id: 'exports', label: 'Exports', icon: 'download' },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'portal-controls', label: 'Portal Controls', icon: 'shieldCheck' },
      { id: 'integrations', label: 'Integrations', icon: 'settings' },
      { id: 'audit-logs', label: 'Audit Logs', icon: 'scroll' },
      { id: 'backups', label: 'Backups', icon: 'database', superOnly: true },
      { id: 'accounts', label: 'Admin Accounts', icon: 'shield', superOnly: true },
    ],
  },
];

const GAS_ONLY_SECTIONS = new Set([
  'tests',
  'publishing',
  'schedules',
  'results',
  'analytics',
  'exports',
  'integrations',
  'backups',
]);

export function renderAdminPortal(root, ctx) {
  const admin = ctx.session.user;
  const token = ctx.session.token;
  const isSuperAdmin = ctx.session.role === 'SUPER_ADMIN';

  let section = 'overview';
  let mobileOpen = false;
  let gasBridgeError = null;
  let gasBridgeBusy = false;

  const allItems = NAV_GROUPS.flatMap((g) => g.items);

  function navHtml() {
    const ps = getPortalSettings();
    return `
      <div class="sidebar-head">
        <span class="brand"><span class="brand-mark" aria-hidden="true">${ICONS.crest('icon-sm')}</span><span>${esc(ps.appName || CONFIG.APP_NAME)}</span></span>
        <button type="button" class="mobile-menu-btn" data-close-drawer aria-label="Close navigation">${ICONS.x()}</button>
      </div>
      <nav class="sidebar-nav" aria-label="Admin navigation">
        ${NAV_GROUPS.map((g) => {
          const items = g.items.filter((i) => !i.superOnly || isSuperAdmin);
          return `<div class="nav-group">
            <div class="nav-group-title">${esc(g.title)}</div>
            ${items
              .map(
                (i) => `<button type="button" class="nav-item ${section === i.id ? 'active' : ''}" data-nav-id="${i.id}">
                  ${ICONS[i.icon]()} ${esc(i.label)}
                </button>`,
              )
              .join('')}
          </div>`;
        }).join('')}
      </nav>
      <div class="sidebar-foot">
        <div class="text-sm fw-600 truncate">${esc(admin.displayName)}</div>
        <div class="text-xs text-muted">${esc(admin.username || admin.contactEmail)} · ${isSuperAdmin ? 'Super Admin' : 'Admin'}</div>
        <button type="button" class="btn btn-ghost w-full mt-3" data-logout>${ICONS.logout('icon-sm')} Sign Out</button>
      </div>
    `;
  }

  function renderGasBridgeCard(container, label) {
    const be = ctx.getBackend ? ctx.getBackend() : null;
    const versionNote =
      be?.reachable && be?.version && be.version < '1.4.0'
        ? ` Currently detected deployment is <span class="mono">v${esc(be.version)}</span> — redeploy <span class="mono">Code.gs (v1.4.0)</span> via <strong>Manage deployments → Edit → New version</strong> for automatic Google SSO, or sign in below.`
        : '';
    container.innerHTML = `
      <div class="stack" style="max-width:520px;">
        <div>
          <h1 style="font-size:22px;">${esc(label)}</h1>
          <p class="text-sm text-muted mt-1">
            You are signed in via Firebase${ctx.session.googleEmail ? ` (<span class="mono">${esc(ctx.session.googleEmail)}</span>)` : ''}. Sign in once with an Apps Script administrator credential to unlock Google Drive/Sheets exam operations.${versionNote}
          </p>
        </div>
        ${gasBridgeError ? bannerHtml('error', esc(gasBridgeError)) : ''}
        <form id="adm-gas-bridge-form" class="card card-pad stack-sm">
          <div>
            <label class="field-label" for="adm-gas-un">Apps Script Admin Username</label>
            <input class="input" id="adm-gas-un" name="username" value="${esc(admin.username || '')}" autocomplete="username" required />
          </div>
          <div>
            <label class="field-label" for="adm-gas-pw">Apps Script Admin Password</label>
            <input class="input" id="adm-gas-pw" name="password" type="password" autocomplete="current-password" required />
          </div>
          <div class="flex items-center justify-between gap-2 pt-1">
            <span class="text-xs text-muted">Firebase manages accounts &amp; portal policies natively.</span>
            <button type="submit" class="btn btn-primary btn-xs" ${gasBridgeBusy ? 'disabled' : ''}>
              ${gasBridgeBusy ? 'Connecting…' : 'Connect Exam Engine'}
            </button>
          </div>
        </form>
      </div>
    `;
    container.querySelector('#adm-gas-bridge-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      gasBridgeBusy = true;
      gasBridgeError = null;
      renderGasBridgeCard(container, label);
      try {
        const res = await gasCall(
          'auth/admin/login',
          { username: String(fd.get('username') || '').trim(), password: String(fd.get('password') || '') },
          { skipAuthHandler: true },
        );
        ctx.attachGasToken(res.data.token, res.data.expiresAt);
      } catch (err) {
        gasBridgeBusy = false;
        gasBridgeError = err instanceof Error ? err.message : 'Apps Script sign-in failed.';
        renderGasBridgeCard(container, label);
      }
    });
  }

  function mountModule(container) {
    const activeLabel = allItems.find((i) => i.id === section)?.label || 'Overview';
    if (!token && GAS_ONLY_SECTIONS.has(section)) {
      if (section === 'backups' && !isSuperAdmin) {
        section = 'overview';
      } else {
        renderGasBridgeCard(container, activeLabel);
        return;
      }
    }

    const props = {
      token,
      isSuperAdmin,
      currentAdminId: admin.adminId,
      currentAdminUid: ctx.session.firebaseUid || admin.uid || '',
      currentAdminEmail: ctx.session.googleEmail || admin.contactEmail || '',
      currentUsername: admin.username || '',
      getBackend: ctx.getBackend,
      refreshBackend: ctx.refreshBackend,
      attachGasToken: ctx.attachGasToken,
      navigate,
      onSettingsChanged: () => paint(),
    };
    switch (section) {
      case 'overview': mountOverview(container, props); break;
      case 'tests': mountTests(container, props); break;
      case 'publishing': mountPublishing(container, props); break;
      case 'schedules': mountSchedules(container, props); break;
      case 'students': mountStudents(container, props); break;
      case 'results': mountResults(container, props); break;
      case 'analytics': mountAnalytics(container, props); break;
      case 'exports': mountExports(container, props); break;
      case 'portal-controls': mountPortalControls(container, props); break;
      case 'integrations': mountIntegrations(container, props); break;
      case 'audit-logs': mountAuditLogs(container, props); break;
      case 'backups':
        if (isSuperAdmin) mountBackups(container, props);
        else mountOverview(container, props);
        break;
      case 'accounts':
        if (isSuperAdmin) mountAccounts(container, props);
        else mountOverview(container, props);
        break;
      default: mountOverview(container, props);
    }
  }

  function navigate(id) {
    const target = allItems.find((i) => i.id === id);
    if (target?.superOnly && !isSuperAdmin) return;
    section = id;
    mobileOpen = false;
    paint();
  }

  function paint() {
    const activeLabel = allItems.find((i) => i.id === section)?.label || 'Overview';

    root.innerHTML = `
      <div class="admin-shell">
        <aside class="admin-sidebar">${navHtml()}</aside>
        ${mobileOpen ? `<div class="drawer-backdrop" id="adm-drawer-bg"><aside class="drawer-panel">${navHtml()}</aside></div>` : ''}
        <div class="admin-main-col">
          <header class="admin-topbar">
            <div class="flex items-center gap-3">
              <button type="button" class="mobile-menu-btn" id="adm-menu-btn" aria-label="Open menu">${ICONS.menu()}</button>
              <p class="text-sm text-muted truncate">Admin Console <span style="margin:0 6px;color:var(--border-strong);">/</span> <strong style="color:var(--text);">${esc(activeLabel)}</strong></p>
            </div>
            <div class="flex items-center gap-3">
              <button type="button" class="icon-btn" id="adm-theme-btn" aria-label="Toggle color theme" title="Toggle light/dark theme">
                ${getTheme() === 'dark' ? ICONS.sun('icon-sm') : ICONS.moon('icon-sm')}
              </button>
              <span class="text-xs fw-500 text-muted hide-mobile">${isSuperAdmin ? 'Super Admin' : 'Admin'} · ${esc(getPortalSettings().institutionShort || CONFIG.INSTITUTION_SHORT)}</span>
            </div>
          </header>
          <main class="admin-content" id="admin-module-root"></main>
        </div>
      </div>
    `;

    root.querySelector('#adm-theme-btn')?.addEventListener('click', () => { toggleTheme(); paint(); });
    root.querySelector('#adm-menu-btn')?.addEventListener('click', () => { mobileOpen = true; paint(); });
    root.querySelectorAll('[data-close-drawer]').forEach((b) => b.addEventListener('click', () => { mobileOpen = false; paint(); }));
    root.querySelector('#adm-drawer-bg')?.addEventListener('click', (e) => {
      if (e.target.id === 'adm-drawer-bg') { mobileOpen = false; paint(); }
    });
    root.querySelectorAll('[data-nav-id]').forEach((b) => b.addEventListener('click', () => navigate(b.dataset.navId)));
    root.querySelectorAll('[data-logout]').forEach((b) => b.addEventListener('click', () => void ctx.logout()));

    mountModule(root.querySelector('#admin-module-root'));
  }

  paint();
  return () => {};
}
