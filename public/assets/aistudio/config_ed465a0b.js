/**
 * Centralized static configuration for VVMG Enterprise Assessment Portal.
 * Zero external dependencies.
 */

export const CONFIG = Object.freeze({
  APP_NAME: 'VVMG Assessment Portal',
  INSTITUTION_NAME: 'Velammal Vidyalaya Mangadu (VVMG)',
  DEVELOPED_BY: 'Indian Software Development Association',
  VERSION: '2.0.0',
  STORAGE_PREFIX: 'exam_portal_v1_',

  // Teacher dashboard default passcode
  DEFAULT_TEACHER_PASSCODE: '1234',

  // Strict OS allowlist for student sessions
  ALLOWED_OS: Object.freeze(['Android', 'Linux']),

  // Sneak-out & security thresholds
  MAX_SNEAK_OUTS: 3,
  SINGLE_ATTEMPT_LOCK: true,
  DEVTOOLS_DIMENSION_THRESHOLD: 160,
  DEVTOOLS_CHECK_INTERVAL_MS: 1500,

  // Cryptography parameters (must match between teacher-page.js and auth-page.js)
  CRYPTO: Object.freeze({
    PBKDF2_ITERATIONS: 100000,
    HASH_ALGO: 'SHA-256',
    CIPHER_ALGO: 'AES-GCM',
    KEY_LENGTH_BITS: 256,
    SALT_BYTES: 16,
    IV_BYTES: 12
  }),

  // Discord Webhook retry settings
  DISCORD: Object.freeze({
    MAX_RETRIES: 3,
    RETRY_BASE_DELAY_MS: 1500,
    REQUEST_TIMEOUT_MS: 10000,
    COLORS: Object.freeze({
      SUBMISSION_PASS: 0x059669,
      SUBMISSION_WARN: 0xd97706,
      SECURITY_ALERT: 0xdc2626
    })
  }),

  // IP & ISP telemetry endpoints
  IP_ENDPOINTS: Object.freeze({
    PRIMARY_HTTP:
      'http://ip-api.com/json/?fields=status,message,country,regionName,city,zip,lat,lon,timezone,isp,org,as,mobile,proxy,hosting,query',
    FALLBACK_HTTPS_1: 'https://ipwho.is/',
    FALLBACK_HTTPS_2: 'https://ipapi.co/json/'
  }),

  // Default Discord Webhook URL
  DEFAULT_WEBHOOK_URL: 'https://discord.com/api/webhooks/1582185824089407569/ceSNSM2Y06eCE9Ca_GllcDKssjQ5Tldh-7R85lwBFiB8HE2GqswUQacfLR5XVXxfKXAV',

  // Test content (questions.txt + answers.txt) is hosted in the DB-en repo / GitHub Pages site.
  // Teachers edit those two files there; the portal fetches them fresh at student login.
  TEST_BASE_URL: 'https://vvm-test.github.io/DB-en/',
  QUESTIONS_FILE: 'questions.txt',
  ANSWERS_FILE: 'answers.txt',

  // Data file path (relative to root for GitHub Pages subpath compatibility)
  DATA_CSV_PATH: './data.csv'
});
