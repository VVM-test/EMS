/**
 * Firebase Google Sign-In helpers.
 * - signInWithGooglePrimary(): signs into the primary Firebase Auth session (used on Login & Google Gate).
 * - verifySecondaryGoogleEmail(): verifies ownership of an additional Gmail address on an isolated
 *   in-memory Auth instance without disturbing the active user's Firebase session.
 */
import {
  auth,
  firebaseAuthApi,
  getVerifierAuth,
  googleProvider,
} from './firebase.js';

export async function signInWithGooglePrimary() {
  const result = await firebaseAuthApi.signInWithPopup(auth, googleProvider);
  const user = result.user;
  const email = String(user?.email || '').trim().toLowerCase();
  const displayName = String(user?.displayName || '').trim();
  const uid = String(user?.uid || '').trim();
  if (!email) {
    throw new Error('Google did not return an email address. Please try another account.');
  }
  const idToken = await user.getIdToken().catch(() => null);
  return { user, email, displayName, uid, idToken, photoURL: user?.photoURL || '' };
}

/**
 * Verifies an extra Google email address without replacing `auth.currentUser`.
 */
export async function signInWithGoogleEmail() {
  const verifierAuth = getVerifierAuth();
  const provider = new firebaseAuthApi.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await firebaseAuthApi.signInWithPopup(verifierAuth, provider);
    const email = String(result.user?.email || '').trim().toLowerCase();
    const displayName = String(result.user?.displayName || '').trim();
    const uid = String(result.user?.uid || '').trim();
    if (!email) {
      throw new Error('Google did not return an email address. Please try another account.');
    }
    const idToken = await result.user.getIdToken().catch(() => null);
    return { email, displayName, uid, idToken };
  } finally {
    try {
      await firebaseAuthApi.signOut(verifierAuth);
    } catch {
      // ignore sign-out errors on isolated verifier
    }
  }
}

export async function signOutFirebase() {
  try {
    await firebaseAuthApi.signOut(auth);
  } catch {
    // ignore sign-out errors
  }
}

export function describeGoogleAuthError(err) {
  const code = String(err?.code || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled. Please select a Google account to continue.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domain "${host}" is not yet authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains (project: gen-lang-client-0117488054).`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in method is not enabled in Firebase Console → Authentication → Sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'No internet connection or Firebase is unreachable. Reconnect and try again.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Firebase authentication failed. Please try again.';
}
