/**
 * Mandatory Google Sign-In verification step after password login.
 * Loads Firebase Auth ESM from Google's CDN on demand, captures the verified
 * Google contact email + display name, and immediately signs out of Firebase.
 */
import { FIREBASE_CONFIG, FIREBASE_SDK_VERSION } from './firebase-config.js';

const BASE = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;

export async function signInWithGoogleEmail() {
  const [{ initializeApp, getApps, getApp }, authMod] = await Promise.all([
    import(`${BASE}/firebase-app.js`),
    import(`${BASE}/firebase-auth.js`),
  ]);
  const { getAuth, GoogleAuthProvider, signInWithPopup, signOut } = authMod;

  const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    const email = String(result.user?.email || '').trim().toLowerCase();
    const displayName = String(result.user?.displayName || '').trim();
    const uid = String(result.user?.uid || '').trim();
    if (!email) {
      throw new Error('Google did not return an email address. Please try another account.');
    }
    return { email, displayName, uid };
  } finally {
    try {
      await signOut(auth);
    } catch {
      // ignore sign-out errors
    }
  }
}

export function describeGoogleAuthError(err) {
  const code = String(err?.code || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled. You must verify a Google email address to continue.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and click Continue with Google again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${host}" is not yet authorized for Google Sign-In. Add it in Firebase Console → Authentication → Settings → Authorized domains (project: gen-lang-client-0117488054).`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In provider is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'No internet connection or Firebase is blocked. Reconnect and try Google sign-in again.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Google sign-in failed. Please try again.';
}
