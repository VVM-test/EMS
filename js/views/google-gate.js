/**
 * Step 2 of 2: Google Email Verification Gate (persisted in Firestore).
 * Uses an isolated verifier Auth instance so verifying a contact Gmail
 * preserves the user's primary Firebase Auth password session.
 */
import { getPortalSettings } from '../config.js';
import { linkEmailToStudent, savePasswordCookieForEmail } from '../email-links.js';
import { getTheme, saveUserContactEmail, toggleTheme } from '../extras.js';
import { auth } from '../firebase.js';
import {
  exchangeFirebaseTokenForGas,
  linkStudentEmail,
  recordAuthAudit,
  updateAdminAccount,
} from '../firebase-auth-db.js';
import { gasCall } from '../gas-client.js';
import { describeGoogleAuthError, signInWithGoogleEmail, signInWithGooglePrimary } from '../google-auth.js';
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
  const displayName = user.name || user.displayName || user.username || (isStudent ? user.rollNumber : 'User');
  const identifier = isStudent ? user.rollNumber : user.username || user.adminId || '';
  const linkedCount = Array.isArray(user.linkedEmails) ? user.linkedEmails.length : 0;

  const state = {
    busy: false,
    error: null,
  };

  function paint() {
    const ps = getPortalSettings();
    const dark = getTheme() === 'dark';
    const maxEmails = ps.maxLinkedEmails || 6;

    root.innerHTML = `
      <div class="portal-shell">
        <header class="topbar">
          <div class="topbar-inner">
            <span class="brand"><span class="brand-mark" aria-hidden="true">${ICONS.crest('icon-sm')}</span><span>${esc(ps.appName)}</span></span>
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
              <span class="brand-badge">Step 2 of 2 · Required Gmail Verification</span>
              <span class="text-xs text-muted mono tabular">${isStudent ? `${linkedCount}/${maxEmails} Gmails` : 'Admin Check'}</span>
            </div>

            <div>
              <h1 style="font-size:22px;line-height:1.25;">Link your Gmail ID to continue</h1>
              <p class="text-sm text-muted mt-2" style="line-height:1.55;">
                Password login succeeded. Verify a Google account once to link your Gmail ID${isStudent ? ` — from your next sign-in onward, you can use either your Roll Number or this linked Gmail ID (up to ${maxEmails} per student)` : ''}.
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
              Your verified Gmail address is linked to your account for future sign-ins with Google or your linked email.${isStudent && ps.allowCookieLogin ? ' If enabled, an encrypted credential helper is saved in a browser cookie for instant one-tap sign-in.' : ''}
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
        const hasPrimaryFb = Boolean(session.firebaseUid && auth.currentUser);
        const { email, displayName: gName, uid, idToken } = hasPrimaryFb
          ? await signInWithGoogleEmail()
          : await signInWithGooglePrimary();
        let nextUser = user;
        let gasUser = null;

        // Enforce global uniqueness & persistence on Apps Script exam engine first when token is present
        if (session.token) {
          const gasRes = await gasCall(
            'auth/google/verify',
            { email, displayName: gName || '', ...(idToken ? { idToken } : {}) },
            { token: session.token, skipAuthHandler: true },
          );
          gasUser = gasRes?.data?.user || null;
        }

        if (isStudent) {
          let fsLinked = false;
          try {
            const linkRes = await linkStudentEmail(
              {
                studentId: user.studentId,
                rollNumber: identifier,
                email,
                displayName: gName,
                addedBy: 'google_signin',
                verified: true,
                uid,
              },
              { type: 'student', id: user.studentId, uid: session.firebaseUid, email },
            );
            if (!linkRes.ok) {
              state.busy = false;
              state.error = linkRes.error;
              paint();
              return;
            }
            nextUser = linkRes.student || user;
            fsLinked = true;
          } catch (fsErr) {
            const fsMsg = String(fsErr?.message || '').toLowerCase();
            if (fsMsg.includes('already linked') || fsMsg.includes('maximum of')) {
              throw fsErr;
            }
            // If Firestore DB is not created yet, fall back cleanly to local + GAS verified persistence
            console.warn('Firestore link fallback used:', fsErr?.message || fsErr);
          }

          const localRes = linkEmailToStudent(identifier, email, {
            displayName: gName,
            addedBy: 'google_signin',
            verified: true,
          });
          if (!localRes.ok && !fsLinked) {
            state.busy = false;
            state.error = localRes.error;
            paint();
            return;
          }
          if (!fsLinked) {
            nextUser = {
              ...(gasUser || user),
              contactEmail: email,
              linkedEmails: localRes.emails || user.linkedEmails || [],
            };
          }

          const pending = ctx.getPendingAuth?.();
          if (pending?.password && pending?.rememberInCookie !== false && getPortalSettings().allowCookieLogin && uid) {
            await savePasswordCookieForEmail({
              email,
              uid,
              rollNumber: identifier,
              password: pending.password,
            });
          }
          ctx.clearPendingAuth?.();
        } else if (user.adminId) {
          try {
            nextUser = await updateAdminAccount(
              { adminId: user.adminId, displayName: user.displayName, contactEmail: email },
              { type: 'admin', id: user.adminId, uid: session.firebaseUid || uid, email },
            );
          } catch (fsErr) {
            if (!gasUser) throw fsErr;
            nextUser = { ...user, ...gasUser, contactEmail: email };
          }
        } else if (gasUser) {
          nextUser = { ...user, ...gasUser, contactEmail: email };
        }

        const verifiedAt = new Date().toISOString();
        saveUserContactEmail(session.role, identifier, email, gName);
        void recordAuthAudit(
          { type: session.type, id: user.studentId || user.adminId, uid: session.firebaseUid || uid, email },
          'auth.google.verify',
          identifier,
          'OK',
          email,
        );

        let nextToken = session.token || null;
        let nextExpiresAt = session.expiresAt || null;
        if (!nextToken && idToken) {
          const ex = await exchangeFirebaseTokenForGas(null, session.type, idToken);
          if (ex?.token) {
            nextToken = ex.token;
            nextExpiresAt = ex.expiresAt || nextExpiresAt;
          }
        }

        ctx.setSession({
          ...session,
          authProvider: hasPrimaryFb ? session.authProvider : 'firebase',
          firebaseUid: session.firebaseUid || uid || auth.currentUser?.uid || null,
          token: nextToken,
          expiresAt: nextExpiresAt,
          user: nextUser,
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
