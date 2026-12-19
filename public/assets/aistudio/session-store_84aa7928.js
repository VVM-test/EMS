/**
 * Active student session and teacher webhook preference helpers.
 */

import { getLocal, getSession, removeSession, setLocal, setSession } from './storage-adapter.js';

const SESSION_KEY = 'active_student_session';
const TEACHER_WEBHOOK_KEY = 'teacher_webhook_url';

export function saveStudentSession(sessionData) {
  return setSession(SESSION_KEY, sessionData);
}

export function loadStudentSession() {
  return getSession(SESSION_KEY, null);
}

export function clearStudentSession() {
  removeSession(SESSION_KEY);
}

export function saveTeacherWebhook(url) {
  return setLocal(TEACHER_WEBHOOK_KEY, String(url || '').trim());
}

export function getTeacherWebhook() {
  return getLocal(TEACHER_WEBHOOK_KEY, '');
}
