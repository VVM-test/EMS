/**
 * Firebase App, Auth, and Firestore Initialization (CDN ESM v13.5.1).
 * Includes startup connection validation and structured Firestore error handling.
 */
import {
  getApp,
  getApps,
  initializeApp,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { FIREBASE_CONFIG } from './firebase-config.js';

export const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
export const auth = getAuth(app);
export const db = (() => {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    return getFirestore(app);
  }
})();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Ensure persistent local browser auth state across reloads
setPersistence(auth, browserLocalPersistence).catch(() => {});

export const firebaseAuthApi = Object.freeze({
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updatePassword,
  updateProfile,
  signOut,
  GoogleAuthProvider,
});

export const firestoreApi = Object.freeze({
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  serverTimestamp,
});

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let connectionStatus = {
  checked: false,
  ok: false,
  reachable: false,
  offline: false,
  rulesPending: false,
  error: null,
};

export function getFirestoreConnectionStatus() {
  return { ...connectionStatus };
}

export function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId || null,
          email: provider.email || null,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    connectionStatus = {
      checked: true,
      ok: true,
      reachable: true,
      offline: false,
      rulesPending: false,
      error: null,
    };
  } catch (error) {
    const code = String(error?.code || '').toLowerCase();
    const msg = error instanceof Error ? error.message : String(error);
    const rulesPending =
      code.includes('permission-denied') ||
      msg.toLowerCase().includes('missing or insufficient permissions');
    const offline =
      !rulesPending &&
      (msg.includes('the client is offline') ||
        msg.includes('Failed to get document because the client is offline') ||
        code.includes('unavailable'));
    if (offline) {
      console.warn('Firestore startup connectivity warning:', msg);
    }
    connectionStatus = {
      checked: true,
      ok: !offline,
      reachable: !offline,
      offline,
      rulesPending,
      error: offline ? msg : null,
    };
  }
  return getFirestoreConnectionStatus();
}

if (typeof window !== 'undefined') {
  void testConnection();
}

/**
 * Isolated secondary Auth instance (in-memory persistence) used for:
 * 1) Provisioning student/admin email+password accounts without signing out the current Super Admin.
 * 2) Verifying ownership of additional linked Gmail addresses without replacing the primary session.
 */
function getIsolatedAuthInstance(name) {
  const existing = getApps().find((a) => a.name === name);
  const isolatedApp = existing || initializeApp(FIREBASE_CONFIG, name);
  const isolatedAuth = getAuth(isolatedApp);
  void setPersistence(isolatedAuth, inMemoryPersistence).catch(() => {});
  return isolatedAuth;
}

export function getProvisionerAuth() {
  return getIsolatedAuthInstance('vvm-account-provisioner');
}

export function getVerifierAuth() {
  return getIsolatedAuthInstance('vvm-email-verifier');
}
