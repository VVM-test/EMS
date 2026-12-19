/**
 * Optional "Sign in with Google" so a student can share their email with the teacher.
 * The Firebase SDK is loaded only when the student taps the button, so the exam
 * works normally if it is blocked or offline. We read the email once and sign out
 * immediately; nothing else from the Google account is kept.
 */

import { FIREBASE_CONFIG, FIREBASE_SDK_VERSION } from './firebase-config.js';

const BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

export async function signInWithGoogleEmail() {
  const [{ initializeApp, getApps, getApp }, authMod] = await Promise.all([
    import(`${BASE}/firebase-app.js`),
    import(`${BASE}/firebase-auth.js`)
  ]);
  const { getAuth, GoogleAuthProvider, signInWithPopup, signOut } = authMod;

  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    const email = String(result.user?.email || '').trim();
    if (!email) throw new Error('Google did not return an email address.');
    return email;
  } finally {
    try { await signOut(auth); } catch { /* ignore */ }
  }
}

export function describeGoogleAuthError(err) {
  const code = String(err?.code || '');
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'Sign-in cancelled.';
  if (code === 'auth/popup-blocked') return 'Your browser blocked the sign-in popup. Allow popups and try again.';
  if (code === 'auth/unauthorized-domain') return 'This website is not yet allowed for Google sign-in. Ask your teacher.';
  if (code === 'auth/network-request-failed') return 'No internet connection. You can skip this and continue.';
  return 'Google sign-in is not available right now. You can skip this and continue.';
}
