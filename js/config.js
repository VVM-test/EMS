/**
 * Centralized public configuration & live Super Admin Portal Settings override layer.
 * Zero secrets live in the frontend. GitHub PATs, Discord webhooks, and
 * credentials reside strictly in Google Apps Script Script Properties.
 */
const SETTINGS_KEY = 'vvm_lms_portal_settings_v1';

export const CONFIG = Object.freeze({
  APP_NAME: 'VVM Enterprise LMS',
  INSTITUTION_NAME: 'Velammal Vidyalaya Mangadu',
  INSTITUTION_SHORT: 'VVMG',
  SUBTITLE: 'English Assessment Portal',
  VERSION: '1.0.0',

  // Single centralized backend endpoint
  GAS_API_URL:
    'https://script.google.com/macros/s/AKfycbwgxN9e5c-tfL4v-i9taTZ5YrBvqkHOh5oBu-94gyyzpzqUFnS6xK2zS4UlDo48ClQj/exec',

  // Public read-only fallback base URL (server publication.baseUrl takes precedence)
  DEFAULT_PAGES_BASE_URL: 'https://vvm-test.github.io/DB-en/',
  DB_REPO_URL: 'https://github.com/VVM-test/DB-en',

  SESSION_STORAGE_KEY: 'vvm_lms_session_v1',
  DRAFT_ANSWERS_PREFIX: 'vvm_lms_attempt_answers_',

  REQUEST_TIMEOUT_MS: 30000,
  TIMEZONE: 'Asia/Kolkata',
  IMPORT_CHUNK_SIZE: 30,
  MAX_SNEAK_OUTS: 3,
  MAX_LINKED_EMAILS: 6,

  DEVELOPED_BY: 'Indian Software Development Association',

  // Set to true to redirect non-Android/Linux student sessions to ./warning.html?reason=unsupported_os
  ENFORCE_OS_GATE: false,

  // HTTPS-safe public IP/ISP telemetry endpoints (used for client-side exam diagnostics)
  IP_ENDPOINTS: Object.freeze({
    FALLBACK_HTTPS_1: 'https://ipwho.is/',
    FALLBACK_HTTPS_2: 'https://ipapi.co/json/',
  }),

  // Dual-Tier Cloud Architecture & Firebase Free-Tier Spark Plan optimization
  STORAGE_TIERS: Object.freeze({
    HOT_AUTH_FIRESTORE: 'Firebase Firestore Spark Tier (Auth, Session Security & Realtime Directory)',
    COLD_HEAVY_DRIVE: 'Google Drive Unlimited (Test Banks, Papers, Backups & Offloaded Archives)',
    LEDGER_SHEETS: 'Google Sheets (Immutable Submissions & Grading Ledger)',
    EDGE_CDN_GITHUB: 'GitHub Pages (High-Concurrency Atomic Question Delivery)',
  }),
  FREE_TIER_LIMITS: Object.freeze({
    DAILY_READS_LIMIT: 50000,
    DAILY_WRITES_LIMIT: 20000,
    MAX_FIRESTORE_BYTES: 1024 * 1024 * 1024, // 1 GiB
    DEFAULT_CACHE_TTL_MS: 60000,
  }),
});

export const DEFAULT_PORTAL_SETTINGS = Object.freeze({
  appName: CONFIG.APP_NAME,
  institutionName: CONFIG.INSTITUTION_NAME,
  institutionShort: CONFIG.INSTITUTION_SHORT,
  subtitle: CONFIG.SUBTITLE,
  heroTitle: 'A focused space for school examinations.',
  heroLead:
    'Sign in to take scheduled English assessments, track your scores, and stay updated with your teachers.',
  developedBy: CONFIG.DEVELOPED_BY,
  maxSneakOuts: CONFIG.MAX_SNEAK_OUTS,
  maxLinkedEmails: CONFIG.MAX_LINKED_EMAILS,
  enforceOsGate: CONFIG.ENFORCE_OS_GATE,
  requireGoogleGate: true,
  allowCookieLogin: true,
  shortcutBlocker: true,
  devtoolsHeuristic: true,
  strictNoAnswers: true,
  enableDriveOffload: true,
  autoSyncDriveArchive: true,
  defaultStrategyNote: '',
});

