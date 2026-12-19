import { CONFIG, getPortalSettings } from '../config.js';
import {
  findRollByLinkedEmail,
  linkEmailToStudent,
  loadPasswordCookieForEmail,
  removePasswordCookieForEmail,
  savePasswordCookieForEmail,
} from '../email-links.js';
import { getTheme, saveUserContactEmail, toggleTheme } from '../extras.js';
import { gasCall, GasApiError } from '../gas-client.js';
import { describeGoogleAuthError, signInWithGoogleEmail } from '../google-auth.js';
import { ICONS } from '../icons.js';
import { bannerHtml } from '../ui.js';
import { esc } from '../utils.js';

const GOOGLE_G_SVG = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>
  <path fill="#FF3D00" d="m6.306 14.691 6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>
  <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>
  <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>
</svg>`;

export function renderLoginView(root, ctx) {
  const state = {
    mode: 'student',
    identifier: '',
    password: '',
    showPassword: false,
    rememberCookie: true,
    submitting: false,
    googleBusy: false,
    error: null,
    info: null,
    pendingGoogle: null, // { email, displayName, uid, rollNumber }
    checking: false,
  };

  function statusBlock() {
    const b = ctx.getBackend();
    if (!b.checked) return '';
    if (b.reachable && b.configured === false) {
      return bannerHtml(
        'warning',
        `Portal setup is incomplete. An administrator needs to run <span class="mono text-xs">setupEverything()</span> in Google Apps Script.`,
        { title: 'Initial setup needed' },
      );
    }
    if (!b.reachable) {
      return bannerHtml('error', 'The examination service is temporarily unavailable. Please try again shortly.', {
        title: 'Service unavailable',
      });
    }
    return `<p class="flex items-center gap-2 text-xs text-muted">${ICONS.shieldCheck('st-ok')} Service online</p>`;
  }

  function paint() {
    const ps = getPortalSettings();
    const notice = ctx.getAuthNotice();
    const isStu = state.mode === 'student';

    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand">${esc(ps.appName)}</span>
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
                Refresh Status
              </button>
            </div>
          </div>
        </header>

        <main class="portal-main flex items-center">
          <div class="login-grid w-full">
            <div class="flex flex-col justify-between">
              <div>
                <p class="text-sm fw-500 text-muted">${esc(ps.institutionName)} · ${esc(ps.subtitle)}</p>
                <h1 class="hero-headline">${esc(ps.heroTitle)}</h1>
                <p class="hero-lead">${esc(ps.heroLead)}</p>

                <div class="feature-strip">
                  <div>
                    <p class="text-sm fw-600">Timed Assessments</p>
                    <p class="text-sm text-muted mt-1">Take scheduled exams smoothly with automatic progress saving and instant score receipts.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600">Easy Sign-In</p>
                    <p class="text-sm text-muted mt-1">Access your account with your roll number or linked Google email on any supported device.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600">Guided Administration</p>
                    <p class="text-sm text-muted mt-1">Dedicated workspace for teachers and school leaders to publish tests and review results.</p>
                  </div>
                </div>
              </div>

              <div class="mt-8 stack-sm" id="backend-status-box">${statusBlock()}</div>
            </div>

            <div class="flex flex-col justify-center">
              <div class="card card-pad">
                <div class="segmented full" role="tablist" aria-label="Portal type">
                  <button type="button" role="tab" aria-selected="${isStu}" class="seg-btn ${isStu ? 'active' : ''}" data-mode="student">Student Sign In</button>
                  <button type="button" role="tab" aria-selected="${!isStu}" class="seg-btn ${!isStu ? 'active' : ''}" data-mode="admin">Staff &amp; Admin</button>
                </div>

                <div class="mt-6">
                  <h2 style="font-size:20px;font-weight:600;">${isStu ? 'Welcome back' : 'Administrator sign in'}</h2>
                  <p class="text-sm text-muted mt-1">${isStu ? 'Enter your roll number and password, or continue with Google.' : 'Sign in with your school administrator account.'}</p>
                </div>

                <div class="mt-4 stack-xs">
                  ${notice ? bannerHtml('info', esc(notice), { dismissId: 'auth-notice' }) : ''}
                  ${state.info ? bannerHtml('info', esc(state.info)) : ''}
                  ${state.error ? bannerHtml('error', esc(state.error)) : ''}
                </div>

                <form id="login-form" class="mt-5 stack-sm" novalidate>
                  <div>
                    <label class="field-label" for="login-id">${isStu ? 'Roll Number' : 'Username'}</label>
                    <input class="input" id="login-id" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(state.identifier)}" placeholder="${isStu ? 'e.g. 10B01' : 'Enter your username'}" required />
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
                  ${
                    isStu && ps.allowCookieLogin
                      ? `<label class="remember-cookie-row">
                          <input type="checkbox" id="chk-remember-cookie" ${state.rememberCookie ? 'checked' : ''} />
                          <span>Remember me for Google Sign-In on this device</span>
                        </label>`
                      : ''
                  }
                  <button type="submit" class="btn btn-primary btn-lg w-full mt-2" ${state.submitting || state.googleBusy ? 'disabled' : ''}>
                    ${state.submitting ? 'Signing in…' : isStu ? 'Continue to Examinations' : 'Open Admin Console'}
                    ${state.submitting ? '' : ICONS.arrowRight()}
                  </button>
                </form>

                ${
                  isStu && ps.allowCookieLogin
                    ? `<div class="divider-or"><span>or</span></div>
                       <button type="button" class="btn btn-google btn-lg w-full" id="btn-login-google" ${state.submitting || state.googleBusy ? 'disabled' : ''}>
                         ${state.googleBusy ? `${ICONS.refresh('icon-sm spin')} Signing in with Google…` : `${GOOGLE_G_SVG} Sign in with Google`}
                       </button>
                       <p class="text-xs text-muted mt-3" style="line-height:1.5;">
                         New here? Sign in with your roll number and password first, then link your Google account (up to ${ps.maxLinkedEmails} per student) for quicker access next time.
                       </p>`
                    : isStu
                      ? `<p class="text-xs text-muted mt-5" style="line-height:1.55;">
                           ${ps.requireGoogleGate ? 'After entering your password, you will confirm your Google email address before starting your exam.' : 'Sign in with your assigned roll number and password to view your assessments.'}
                         </p>`
                      : `<p class="text-xs text-muted mt-5" style="line-height:1.55;">
                           ${ps.requireGoogleGate ? 'After password sign-in, confirm your Google email address to open the Admin Console.' : 'Authorized teachers and administrators can manage tests, schedules, and student records.'}
                         </p>`
                }
              </div>
            </div>
          </div>
        </main>

        <footer class="site-footer">
          <div class="site-footer-inner">
            <span>${esc(ps.institutionName)} (${esc(ps.institutionShort)}) · ${esc(ps.developedBy)}</span>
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
        state.info = null;
        state.pendingGoogle = null;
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
    root.querySelector('#chk-remember-cookie')?.addEventListener('change', (e) => {
      state.rememberCookie = Boolean(e.target.checked);
    });

    // Direct Student Sign in with Google (Linked Gmail + Encrypted Cookie Recall)
    root.querySelector('#btn-login-google')?.addEventListener('click', async () => {
      state.error = null;
      state.info = null;
      state.googleBusy = true;
      paint();
      try {
        const gUser = await signInWithGoogleEmail();
        const linkedRoll = findRollByLinkedEmail(gUser.email);
        const savedCred = await loadPasswordCookieForEmail({ email: gUser.email, uid: gUser.uid });

        // Guard: if cookie belongs to a roll number that was reassigned/unlinked to a different student, ignore stale cookie
        if (savedCred && (!linkedRoll || linkedRoll === savedCred.rollNumber)) {
          try {
            const res = await gasCall(
              'auth/student/login',
              { rollNumber: savedCred.rollNumber, password: savedCred.password },
              { skipAuthHandler: true },
            );
            const verifiedRoll = res.data.user?.rollNumber || savedCred.rollNumber;
            const linkRes = linkEmailToStudent(verifiedRoll, gUser.email, {
              displayName: gUser.displayName,
              addedBy: 'google_signin',
              verified: true,
            });
            if (!linkRes.ok) {
              state.googleBusy = false;
              state.error = linkRes.error;
              paint();
              return;
            }
            saveUserContactEmail('STUDENT', verifiedRoll, gUser.email, gUser.displayName);
            gasCall(
              'auth/google/verify',
              { email: gUser.email, displayName: gUser.displayName || '' },
              { token: res.data.token, skipAuthHandler: true },
            ).catch(() => {});
            ctx.clearPendingAuth();
            ctx.setSession({
              token: res.data.token,
              expiresAt: res.data.expiresAt,
              type: 'student',
              role: 'STUDENT',
              user: res.data.user,
              googleEmail: gUser.email,
              googleDisplayName: gUser.displayName,
              googleVerifiedAt: new Date().toISOString(),
            });
            return;
          } catch (loginErr) {
            if (loginErr instanceof GasApiError && (loginErr.isAuthError || loginErr.code === 'INVALID_CREDENTIALS')) {
              await removePasswordCookieForEmail(gUser.email);
              state.identifier = savedCred.rollNumber;
              state.pendingGoogle = { ...gUser, rollNumber: savedCred.rollNumber };
              state.googleBusy = false;
              state.info = `Verified ${gUser.email}, but the saved password for Roll ${savedCred.rollNumber} is no longer valid (it may have been reset). Enter your current password once to sign in and update it.`;
              paint();
              return;
            }
            throw loginErr;
          }
        }

        let resolvedRoll = linkedRoll;
        if (!resolvedRoll) {
          try {
            const lookup = await gasCall(
              'auth/student/emailLookup',
              { email: gUser.email },
              { skipAuthHandler: true },
            );
            if (lookup.data?.found && lookup.data?.rollNumber) {
              resolvedRoll = String(lookup.data.rollNumber).trim().toUpperCase();
              linkEmailToStudent(resolvedRoll, gUser.email, {
                displayName: gUser.displayName,
                addedBy: 'server_lookup',
                verified: true,
              });
            }
          } catch {
            // Older Code.gs v1.2.0 or offline lookup — fall through cleanly.
          }
        }

        if (resolvedRoll) {
          state.identifier = resolvedRoll;
          state.pendingGoogle = { ...gUser, rollNumber: resolvedRoll };
          state.googleBusy = false;
          state.info = `Google account ${gUser.email} is linked to Roll ${resolvedRoll}. Enter your password once on this device to finish signing in and save it for one-tap Google Sign-In.`;
          paint();
          root.querySelector('#login-pw')?.focus();
          return;
        }

        state.pendingGoogle = { ...gUser, rollNumber: null };
        state.googleBusy = false;
        state.info = `${gUser.email} is not linked to any student Roll Number yet. Sign in with your Roll Number and Password above to link this Gmail (max ${ps.maxLinkedEmails} Gmail accounts per student).`;
        paint();
        root.querySelector('#login-id')?.focus();
      } catch (err) {
        state.googleBusy = false;
        state.error = describeGoogleAuthError(err);
        paint();
      }
    });

    root.querySelector('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.error = null;
      state.info = null;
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
          const rollInput = state.identifier.trim();
          const res = await gasCall(
            'auth/student/login',
            { rollNumber: rollInput, password: state.password },
            { skipAuthHandler: true },
          );
          const verifiedRoll = res.data.user?.rollNumber || rollInput.toUpperCase();

          // If the user already verified Google on this login screen, complete linking & cookie save immediately
          if (state.pendingGoogle?.email && state.pendingGoogle?.uid) {
            const linkRes = linkEmailToStudent(verifiedRoll, state.pendingGoogle.email, {
              displayName: state.pendingGoogle.displayName,
              addedBy: 'google_signin',
              verified: true,
            });
            if (linkRes.ok) {
              if (ps.allowCookieLogin && state.rememberCookie) {
                await savePasswordCookieForEmail({
                  email: state.pendingGoogle.email,
                  uid: state.pendingGoogle.uid,
                  rollNumber: verifiedRoll,
                  password: state.password,
                });
              }
              saveUserContactEmail('STUDENT', verifiedRoll, state.pendingGoogle.email, state.pendingGoogle.displayName);
              gasCall(
                'auth/google/verify',
                { email: state.pendingGoogle.email, displayName: state.pendingGoogle.displayName || '' },
                { token: res.data.token, skipAuthHandler: true },
              ).catch(() => {});
              ctx.clearPendingAuth();
              ctx.setSession({
                token: res.data.token,
                expiresAt: res.data.expiresAt,
                type: 'student',
                role: 'STUDENT',
                user: res.data.user,
                googleEmail: state.pendingGoogle.email,
                googleDisplayName: state.pendingGoogle.displayName,
                googleVerifiedAt: new Date().toISOString(),
              });
              return;
            }
            // If linking failed (e.g. Gmail cap reached), still enter Step 2 gate with a clear message
            state.info = linkRes.error;
          }

          ctx.setPendingAuth({
            password: state.password,
            rememberInCookie: ps.allowCookieLogin && state.rememberCookie,
          });
          ctx.setSession({
            token: res.data.token,
            expiresAt: res.data.expiresAt,
            type: 'student',
            role: 'STUDENT',
            user: res.data.user,
          });
        } else {
          ctx.clearPendingAuth();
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
          state.error = `${err.message} Run setupEverything() in the Google Apps Script editor before signing in.`;
        } else {
          state.error = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
        }
        paint();
      }
    });
  }

  paint();

  // Refresh status box (or full view if server branding changed) when initial boot ping finishes
  return {
    updateStatus() {
      const box = root.querySelector('#backend-status-box');
      if (box) box.innerHTML = statusBlock();
    },
    repaint() {
      paint();
    },
  };
}
