/**
 * Centralized public configuration for VVM Enterprise LMS.
 * Zero secrets live in the frontend. All credentials, GitHub PATs, and
 * Discord webhooks reside strictly in Google Apps Script Script Properties.
 */

export const ENV = Object.freeze({
  APP_NAME: 'VVM Enterprise LMS',
  INSTITUTION_NAME: 'Velammal Vidyalaya Mangadu',
  INSTITUTION_SHORT: 'VVMG',
  SUBTITLE: 'English Assessment Portal',
  VERSION: '1.0.0',

  // Single centralized backend endpoint
  GAS_API_URL:
    (import.meta.env.VITE_GAS_API_URL as string | undefined) ||
    'https://script.google.com/macros/s/AKfycbynItTjf8gXEeY9GT6hKUufGsplm5zI_CYsvmrQ87aLA5I-aDuMxKPsQ42AXmBKZnoa/exec',

  // Public read-only fallback base URL (server publication.baseUrl always takes precedence)
  DEFAULT_PAGES_BASE_URL:
    (import.meta.env.VITE_PAGES_BASE_URL as string | undefined) ||
    'https://vvm-test.github.io/DB-en/',

  FRONTEND_REPO_URL: 'https://github.com/VVM-test/english',
  DB_REPO_URL: 'https://github.com/VVM-test/DB-en',

  SESSION_STORAGE_KEY: 'vvm_lms_session_v1',
  DRAFT_ANSWERS_PREFIX: 'vvm_lms_attempt_answers_',

  REQUEST_TIMEOUT_MS: 30000,
  TIMEZONE: 'Asia/Kolkata',
  IMPORT_CHUNK_SIZE: 30,
});
