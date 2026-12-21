import { getPortalSettings } from '../config.js';
import {
  loadPasswordCookieForEmail,
  removePasswordCookieForEmail,
  savePasswordCookieForEmail,
} from '../email-links.js';
import { getTheme, saveUserContactEmail, toggleTheme } from '../extras.js';
import {
  linkGoogleUserToStudent,
  sendFirebasePasswordReset,
  signInAdminWithPasswordFirebase,
  signInStudentWithPasswordFirebase,
  signInWithGoogleFirebase,
} from '../firebase-auth-db.js';
import { gasCall } from '../gas-client.js';
import { describeGoogleAuthError } from '../google-auth.js';
import { ICONS } from '../icons.js';
import { bannerHtml, openModal } from '../ui.js';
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
    pendingGoogle: null, // { email, displayName, uid, photoURL }
    checking: false,
  };

  function statusBlock() {
    const b = ctx.getBackend();
    if (!b.checked) return '';
    const fbOk = b.firebase?.ok;
    const fbLine = fbOk
      ? `<span class="inline-flex items-center gap-1">${ICONS.shieldCheck('st-ok')} Firebase Auth &amp; Accounts online</span>`
      : `<span class="inline-flex items-center gap-1 st-warn">${ICONS.alertTriangle('icon-sm')} Firebase offline</span>`;
    const gasLine = b.reachable
      ? `<span class="inline-flex items-center gap-1">${ICONS.checkCircle('st-ok')} Exam Engine online</span>`
      : `<span class="inline-flex items-center gap-1 text-muted">Exam Engine unavailable</span>`;

    return `<p class="flex flex-wrap items-center gap-3 text-xs text-muted">${fbLine}<span>·</span>${gasLine}</p>`;
  }

  function openResetPasswordModal() {
    openModal({
      title: 'Reset Account Password',
      description: 'Send a Firebase password reset email to an account registered with an email address.',
      bodyHtml: `
        <form id="fp-reset-form" class="stack-sm">
          <div>
            <label class="field-label" for="fp-email">Email Address</label>
            <input class="input" id="fp-email" type="email" name="email" placeholder="user@gmail.com" required />
          </div>
          <div id="fp-msg"></div>
          <div class="modal-foot">
            <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
            <button type="submit" class="btn btn-primary">Send Reset Email</button>
          </div>
        </form>
      `,
      onMount(mRoot, close) {
        mRoot.querySelector('[data-cancel]')?.addEventListener('click', close);
        mRoot.querySelector('#fp-reset-form')?.addEventListener('submit', async (e) => {
          e.preventDefault();
          const email = String(new FormData(e.target).get('email') || '').trim();
          const msgEl = mRoot.querySelector('#fp-msg');
          try {
            await sendFirebasePasswordReset(email);
            msgEl.innerHTML = bannerHtml('success', `Password reset link sent to <strong>${esc(email)}</strong>.`);
          } catch (err) {
            msgEl.innerHTML = bannerHtml('error', esc(describeGoogleAuthError(err)));
          }
        });
      },
    });
  }

  function paint() {
    const ps = getPortalSettings();
    const notice = ctx.getAuthNotice();
    const isStu = state.mode === 'student';

    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand"><span class="brand-mark" aria-hidden="true">${ICONS.crest('icon-sm')}</span><span>${esc(ps.appName)}</span></span>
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
                <p class="hero-kicker">${esc(ps.institutionName)} · ${esc(ps.subtitle)}</p>
                <h1 class="hero-headline">${esc(ps.heroTitle)}</h1>
                <p class="hero-lead">${esc(ps.heroLead)}</p>

                <div class="feature-strip">
                  <div>
                    <p class="text-sm fw-600"><span class="mono text-muted">01.</span> Timed Assessments</p>
                    <p class="text-sm text-muted mt-1">Take scheduled exams smoothly with automatic progress saving and instant score receipts.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600"><span class="mono text-muted">02.</span> Firebase Sign-In</p>
                    <p class="text-sm text-muted mt-1">Access your account with Google Sign-In or your roll number across any supported device.</p>
                  </div>
                  <div>
                    <p class="text-sm fw-600"><span class="mono text-muted">03.</span> Guided Administration</p>
                    <p class="text-sm text-muted mt-1">Dedicated workspace for teachers and school leaders to manage accounts, tests, and results.</p>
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
                  <p class="text-sm text-muted mt-1">${isStu ? 'Sign in with Google or enter your roll number and password.' : 'Sign in with your linked Google account or administrator credentials.'}</p>
                </div>

                <div class="mt-4 stack-xs">
                  ${notice ? bannerHtml('info', esc(notice), { dismissId: 'auth-notice' }) : ''}
                  ${state.info ? bannerHtml('info', esc(state.info)) : ''}
                  ${state.error ? bannerHtml('error', esc(state.error)) : ''}
                </div>

                <div class="mt-5">
                  <button type="button" class="btn btn-google btn-lg w-full" id="btn-login-google" ${state.submitting || state.googleBusy ? 'disabled' : ''}>
                    ${state.googleBusy ? `${ICONS.refresh('icon-sm spin')} Signing in with Google…` : `${GOOGLE_G_SVG} Continue with Google`}
                  </button>
                </div>

                <div class="divider-or"><span>or sign in with password</span></div>

                <form id="login-form" class="stack-sm" novalidate>
                  <div>
                    <label class="field-label" for="login-id">${isStu ? 'Roll Number or Linked Gmail' : 'Username or Email'}</label>
                    <input class="input" id="login-id" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(state.identifier)}" placeholder="${isStu ? 'e.g. 10B01 or student@gmail.com' : 'Enter your username'}" required />
                  </div>
                  <div>
                    <div class="flex items-center justify-between">
                      <label class="field-label" for="login-pw">Password</label>
                      <button type="button" class="btn-link muted text-xs" id="btn-forgot-pw">Forgot password?</button>
                    </div>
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
                          <span>Remember encrypted exam-engine token helper on this device</span>
                        </label>`
                      : ''
                  }
                  <button type="submit" class="btn btn-primary btn-lg w-full mt-2" ${state.submitting || state.googleBusy ? 'disabled' : ''}>
                    ${state.submitting ? 'Signing in…' : isStu ? 'Continue to Examinations' : 'Open Admin Console'}
                    ${state.submitting ? '' : ICONS.arrowRight()}
                  </button>
                </form>

                <p class="text-xs text-muted mt-4" style="line-height:1.5;">
                  ${
                    isStu
                      ? `Students can link up to ${ps.maxLinkedEmails} Gmail accounts to their roll number in Firestore for instant Google Sign-In.`
                      : 'Administrators and Super Admins can sign in directly with their linked Google email or username.'
                  }
                </p>
              </div>
            </div>
          </div>
        </main>

        <footer class="site-footer">
          <div class="site-footer-inner">
            <span>${esc(ps.institutionName)} (${esc(ps.institutionShort)}) · ${esc(ps.developedBy)}</span>
            <span>Powered by Firebase Auth &amp; Firestore</span>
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

    root.querySelector('#btn-forgot-pw')?.addEventListener('click', openResetPasswordModal);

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

    // Firebase Google Sign-In (Student & Admin)
    root.querySelector('#btn-login-google')?.addEventListener('click', async () => {
      state.error = null;
      state.info = null;
      state.googleBusy = true;
      paint();
      try {
        const res = await signInWithGoogleFirebase();
        if (res.status === 'authenticated' && res.session) {
          const sess = res.session;
          // If student has a saved encrypted credential cookie for this Gmail, silently acquire GAS exam token
          if (sess.role === 'STUDENT' && sess.googleEmail) {
            saveUserContactEmail('STUDENT', sess.user.rollNumber, sess.googleEmail, sess.googleDisplayName);
            const savedCred = await loadPasswordCookieForEmail({
              email: sess.googleEmail,
              uid: res.googleUser.uid,
            });
            if (savedCred && savedCred.rollNumber === sess.user.rollNumber) {
              try {
                const gasRes = await gasCall(
                  'auth/student/login',
                  { rollNumber: savedCred.rollNumber, password: savedCred.password },
                  { skipAuthHandler: true },
                );
                sess.token = gasRes.data.token;
                sess.expiresAt = gasRes.data.expiresAt;
              } catch {
                await removePasswordCookieForEmail(sess.googleEmail);
              }
            }
          }
          ctx.clearPendingAuth();
          ctx.setSession(sess);
          return;
        }

        // Google account signed into Firebase, but needs Roll confirmation to finish linking
        const gUser = res.googleUser;
        state.pendingGoogle = gUser;
        state.googleBusy = false;
        if (state.mode === 'admin') {
          state.info = `Signed in as ${gUser.email}, which is not yet assigned to an Administrator account. Sign in with your Admin username & password below, or ask a Super Admin to add ${gUser.email} to your Admin profile.`;
          paint();
          root.querySelector('#login-id')?.focus();
        } else if (res.suggestedRollNumber) {
          state.identifier = res.suggestedRollNumber;
          state.info = `Signed in as ${gUser.email} (Roll ${res.suggestedRollNumber}). Enter your password once on this device to sign in and enable one-tap Google access.`;
          paint();
          root.querySelector('#login-pw')?.focus();
        } else {
          state.info = `Signed in as ${gUser.email}, which is not linked to a student Roll Number yet. Enter your Roll Number and Password below to link this Gmail ID.`;
          paint();
          root.querySelector('#login-id')?.focus();
        }
      } catch (err) {
        state.googleBusy = false;
        state.error = describeGoogleAuthError(err);
        paint();
      }
    });

    // Firebase Auth Password Sign-In (with automatic GAS migration if needed)
    root.querySelector('#login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.error = null;
      state.info = null;
      if (!state.identifier.trim() || !state.password) {
        state.error =
          state.mode === 'student'
            ? 'Enter both your roll number (or email) and password.'
            : 'Enter both your administrator username (or email) and password.';
        paint();
        return;
      }

      state.submitting = true;
      paint();
      try {
        if (state.mode === 'student') {
          // If the user already signed in with Google on this screen and is now linking their Roll Number
          if (state.pendingGoogle?.email && state.pendingGoogle?.uid && !state.identifier.includes('@')) {
            const session = await linkGoogleUserToStudent({
              rollNumber: state.identifier.trim(),
              password: state.password,
              googleUser: state.pendingGoogle,
            });
            if (ps.allowCookieLogin && state.rememberCookie) {
              await savePasswordCookieForEmail({
                email: state.pendingGoogle.email,
                uid: state.pendingGoogle.uid,
                rollNumber: session.user.rollNumber,
                password: state.password,
              });
            }
            saveUserContactEmail('STUDENT', session.user.rollNumber, state.pendingGoogle.email, state.pendingGoogle.displayName);
            ctx.clearPendingAuth();
            ctx.setSession(session);
            return;
          }

          const session = await signInStudentWithPasswordFirebase(state.identifier.trim(), state.password);
          ctx.setPendingAuth({
            password: state.password,
            rememberInCookie: ps.allowCookieLogin && state.rememberCookie,
          });
          ctx.setSession(session);
        } else {
          ctx.clearPendingAuth();
          const session = await signInAdminWithPasswordFirebase(state.identifier.trim(), state.password, {
            pendingGoogle: state.pendingGoogle,
          });
          ctx.setSession(session);
        }
      } catch (err) {
        state.submitting = false;
        state.error = err instanceof Error ? err.message : 'Sign-in failed. Please try again.';
        paint();
      }
    });
  }

  paint();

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