function sanitizePortalSettings(raw) {
  const saved = raw && typeof raw === 'object' ? raw : {};
  return {
    appName: String(saved.appName || DEFAULT_PORTAL_SETTINGS.appName).trim() || DEFAULT_PORTAL_SETTINGS.appName,
    institutionName:
      String(saved.institutionName || DEFAULT_PORTAL_SETTINGS.institutionName).trim() ||
      DEFAULT_PORTAL_SETTINGS.institutionName,
    institutionShort:
      String(saved.institutionShort || DEFAULT_PORTAL_SETTINGS.institutionShort).trim() ||
      DEFAULT_PORTAL_SETTINGS.institutionShort,
    subtitle:
      String(saved.subtitle || DEFAULT_PORTAL_SETTINGS.subtitle).trim() || DEFAULT_PORTAL_SETTINGS.subtitle,
    heroTitle:
      String(saved.heroTitle || DEFAULT_PORTAL_SETTINGS.heroTitle).trim() || DEFAULT_PORTAL_SETTINGS.heroTitle,
    heroLead:
      String(saved.heroLead || DEFAULT_PORTAL_SETTINGS.heroLead).trim() || DEFAULT_PORTAL_SETTINGS.heroLead,
    developedBy:
      String(saved.developedBy || DEFAULT_PORTAL_SETTINGS.developedBy).trim() ||
      DEFAULT_PORTAL_SETTINGS.developedBy,
    maxSneakOuts: Math.min(20, Math.max(1, Number(saved.maxSneakOuts) || DEFAULT_PORTAL_SETTINGS.maxSneakOuts)),
    maxLinkedEmails: Math.min(
      10,
      Math.max(1, Number(saved.maxLinkedEmails) || DEFAULT_PORTAL_SETTINGS.maxLinkedEmails),
    ),
    enforceOsGate:
      typeof saved.enforceOsGate === 'boolean' ? saved.enforceOsGate : DEFAULT_PORTAL_SETTINGS.enforceOsGate,
    requireGoogleGate:
      typeof saved.requireGoogleGate === 'boolean'
        ? saved.requireGoogleGate
        : DEFAULT_PORTAL_SETTINGS.requireGoogleGate,
    allowCookieLogin:
      typeof saved.allowCookieLogin === 'boolean'
        ? saved.allowCookieLogin
        : DEFAULT_PORTAL_SETTINGS.allowCookieLogin,
    shortcutBlocker:
      typeof saved.shortcutBlocker === 'boolean'
        ? saved.shortcutBlocker
        : DEFAULT_PORTAL_SETTINGS.shortcutBlocker,
    devtoolsHeuristic:
      typeof saved.devtoolsHeuristic === 'boolean'
        ? saved.devtoolsHeuristic
        : DEFAULT_PORTAL_SETTINGS.devtoolsHeuristic,
    strictNoAnswers:
      typeof saved.strictNoAnswers === 'boolean'
        ? saved.strictNoAnswers
        : DEFAULT_PORTAL_SETTINGS.strictNoAnswers,
    enableDriveOffload:
      typeof saved.enableDriveOffload === 'boolean'
        ? saved.enableDriveOffload
        : DEFAULT_PORTAL_SETTINGS.enableDriveOffload,
    autoSyncDriveArchive:
      typeof saved.autoSyncDriveArchive === 'boolean'
        ? saved.autoSyncDriveArchive
        : DEFAULT_PORTAL_SETTINGS.autoSyncDriveArchive,
    defaultStrategyNote: String(saved.defaultStrategyNote || '').trim(),
  };
}

export function getPortalSettings() {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PORTAL_SETTINGS };
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return { ...DEFAULT_PORTAL_SETTINGS };
    return sanitizePortalSettings(saved);
  } catch {
    return { ...DEFAULT_PORTAL_SETTINGS };
  }
}

export function savePortalSettings(patch) {
  const merged = sanitizePortalSettings({ ...getPortalSettings(), ...(patch || {}) });
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    // ignore quota errors
  }
  return merged;
}

/** Merge non-secret portalSettings received from Code.gs v1.3.0 into local cache. */
export function applyServerPortalSettings(serverSettings) {
  if (!serverSettings || typeof serverSettings !== 'object') return false;
  const prev = JSON.stringify(getPortalSettings());
  const nextObj = sanitizePortalSettings({ ...DEFAULT_PORTAL_SETTINGS, ...serverSettings });
  const next = JSON.stringify(nextObj);
  try {
    window.localStorage.setItem(SETTINGS_KEY, next);
  } catch {
    // ignore quota errors
  }
  return prev !== next;
}

export function resetPortalSettings() {
  try {
    window.localStorage.removeItem(SETTINGS_KEY);
  } catch {
    // ignore
  }
  return { ...DEFAULT_PORTAL_SETTINGS };
}
