/**
 * Centralized public configuration for VVM Enterprise LMS.
 * Zero secrets live in the frontend. GitHub PATs, Discord webhooks, and
 * credentials reside strictly in Google Apps Script Script Properties.
 */
export const CONFIG = Object.freeze({
  APP_NAME: 'VVM Enterprise LMS',
  INSTITUTION_NAME: 'Velammal Vidyalaya Mangadu',
  INSTITUTION_SHORT: 'VVMG',
  SUBTITLE: 'English Assessment Portal',
  VERSION: '1.0.0',

  // Single centralized backend endpoint
  GAS_API_URL:
    'https://script.google.com/macros/s/AKfycbwx-Ws5aH0oSefjxyic7aJKy8GXdejYUEgDxYPizSNThi8f-sGnhIjs1G_6xj_c8XGs/exec',

  // Public read-only fallback base URL (server publication.baseUrl takes precedence)
  DEFAULT_PAGES_BASE_URL: 'https://vvm-test.github.io/DB-en/',
  DB_REPO_URL: 'https://github.com/VVM-test/DB-en',

  SESSION_STORAGE_KEY: 'vvm_lms_session_v1',
  DRAFT_ANSWERS_PREFIX: 'vvm_lms_attempt_answers_',

  REQUEST_TIMEOUT_MS: 30000,
  TIMEZONE: 'Asia/Kolkata',
  IMPORT_CHUNK_SIZE: 30,
  MAX_SNEAK_OUTS: 3,

  DEVELOPED_BY: 'Indian Software Development Association',

  // Set to true to redirect non-Android/Linux student sessions to ./warning.html?reason=unsupported_os
  ENFORCE_OS_GATE: false,

  // HTTPS-safe public IP/ISP telemetry endpoints (used for client-side exam diagnostics)
  IP_ENDPOINTS: Object.freeze({
    FALLBACK_HTTPS_1: 'https://ipwho.is/',
    FALLBACK_HTTPS_2: 'https://ipapi.co/json/',
  }),
});
