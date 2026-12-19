/**
 * Mandatory Step 2 of 2: Google Sign-In verification gate shown immediately after
 * password login for both Students and Administrators before entering the portal.
 *
 * For Students: also links the verified Gmail address to the student's roll number
 * (up to CONFIG.MAX_LINKED_EMAILS = 6 Gmail accounts max) and saves an AES-256-GCM
 * encrypted password cookie bound to that verified Google UID so next time they can
 * sign in directly with Google.
 */
import { getPortalSettings } from '../config.js';
import {
  getEmailLimitStatus,
  linkEmailToStudent,
  savePasswordCookieForEmail,
} from '../email-links.js';
import { getTheme, saveUserContactEmail, toggleTheme } from '../extras.js';
import { gasCall } from '../gas-client.js';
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

export function renderGoogleGateView(root, ctx) {
  const session = ctx.session;
  const user = session.user || {};
  const isStudent = session.role === 'STUDENT';
  const displayName = user.name || user.username || (isStudent ? user.rollNumber : 'User');
  const identifier = isStudent ? user.rollNumber : user.username || user.adminId || '';

  const state = {
    busy: false,
    error: null,
  };

  function paint() {
    const ps = getPortalSettings();
    const dark = getTheme() === 'dark';
    const limit = isStudent ? getEmailLimitStatus(identifier) : null;
    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand">${esc(ps.appName)}</span>
            <div class="flex items-center gap-2">
              <button type="button" class="icon-btn" id="gate-theme" aria-label="Toggle color theme" title="${dark ? 'Switch to light mode' : 'Switch to dark mode'}">
                ${dark ? ICONS.sun('icon-sm') : ICONS.moon('icon-sm')}
              </button>
              <button type="button" class="btn btn-ghost btn-xs" id="gate-logout" ${state.busy ? 'disabled' : ''}>
                ${ICONS.logout('icon-sm')} Sign Out
              </button>
            </div>
          </div>
        </header>

        <main class="google-gate-main">
          <section class="card card-pad google-gate-card stack">
            <div class="google-gate-step">
              <span class="brand-badge">Step 2 of 2 · Required</span>
              <span class="text-xs text-muted">${isStudent ? `Linked: ${limit.count}/${limit.max} Gmails` : 'Admin Verification'}</span>
            </div>

            <div>
              <h1 style="font-size:22px;line-height:1.25;">Verify your Google contact email</h1>
              <p class="text-sm text-muted mt-2" style="line-height:1.55;">
                Password login succeeded. To continue to the ${isStudent ? 'Examinations portal' : 'Admin Console'}, you must sign in with a Google account to share your verified contact email ID${isStudent ? ` and link it for future Google Sign-In (up to ${limit.max} Gmail accounts per student)` : ''}.
              </p>
            </div>

            <div class="google-gate-identity">
              <div class="google-gate-avatar" aria-hidden="true">${esc(String(displayName || '?').trim().charAt(0).toUpperCase())}</div>
              <div class="flex-1 min-w-0">
                <div class="fw-600 truncate">${esc(displayName)}</div>
                <div class="text-xs text-muted mono mt-1">
                  ${isStudent ? `Roll ${esc(identifier)}` : `${esc(identifier)} · ${esc(session.role)}`}
                </div>
              </div>
              <span class="st-ok text-xs fw-600 inline-flex items-center gap-1">${ICONS.checkCircle('icon-sm')} Step 1 OK</span>
            </div>

            ${state.error ? bannerHtml('error', esc(state.error), { title: 'Google verification required' }) : ''}

            <button type="button" class="btn btn-google btn-lg w-full" id="btn-google-signin" ${state.busy ? 'disabled' : ''}>
              ${state.busy ? `${ICONS.refresh('icon-sm spin')} Waiting for Google…` : `${GOOGLE_G_SVG} Continue with Google`}
            </button>

            <p class="text-xs text-muted" style="line-height:1.5;">
              We only read your verified Google email address and display name for official contact and exam records, then sign out of Google immediately.${isStudent && ps.allowCookieLogin ? ' If remember-in-cookie was enabled on login, an encrypted credential copy is saved in a browser cookie for this Gmail.' : ''}
            </p>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-2" style="border-top:1px solid var(--border);">
              <span class="text-xs text-muted">Wrong account?</span>
              <button type="button" class="btn-link muted text-xs" id="gate-switch" ${state.busy ? 'disabled' : ''}>
                Sign out and switch account
              </button>
            </div>
          </section>
        </main>

        <footer class="site-footer">
          <div class="site-footer-inner">
            <span>${esc(ps.institutionName)} (${esc(ps.institutionShort)})</span>
            <span>${esc(ps.developedBy)}</span>
          </div>
        </footer>
      </div>
    `;

    root.querySelector('#gate-theme')?.addEventListener('click', () => {
      toggleTheme();
      paint();
    });
    root.querySelector('#gate-logout')?.addEventListener('click', () => void ctx.logout());
    root.querySelector('#gate-switch')?.addEventListener('click', () => void ctx.logout());
    root.querySelector('#btn-google-signin')?.addEventListener('click', async () => {
      state.busy = true;
      state.error = null;
      paint();
      try {
        const { email, displayName: gName, uid } = await signInWithGoogleEmail();

        if (isStudent) {
          const linkRes = linkEmailToStudent(identifier, email, {
            displayName: gName,
            addedBy: 'google_signin',
            verified: true,
          });
          if (!linkRes.ok) {
            state.busy = false;
            state.error = linkRes.error;
            paint();
            return;
          }
          const pending = ctx.getPendingAuth?.();
          if (pending?.password && pending?.rememberInCookie && getPortalSettings().allowCookieLogin && uid) {
            await savePasswordCookieForEmail({
              email,
              uid,
              rollNumber: identifier,
              password: pending.password,
            });
          }
          ctx.clearPendingAuth?.();
        }

        const verifiedAt = new Date().toISOString();
        saveUserContactEmail(session.role, identifier, email, gName);
        try {
          await gasCall(
            'auth/google/verify',
            { email, displayName: gName || '' },
            { token: session.token, skipAuthHandler: true },
          );
        } catch (syncErr) {
          // If Code.gs v1.3.0 rejects a Gmail already linked to another student, surface it clearly.
          if (syncErr?.code === 'EMAIL_IN_USE' || syncErr?.code === 'EMAIL_LIMIT_REACHED') {
            state.busy = false;
            state.error = syncErr.message;
            paint();
            return;
          }
          // Otherwise ignore UNKNOWN_ACTION on older v1.2.0 backends or transient sync hiccups.
        }
        ctx.setSession({
          ...session,
          googleEmail: email,
          googleDisplayName: gName,
          googleVerifiedAt: verifiedAt,
        });
      } catch (err) {
        state.busy = false;
        state.error = describeGoogleAuthError(err);
        paint();
      }
    });
  }

  paint();
}
