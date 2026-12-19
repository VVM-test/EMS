import { CONFIG } from '../config.js';
import { getTheme, toggleTheme } from '../extras.js';
import { gasCall, GasApiError } from '../gas-client.js';
import { ICONS } from '../icons.js';
import { bannerHtml } from '../ui.js';
import { esc } from '../utils.js';

export function renderLoginView(root, ctx) {
  const state = {
    mode: 'student',
    identifier: '',
    password: '',
    showPassword: false,
    submitting: false,
    error: null,
    checking: false,
  };

  function statusBlock() {
    const b = ctx.getBackend();
    if (!b.checked) return '';
    if (b.reachable && b.configured === false) {
      return bannerHtml(
        'warning',
        `The Google Apps Script endpoint is live and responding (<span class="mono text-xs">${b.latencyMs} ms</span>), but <span class="mono text-xs">ROOT_FOLDER_ID</span> and <span class="mono text-xs">PEPPER</span> are not initialized yet. Run <span class="mono text-xs">setupInfrastructure()</span>, add <span class="mono text-xs">INIT_*</span> Script Properties and run <span class="mono text-xs">initializeSystem()</span>, then run <span class="mono text-xs">installTriggers()</span> in the Apps Script editor.`,
        { title: 'Backend initialization required' },
      );
    }
    if (!b.reachable) {
      return bannerHtml('error', esc(b.error || 'Unable to reach backend.'), {
        title: 'Backend service unreachable',
      });
    }
    return `<p class="flex items-center gap-2 text-xs text-muted tabular">${ICONS.shieldCheck('st-ok')} Connected to backend service · ${esc(b.timezone || CONFIG.TIMEZONE)} · ${b.latencyMs} ms</p>`;
  }

  function paint() {
    const notice = ctx.getAuthNotice();
    const isStu = state.mode === 'student';

    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand">${esc(CONFIG.APP_NAME)}</span>
            <nav class="topnav hide-mobile">
              <button type="button" class="topnav-link ${isStu ? 'active' : ''}" data-mode="student">Student Portal</button>
              <button type="button" class="topnav-link ${!isStu ? 'active' : ''}" data-mode="admin">Admin Console</button>
            </nav>
            <div class="flex items-center gap-2">
              <button type="button" class="icon-btn" id="login-theme" aria-label="Toggle color theme" title="${getTheme() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}">
                ${getTheme() === 'dark' ? ICONS.sun('icon-sm') : ICONS.moon('icon-sm')}
              </button>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-ping" ${state.checking ? 'disabled' : ''}>
                ${ICONS.refresh(state.checking ? 'icon-sm spin' : 'icon-sm')}
                Check Service
              </button>
            </div>
          </div>
        </header>

        <main class="portal-main flex items-center">
          <div class="login-grid w-full">
            <div class="flex flex-col justify-between">
              <div>
                <p class="text-sm fw-500 text-muted">${esc(CONFIG.INSTITUTION_NAME)} · ${esc(CONFIG.SUBTITLE)}</p>
                <h1 class="hero-headline">Server-verified English assessments in one unified portal.</h1>
                <p class="hero-lead">
                  Students sign in to take scheduled examinations with server-controlled timing and instant score receipts. Administrators author, validate, schedule, and publish paired question sets directly from one workspace.
                </p>

                <div class="feature-strip">
                  <div>
                    <p class="text-sm fw-600">Server-timed attempts</p>
                    <p class="text-sm text-muted mt-1">Eligibility, start windows, and deadlines are enforced strictly on the backend.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600">Hash-checked papers</p>
                    <p class="text-sm text-muted mt-1">Published question and answer files are checked against SHA-256 hashes before load.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600">Role-based control</p>
                    <p class="text-sm text-muted mt-1">Separate Student, Admin, and Super Admin permissions verified on every request.</p>
                  </div>
                </div>
              </div>

              <div class="mt-8 stack-sm" id="backend-status-box">${statusBlock()}</div>
            </div>

            <div class="flex flex-col justify-center">
              <div class="card card-pad">
                <div class="segmented full" role="tablist" aria-label="Portal type">
                  <button type="button" role="tab" aria-selected="${isStu}" class="seg-btn ${isStu ? 'active' : ''}" data-mode="student">Student Sign In</button>
                  <button type="button" role="tab" aria-selected="${!isStu}" class="seg-btn ${!isStu ? 'active' : ''}" data-mode="admin">Admin Sign In</button>
                </div>

                <div class="mt-6">
                  <h2 style="font-size:20px;font-weight:600;">${isStu ? 'Student login' : 'Administrator login'}</h2>
                  <p class="text-sm text-muted mt-1">${isStu ? 'Use your assigned roll number and password.' : 'Use your Admin or Super Admin credentials.'}</p>
                </div>

                <div class="mt-4 stack-xs">
                  ${notice ? bannerHtml('info', esc(notice), { dismissId: 'auth-notice' }) : ''}
                  ${state.error ? bannerHtml('error', esc(state.error)) : ''}
                </div>

                <form id="login-form" class="mt-5 stack-sm" novalidate>
                  <div>
                    <label class="field-label" for="login-id">${isStu ? 'Roll Number' : 'Username'}</label>
                    <input class="input" id="login-id" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(state.identifier)}" placeholder="${isStu ? 'e.g. 10B01' : 'e.g. superadmin'}" required />
                  </div>
                  <div>
                    <label class="field-label" for="login-pw">Password</label>
                    <div class="password-wrap">
                      <input class="input" id="login-pw" type="${state.showPassword ? 'text' : 'password'}" autocomplete="current-password" value="${esc(state.password)}" placeholder="Enter your password" required />
                      <button type="button" class="password-toggle" id="pw-toggle" aria-label="${state.showPassword ? 'Hide password' : 'Show password'}">
                        ${state.showPassword ? ICONS.eyeOff() : ICONS.eye()}
                      </button>
                    </div>
                  </div>
                  <button type="submit" class="btn btn-primary btn-lg w-full mt-2" ${state.submitting ? 'disabled' : ''}>
                    ${state.submitting ? 'Signing in…' : isStu ? 'Continue to Examinations' : 'Open Admin Console'}
                    ${state.submitting ? '' : ICONS.arrowRight()}
                  </button>
                </form>

                <p class="text-xs text-muted mt-5" style="line-height:1.55;">
                  Step 1 verifies your password server-side. Step 2 requires signing in with Google to confirm your contact email ID before entering the portal.
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer class="site-footer">
          <div class="site-footer-inner">
            <span>${esc(CONFIG.INSTITUTION_NAME)} (${esc(CONFIG.INSTITUTION_SHORT)}) · ${esc(CONFIG.DEVELOPED_BY)}</span>
            <span>Compatible with desktop, tablet, and mobile browsers</span>
          </div>
        </footer>
      </div>
    `;

    root.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        state.identifier = '';
        state.password = '';
        state.error = null;
        paint();
      });
    });

    root.querySelector('[data-dismiss="auth-notice"]')?.addEventListener('click', () => {
      ctx.clearAuthNotice();
      paint();
    });

    root.querySelector('#login-theme')?.addEventListener('click', () => {
      toggleTheme();
      paint();
    });

    root.querySelector('#btn-ping')?.addEventListener('click', async () => {
      state.checking = true;
      paint();
      await ctx.refreshBackend();
      state.checking = false;
      paint();
    });

    root.querySelector('#pw-toggle')?.addEventListener('click', () => {
      state.showPassword = !state.showPassword;
      paint();
    });

    root.querySelector('#login-id')?.addEventListener('input', (e) => {
      state.identifier = e.target.value;
    });
    root.querySelector('#login-pw')?.addEventListener('input', (e) => {
      state.password = e.target.value;
    });

    root.querySelector('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.error = null;
      if (!state.identifier.trim() || !state.password) {
        state.error =
          state.mode === 'student'
            ? 'Enter both your roll number and password.'
            : 'Enter both your administrator username and password.';
        paint();
        return;
      }

      state.submitting = true;
      paint();
      try {
        if (state.mode === 'student') {
          const res = await gasCall(
            'auth/student/login',
            { rollNumber: state.identifier.trim(), password: state.password },
            { skipAuthHandler: true },
          );
          ctx.setSession({
            token: res.data.token,
            expiresAt: res.data.expiresAt,
            type: 'student',
            role: 'STUDENT',
            user: res.data.user,
          });
        } else {
          const res = await gasCall(
            'auth/admin/login',
            { username: state.identifier.trim().toLowerCase(), password: state.password },
            { skipAuthHandler: true },
          );
          ctx.setSession({
            token: res.data.token,
            expiresAt: res.data.expiresAt,
            type: 'admin',
            role: res.data.user.role,
            user: res.data.user,
          });
        }
      } catch (err) {
        state.submitting = false;
        if (err instanceof GasApiError && err.code === 'NOT_CONFIGURED') {
          state.error = `${err.message} Run setupInfrastructure(), initializeSystem(), and installTriggers() in the Google Apps Script editor before signing in.`;
        } else {
          state.error = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
        }
        paint();
      }
    });
  }

  paint();

  // Refresh status box when initial boot ping finishes
  return {
    updateStatus() {
      const box = root.querySelector('#backend-status-box');
      if (box) box.innerHTML = statusBlock();
    },
  };
}
