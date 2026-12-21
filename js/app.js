import { applyServerPortalSettings, getPortalSettings } from './config.js';
import { initTheme } from './extras.js';
import {
  auth,
  firebaseAuthApi,
  getFirestoreConnectionStatus,
  testConnection,
} from './firebase.js';
import {
  exchangeFirebaseTokenForGas,
  loadPortalSettingsFromFirestore,
  resolveFirebaseUserSession,
  verifyActiveSessionInFirestore,
} from './firebase-auth-db.js';
import { gasCall, gasPing, GasApiError, setAuthExpiredHandler } from './gas-client.js';
import { signOutFirebase } from './google-auth.js';
import { clearSession, loadSession, saveSession } from './storage.js';
import { closeModal } from './ui.js';
import { renderAdminPortal } from './views/admin.js';
import { renderGoogleGateView } from './views/google-gate.js';
import { renderLoginView } from './views/login.js';
import { renderStudentPortal } from './views/student.js';

const root = document.getElementById('app');

let session = loadSession();
let authNotice = null;
let unmountCurrent = null;
let loginViewHandle = null;
let pendingAuth = null; // transient in-memory only for Step 1 -> Step 2 cookie encryption
let authBootResolved = false;

let backend = {
  checked: false,
  reachable: false,
  configured: null,
  version: null,
  timezone: null,
  capabilities: [],
  latencyMs: null,
  error: null,
  firebase: getFirestoreConnectionStatus(),
};

async function refreshBackend() {
  let settingsChanged = false;
  const [fbConn, fsSettings] = await Promise.all([
    testConnection().catch(() => getFirestoreConnectionStatus()),
    loadPortalSettingsFromFirestore().catch(() => ({ exists: false, changed: false })),
  ]);
  if (fsSettings?.changed) settingsChanged = true;

  try {
    const res = await gasPing();
    const caps = Array.isArray(res.data.capabilities) ? res.data.capabilities : [];
    // Firestore portal_settings takes precedence if present; otherwise apply GAS settings
    if (!fsSettings?.exists && res.data.portalSettings && typeof res.data.portalSettings === 'object') {
      settingsChanged = applyServerPortalSettings(res.data.portalSettings) || settingsChanged;
    }
    backend = {
      checked: true,
      reachable: true,
      configured: typeof res.data.configured === 'boolean' ? res.data.configured : true,
      version: res.data.version,
      timezone: res.data.timezone,
      capabilities: caps,
      latencyMs: res.latencyMs,
      error: null,
      firebase: fbConn,
    };
  } catch (err) {
    backend = {
      checked: true,
      reachable: false,
      configured: null,
      version: null,
      timezone: null,
      capabilities: [],
      latencyMs: null,
      error: err instanceof Error ? err.message : 'Unable to reach Apps Script exam engine.',
      firebase: fbConn,
    };
  }

  if (settingsChanged && !session && loginViewHandle?.repaint) {
    loginViewHandle.repaint();
  } else if (loginViewHandle) {
    loginViewHandle.updateStatus();
  }
}

function setSession(next) {
  session = next;
  authNotice = null;
  if (next) saveSession(next);
  else clearSession();
  render();
}

function attachGasToken(token, expiresAt = null) {
  if (!session) return;
  session = {
    ...session,
    token: token || null,
    expiresAt: expiresAt || session.expiresAt,
  };
  saveSession(session);
  render();
}

async function logout() {
  const current = session;
  clearSession();
  session = null;
  pendingAuth = null;
  authNotice = null;
  closeModal();
  render();
  await signOutFirebase();
  if (!current?.token) return;
  const action = current.type === 'admin' ? 'auth/admin/logout' : 'auth/student/logout';
  try {
    await gasCall(action, {}, { token: current.token, skipAuthHandler: true });
  } catch {
    // GAS session may already be expired; Firebase & local sign-out completed.
  }
}

