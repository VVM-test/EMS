import { CONFIG } from './config.js';

export function loadSession() {
  try {
    const raw = window.localStorage.getItem(CONFIG.SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.expiresAt || !parsed?.role) return null;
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

export function saveAttemptDraft(attemptId, answers, marked) {
  try {
    window.sessionStorage.setItem(
      `${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`,
      JSON.stringify({ answers, marked }),
    );
  } catch {
    // ignore
  }
}

export function loadAttemptDraft(attemptId) {
  try {
    const raw = window.sessionStorage.getItem(`${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`);
    if (!raw) return { answers: {}, marked: [] };
    const parsed = JSON.parse(raw);
    return {
      answers: parsed?.answers && typeof parsed.answers === 'object' ? parsed.answers : {},
      marked: Array.isArray(parsed?.marked) ? parsed.marked : [],
    };
  } catch {
    return { answers: {}, marked: [] };
  }
}

export function clearAttemptDraft(attemptId) {
  try {
    window.sessionStorage.removeItem(`${CONFIG.DRAFT_ANSWERS_PREFIX}${attemptId}`);
  } catch {
    // ignore
  }
}
