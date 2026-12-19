import { ENV } from '../config/env';
import type { SessionState } from '../types/api';

export function loadSession(): SessionState | null {
  try {
    const raw = window.localStorage.getItem(ENV.SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionState;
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

export function saveSession(session: SessionState): void {
  try {
    window.localStorage.setItem(ENV.SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore quota errors
  }
}

export function clearSession(): void {
  try {
    window.localStorage.removeItem(ENV.SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function saveAttemptDraft(
  attemptId: string,
  answers: Record<number, string>,
  marked: number[],
): void {
  try {
    window.sessionStorage.setItem(
      `${ENV.DRAFT_ANSWERS_PREFIX}${attemptId}`,
      JSON.stringify({ answers, marked }),
    );
  } catch {
    // ignore
  }
}

export function loadAttemptDraft(attemptId: string): {
  answers: Record<number, string>;
  marked: number[];
} {
  try {
    const raw = window.sessionStorage.getItem(`${ENV.DRAFT_ANSWERS_PREFIX}${attemptId}`);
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

export function clearAttemptDraft(attemptId: string): void {
  try {
    window.sessionStorage.removeItem(`${ENV.DRAFT_ANSWERS_PREFIX}${attemptId}`);
  } catch {
    // ignore
  }
}
