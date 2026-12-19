/**
 * Refresh-resilient in-progress exam state persistence.
 */

import { getSession, removeSession, setSession } from './storage-adapter.js';

function progressKey(testId, rollNumber) {
  const cleanTest = String(testId || 'default').trim().toLowerCase();
  const cleanRoll = String(rollNumber || '').trim().toLowerCase();
  return `progress_${cleanTest}_${cleanRoll}`;
}

export function saveExamProgress(testId, rollNumber, state) {
  return setSession(progressKey(testId, rollNumber), {
    ...state,
    updatedAtMs: Date.now()
  });
}

export function loadExamProgress(testId, rollNumber) {
  return getSession(progressKey(testId, rollNumber), null);
}

export function clearExamProgress(testId, rollNumber) {
  removeSession(progressKey(testId, rollNumber));
}
