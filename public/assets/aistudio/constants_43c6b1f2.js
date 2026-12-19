/**
 * Shared portal constants, event keys, and UI status codes.
 */

export const PORTAL_EVENTS = Object.freeze({
  EXAM_STARTED: 'vvmg:exam_started',
  EXAM_SUBMITTED: 'vvmg:exam_submitted',
  SNEAK_OUT: 'vvmg:sneak_out',
  DEVTOOLS_BLOCKED: 'vvmg:devtools_blocked'
});

export const HTTP_STATUS = Object.freeze({
  OK: 200,
  RATE_LIMITED: 429
});

export const QUESTION_STATUS = Object.freeze({
  CURRENT: 'current',
  ANSWERED: 'answered',
  MARKED: 'marked',
  MARKED_ANSWERED: 'marked-answered',
  UNANSWERED: 'unanswered'
});
