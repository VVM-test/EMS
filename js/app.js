import { initTheme } from './extras.js';
import { gasCall, gasPing, GasApiError, setAuthExpiredHandler } from './gas-client.js';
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

let backend = {
  checked: false,
  reachable: false,
  configured: null,
  version: null,
  timezone: null,
  latencyMs: null,
  error: null,
};

async function refreshBackend() {
  try {
    const res = await gasPing();
    backend = {
      checked: true,
      reachable: true,
      configured: typeof res.data.configured === 'boolean' ? res.data.configured : true,
      version: res.data.version,
      timezone: res.data.timezone,
      latencyMs: res.latencyMs,
      error: null,
    };
  } catch (err) {
    backend = {
      checked: true,
      reachable: false,
      configured: null,
      version: null,
      timezone: null,
      latencyMs: null,
      error: err instanceof Error ? err.message : 'Unable to reach backend.',
    };
  }
  if (loginViewHandle) loginViewHandle.updateStatus();
}

function setSession(next) {
  session = next;
  authNotice = null;
  if (next) saveSession(next);
  else clearSession();
  render();
}

async function logout() {
  const current = session;
  clearSession();
  session = null;
  authNotice = null;
  closeModal();
  render();
  if (!current) return;
  const action = current.type === 'admin' ? 'auth/admin/logout' : 'auth/student/logout';
  try {
    await gasCall(action, {}, { token: current.token, skipAuthHandler: true });
  } catch {
    // Session may already be expired; local sign-out completed.
  }
}

setAuthExpiredHandler((err) => {
  clearSession();
  session = null;
  authNotice = err.message || 'Your session expired. Please sign in again.';
  closeModal();
  render();
});

const ctx = {
  get session() { return session; },
  getBackend: () => backend,
  refreshBackend,
  getAuthNotice: () => authNotice,
  clearAuthNotice: () => { authNotice = null; },
  setSession,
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
  if (!session.googleEmail) {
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

// Re-verify persisted session against the server on boot
if (session) {
  const tokenAtBoot = session.token;
  gasCall('auth/session', {}, { token: tokenAtBoot, skipAuthHandler: true })
    .then((res) => {
      if (!session || session.token !== tokenAtBoot) return;
      session = { ...session, role: res.data.role, type: res.data.type };
      saveSession(session);
    })
    .catch((err) => {
      if (err instanceof GasApiError && err.isAuthError) {
        clearSession();
        session = null;
        authNotice = 'Your previous session expired. Please sign in again.';
        render();
      }
    });
}
