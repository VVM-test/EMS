import { CONFIG } from './config.js';

export function loadSession() {
  try {
    const raw = window.localStorage.getItem(CONFIG.SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const hasAuth = Boolean(parsed?.token || parsed?.firebaseUid || parsed?.authProvider === 'firebase');
    if (!hasAuth || !parsed?.expiresAt || !parsed?.role) return null;
    if (Date.parse(parsed.expiresAt) <= Date.now()) {
      clearSession();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    window.localStorage.setItem(CONFIG.SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
}

export function clearSession() {
  try {
    window.localStorage.removeItem(CONFIG.SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function saveAttemptDraft(attemptId, answers, marked, tabSwitches) {
  try {
    const key = `${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`;
    let count = typeof tabSwitches === 'number' ? tabSwitches : 0;
    if (typeof tabSwitches !== 'number') {
      const prevRaw = window.sessionStorage.getItem(key);
      if (prevRaw) {
        const prev = JSON.parse(prevRaw);
        if (typeof prev?.tabSwitches === 'number') count = prev.tabSwitches;
      }
    }
    window.sessionStorage.setItem(key, JSON.stringify({ answers, marked, tabSwitches: count }));
  } catch {
    // ignore
  }
}

export function loadAttemptDraft(attemptId) {
  try {
    const raw = window.sessionStorage.getItem(`${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`);
    if (!raw) return { answers: {}, marked: [], tabSwitches: 0 };
    const parsed = JSON.parse(raw);
    return {
      answers: parsed?.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      marked: Array.isArray(parsed?.marked) ? parsed.marked : [],
      tabSwitches: typeof parsed?.tabSwitches === 'number' && parsed.tabSwitches >= 0 ? parsed.tabSwitches : 0,
    };
  } catch {
    return { answers: {}, marked: [], tabSwitches: 0 };
  }
}

export function clearAttemptDraft(attemptId) {
  try {
    window.sessionStorage.removeItem(`${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`);
  } catch {
    // ignore
  }
}
