/**
 * Single-attempt retake lock helpers.
 */

import { CONFIG } from './config.js';
import { getLocal, setLocal } from './storage-adapter.js';

function attemptKey(testId, rollNumber) {
  const cleanTest = String(testId || 'default').trim().toLowerCase();
  const cleanRoll = String(rollNumber || '').trim().toLowerCase();
  return `attempt_${cleanTest}_${cleanRoll}`;
}

export function hasAttempted(testId, rollNumber) {
  if (!CONFIG.SINGLE_ATTEMPT_LOCK) return false;
  const record = getLocal(attemptKey(testId, rollNumber), null);
  return Boolean(record && record.completed);
}

export function getAttemptRecord(testId, rollNumber) {
  return getLocal(attemptKey(testId, rollNumber), null);
}

export function markAttempted(testId, rollNumber, metadata = {}) {
  return setLocal(attemptKey(testId, rollNumber), {
    completed: true,
    testId,
    rollNumber,
    submittedAt: new Date().toISOString(),
    ...metadata
  });
}