setAuthExpiredHandler((err) => {
  // If user is authenticated via Firebase, keep Firebase session active and clear only the GAS exam-engine token
  if (session?.authProvider === 'firebase' && auth.currentUser) {
    session = { ...session, token: null };
    saveSession(session);
    render();
    return;
  }
  clearSession();
  session = null;
  pendingAuth = null;
  authNotice = err.message || 'Your session expired. Please sign in again.';
  closeModal();
  void signOutFirebase();
  render();
});

const ctx = {
  get session() { return session; },
  getBackend: () => backend,
  getCapabilities: () => backend.capabilities || [],
  hasCapability: (name) => Array.isArray(backend.capabilities) && backend.capabilities.includes(name),
  refreshBackend,
  getAuthNotice: () => authNotice,
  clearAuthNotice: () => { authNotice = null; },
  getPendingAuth: () => pendingAuth,
  setPendingAuth: (val) => { pendingAuth = val || null; },
  clearPendingAuth: () => { pendingAuth = null; },
  setSession,
  attachGasToken,
  logout,
};

function render() {
  if (typeof unmountCurrent === 'function') {
    unmountCurrent();
    unmountCurrent = null;
  }
  loginViewHandle = null;

  if (!session) {
    loginViewHandle = renderLoginView(root, ctx);
    return;
  }
  if (!session.googleEmail && getPortalSettings().requireGoogleGate) {
    renderGoogleGateView(root, ctx);
    return;
  }
  if (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
    unmountCurrent = renderAdminPortal(root, ctx);
    return;
  }
  if (session.role === 'STUDENT') {
    unmountCurrent = renderStudentPortal(root, ctx);
    return;
  }
  loginViewHandle = renderLoginView(root, ctx);
}

// Boot
initTheme();
render();
void refreshBackend();

if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Subscribe to Firebase Auth state & re-verify persisted session against Firestore + GAS
firebaseAuthApi.onAuthStateChanged(auth, async (fbUser) => {
  if (!authBootResolved) {
    authBootResolved = true;
    if (fbUser) {
      if (session) {
        const check = await verifyActiveSessionInFirestore(session);
        if (!check.valid) {
          clearSession();
          session = null;
          authNotice = check.reason || 'Your session is no longer active. Please sign in again.';
          await signOutFirebase();
          render();
          return;
        }
        if (check.user) {
          session = { ...session, role: check.role || session.role, user: check.user };
          saveSession(session);
        }
        if (session && !session.token) {
          const ex = await exchangeFirebaseTokenForGas(fbUser, session.type);
          if (ex?.token) {
            attachGasToken(ex.token, ex.expiresAt);
          }
        }
      } else {
        try {
          const resolved = await resolveFirebaseUserSession(fbUser);
          if (resolved) {
            session = resolved;
            saveSession(session);
            render();
          }
        } catch (err) {
          authNotice = err instanceof Error ? err.message : 'Unable to restore your Firebase account session.';
          await signOutFirebase();
          render();
        }
      }
    } else if (session?.authProvider === 'firebase') {
      clearSession();
      session = null;
      authNotice = 'Your Firebase session ended. Please sign in again.';
      render();
    }
  }
});

// Re-verify GAS exam-engine token if one is present
if (session?.token) {
  const tokenAtBoot = session.token;
  gasCall('auth/session', {}, { token: tokenAtBoot, skipAuthHandler: true })
    .then((res) => {
      if (!session || session.token !== tokenAtBoot) return;
      session = { ...session, role: res.data.role, type: res.data.type };
      saveSession(session);
    })
    .catch((err) => {
      if (err instanceof GasApiError && err.isAuthError) {
        if (session?.authProvider === 'firebase' && auth.currentUser) {
          session = { ...session, token: null };
          saveSession(session);
          render();
        } else {
          clearSession();
          session = null;
          authNotice = 'Your previous session expired. Please sign in again.';
          render();
        }
      }
    });
}
