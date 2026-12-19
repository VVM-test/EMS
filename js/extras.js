/**
 * Client-side VVM-test/english feature suite (works with Code.gs v1.2.0+ with zero backend edits):
 * - Theme toggle (light/dark)
 * - Full Web Audio API Sound FX synthesizer
 * - Timestamped leave + return SneakOutTracker with away durations
 * - Shortcut blocker (Ctrl/Cmd + Shift + I/J/C, Mac Option+Cmd + I/J/C, F12, U/S/P/A, contextmenu, copy/cut)
 * - Non-invasive device, display, WebGL, and network diagnostics collector
 * - Drag-and-drop file upload helper (bindDropZone)
 * - Local attempt lock & local integrity store (same-browser fallback for v1.2.0)
 * - Offline .txt receipt generator & question-by-question review builder
 */
import { CONFIG } from './config.js';

const THEME_KEY = 'vvm_lms_theme_v1';
const SOUND_KEY = 'vvm_lms_sound_v1';
const INTEGRITY_KEY = 'vvm_lms_integrity_v1';
const LOCK_KEY = 'vvm_lms_attempt_locks_v1';
const CONTACT_EMAIL_KEY = 'vvm_lms_contact_emails_v1';

/* --- Theme --- */
export function getTheme() {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  try {
    window.localStorage.setItem(THEME_KEY, t);
  } catch {
    // ignore
  }
  return t;
}

export function initTheme() {
  applyTheme(getTheme());
}

export function toggleTheme() {
  return applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

/* --- Full Web Audio API Sound FX Synthesizer (zero external files) --- */
let audioCtx = null;

export function isSoundEnabled() {
  try {
    return window.localStorage.getItem(SOUND_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function toggleSound() {
  const next = !isSoundEnabled();
  try {
    window.localStorage.setItem(SOUND_KEY, next ? 'on' : 'off');
  } catch {
    // ignore
  }
  if (next) playTone(420, 0.04, 'sine', 0.05);
  return next;
}

function playTone(freq, durationSec, type = 'sine', volume = 0.06, delaySec = 0) {
  if (!isSoundEnabled()) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const now = audioCtx.currentTime + delaySec;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // ignore audio restrictions
  }
}

export function playTick() {
  playTone(420, 0.04, 'sine', 0.04);
}
export function playSelect() {
  playTone(520, 0.065, 'triangle', 0.06, 0);
  playTone(680, 0.075, 'sine', 0.05, 0.03);
}
export function playMark() {
  playTone(440, 0.07, 'triangle', 0.05, 0);
  playTone(554, 0.09, 'triangle', 0.05, 0.06);
}
export function playMilestone() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.12, 'triangle', 0.055, i * 0.065));
}
export function playStart() {
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.13, 'triangle', 0.06, i * 0.07));
}
export function playWarning() {
  playTone(240, 0.14, 'sawtooth', 0.045, 0);
  playTone(180, 0.18, 'sawtooth', 0.045, 0.15);
}
export function playSubmit() {
  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => playTone(f, 0.2, 'triangle', 0.06, i * 0.08));
}

// Backward-compatible aliases
export const playClick = playTick;
export const playWarn = playWarning;
export const playSuccess = playSubmit;

/* --- Device, Display, WebGL & Network Diagnostics (non-invasive) --- */
export function getDeviceInfo() {
  const ua = navigator.userAgent || '';
  let os = 'Unknown OS';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/CrOS/i.test(ua)) os = 'ChromeOS';
  else if (/Win/i.test(ua)) os = 'Windows';
  else if (/Mac/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\//i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser} · ${window.screen?.width || 0}×${window.screen?.height || 0}`;
}

function getWebGLInfo() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return { vendor: 'Unavailable', renderer: 'Unavailable' };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      return {
        vendor: String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || 'Unknown'),
        renderer: String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'Unknown'),
      };
    }
    return {
      vendor: String(gl.getParameter(gl.VENDOR) || 'Generic'),
      renderer: String(gl.getParameter(gl.RENDERER) || 'Generic'),
    };
  } catch {
    return { vendor: 'Blocked', renderer: 'Blocked' };
  }
}

export function collectDeviceDiagnostics() {
  const nav = navigator;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
  const uaData = nav.userAgentData || null;
  const webgl = getWebGLInfo();
  return {
    summary: getDeviceInfo(),
    online: nav.onLine !== false,
    platform: uaData?.platform || nav.platform || 'Unknown',
    cores: nav.hardwareConcurrency ?? '—',
    memoryGb: nav.deviceMemory ? `${nav.deviceMemory} GB` : '—',
    screen: `${window.screen?.width || 0}×${window.screen?.height || 0} (${window.devicePixelRatio || 1}x)`,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    touchPoints: nav.maxTouchPoints ?? 0,
    language: nav.language || 'Unknown',
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Unknown',
    connection: conn?.effectiveType
      ? `${conn.effectiveType}${conn.downlink != null ? ` · ${conn.downlink} Mbps` : ''}${conn.rtt != null ? ` · ${conn.rtt} ms` : ''}`
      : 'Unavailable',
    gpu: `${webgl.renderer}`,
  };
}

/* --- Android & Linux OS Gate (ported from VVM-test/english) --- */
export function detectOperatingSystem() {
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const chPlatform = navigator.userAgentData?.platform || '';
  const combined = `${chPlatform} ${platform} ${ua}`;

  if (/Windows|Win32|Win64|WOW64/i.test(combined)) return { osName: 'Windows', allowed: false };
  if (/iPhone|iPad|iPod/i.test(combined)) return { osName: 'iOS', allowed: false };
  if (/Macintosh|Mac OS X|MacIntel/i.test(combined)) return { osName: 'macOS', allowed: false };
  if (/CrOS/i.test(combined)) return { osName: 'ChromeOS', allowed: false };

  if (/Android/i.test(combined)) return { osName: 'Android', allowed: true };
  if (/Linux|X11/i.test(combined)) return { osName: 'Linux', allowed: true };

  return { osName: chPlatform || platform || 'Unknown', allowed: false };
}

export function enforceOsGateOrRedirect() {
  const status = detectOperatingSystem();
  if (!status.allowed) {
    const params = new URLSearchParams({ reason: 'unsupported_os', os: status.osName });
    window.location.replace(`./warning.html?${params.toString()}`);
    return false;
  }
  return true;
}

/* --- HTTPS-safe IP / ISP / Location Network Telemetry --- */
async function fetchJsonWithTimeout(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export async function collectNetworkTelemetry() {
  const fallback = {
    provider: 'Offline',
    ip: 'Offline (No Network)',
    location: 'Unavailable',
    zip: 'N/A',
    coords: 'N/A',
    timezone: 'N/A',
    isp: 'Unavailable',
    org: 'Unavailable',
    as: 'Unavailable',
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallback;
  }

  try {
    const data = await fetchJsonWithTimeout(CONFIG.IP_ENDPOINTS.FALLBACK_HTTPS_1);
    if (data && data.success !== false && data.ip) {
      return {
        provider: 'ipwho.is',
        ip: data.ip,
        location: [data.city, data.region, data.country].filter(Boolean).join(', ') || 'Unavailable',
        zip: data.postal || 'N/A',
        coords: data.latitude && data.longitude ? `${data.latitude}, ${data.longitude}` : 'N/A',
        timezone: data.timezone?.id || 'N/A',
        isp: data.connection?.isp || 'Unknown',
        org: data.connection?.org || 'Unknown',
        as: data.connection?.asn ? `AS${data.connection.asn}` : 'Unknown',
      };
    }
  } catch {
    // Fall through to secondary HTTPS endpoint
  }

  try {
    const data = await fetchJsonWithTimeout(CONFIG.IP_ENDPOINTS.FALLBACK_HTTPS_2);
    if (data && data.ip) {
      return {
        provider: 'ipapi.co',
        ip: data.ip,
        location: [data.city, data.region, data.country_name].filter(Boolean).join(', ') || 'Unavailable',
        zip: data.postal || 'N/A',
        coords: data.latitude && data.longitude ? `${data.latitude}, ${data.longitude}` : 'N/A',
        timezone: data.timezone || 'N/A',
        isp: data.org || 'Unknown',
        org: data.org || 'Unknown',
        as: data.asn || 'Unknown',
      };
    }
  } catch {
    // Ignore network lookup failures
  }

  return {
    ...fallback,
    provider: 'Unavailable',
    ip: 'Unavailable (Blocked or Offline)',
  };
}

/* --- Timestamped Leave + Return Sneak-Out Tracker --- */
function fmtIstClock(ms) {
  return new Date(ms).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export class SneakOutTracker {
  constructor({ initialCount = 0, initialLog = [], max = 3, onUpdate, onMaxReached }) {
    this.count = Number(initialCount) || 0;
    this.log = Array.isArray(initialLog) ? [...initialLog] : [];
    this.max = Number(max) || CONFIG.MAX_SNEAK_OUTS;
    this.openEntry = null;
    this.lastLeaveMs = 0;
    this.onUpdate = onUpdate;
    this.onMaxReached = onMaxReached;
  }

  recordLeave(source) {
    const nowMs = Date.now();
    if (this.openEntry || nowMs - this.lastLeaveMs < 600) return;
    this.lastLeaveMs = nowMs;
    this.count += 1;
    this.openEntry = {
      index: this.count,
      source,
      leftAtMs: nowMs,
      leftLocal: fmtIstClock(nowMs),
    };
    this.onUpdate?.({ count: this.count, max: this.max, log: this.getLog(), justLeft: true });
    if (this.count >= this.max) {
      this.onMaxReached?.(this.getLog());
    }
  }

  recordReturn() {
    if (!this.openEntry) return;
    const nowMs = Date.now();
    const durationSeconds = Math.max(1, Math.round((nowMs - this.openEntry.leftAtMs) / 1000));
    const closed = {
      index: this.openEntry.index,
      source: this.openEntry.source,
      leftLocal: this.openEntry.leftLocal,
      returnedLocal: fmtIstClock(nowMs),
      durationSeconds,
    };
    this.log.push(closed);
    this.openEntry = null;
    this.onUpdate?.({ count: this.count, max: this.max, log: this.getLog(), justLeft: false });
  }

  getLog() {
    if (this.openEntry) {
      return [
        ...this.log,
        {
          index: this.openEntry.index,
          source: this.openEntry.source,
          leftLocal: this.openEntry.leftLocal,
          returnedLocal: null,
          durationSeconds: null,
        },
      ];
    }
    return [...this.log];
  }
}

export function formatSneakLogEntry(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry;
  const idx = entry.index != null ? `#${entry.index}` : '';
  const left = entry.leftLocal ? `${entry.leftLocal} IST` : '';
  const ret = entry.returnedLocal ? ` → ${entry.returnedLocal} IST (${entry.durationSeconds || 1}s away)` : ' (away)';
  const src = entry.source ? ` [${entry.source}]` : '';
  return `Sneak-out ${idx}: ${left}${ret}${src}`.trim();
}

/* --- Exam Integrity Shortcut Blocker --- */
export function installShortcutBlocker(onBlocked) {
  const isEditable = (el) => {
    const tag = el?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA';
  };

  const onContext = (e) => {
    if (isEditable(e.target)) return;
    e.preventDefault();
    onBlocked?.('Right-click is disabled during the examination.');
  };
  const onCopyCut = (e) => {
    if (isEditable(e.target)) return;
    e.preventDefault();
    onBlocked?.('Copy/cut is disabled during the examination.');
  };
  const onKey = (e) => {
    const key = String(e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const isDevTools =
      e.key === 'F12' ||
      (mod && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
      (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(key));
    const isSaveOrPrint = mod && ['s', 'p', 'u'].includes(key);
    const isBlockedEdit = mod && !isEditable(e.target) && ['c', 'x', 'a'].includes(key);
    if (isDevTools || isSaveOrPrint || isBlockedEdit) {
      e.preventDefault();
      e.stopPropagation();
      onBlocked?.(
        isDevTools
          ? 'Developer Tools shortcut blocked during the examination.'
          : 'Keyboard shortcut blocked during the examination.',
      );
    }
  };

  document.addEventListener('contextmenu', onContext, true);
  document.addEventListener('copy', onCopyCut, true);
  document.addEventListener('cut', onCopyCut, true);
  window.addEventListener('keydown', onKey, true);

  return () => {
    document.removeEventListener('contextmenu', onContext, true);
    document.removeEventListener('copy', onCopyCut, true);
    document.removeEventListener('cut', onCopyCut, true);
    window.removeEventListener('keydown', onKey, true);
  };
}

/* --- Drag-and-Drop File Upload Helper (ported from FileUp) --- */
export function bindDropZone(zoneEl, inputEl, { acceptExtensions = [], onLoaded, onError } = {}) {
  if (!zoneEl) return;
  const processFile = async (file) => {
    if (!file) return;
    if (acceptExtensions.length > 0) {
      const lower = file.name.toLowerCase();
      if (!acceptExtensions.some((ext) => lower.endsWith(ext.toLowerCase()))) {
        onError?.(`Unsupported file type "${file.name}". Expected: ${acceptExtensions.join(', ')}`);
        return;
      }
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        onError?.(`File "${file.name}" is empty.`);
        return;
      }
      onLoaded?.(text, file);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : `Failed to read "${file.name}".`);
    }
  };

  if (inputEl) {
    inputEl.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) void processFile(file);
    });
  }
  zoneEl.addEventListener('dragenter', (e) => {
    e.preventDefault();
    zoneEl.classList.add('is-dragover');
  });
  zoneEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    zoneEl.classList.add('is-dragover');
  });
  zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('is-dragover'));
  zoneEl.addEventListener('drop', (e) => {
    e.preventDefault();
    zoneEl.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) void processFile(file);
  });
}

/* --- Fullscreen Helper --- */
export async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
      return true;
    }
    await document.exitFullscreen?.();
    return false;
  } catch {
    return Boolean(document.fullscreenElement);
  }
}

/* --- Offline .txt Receipt Downloader --- */
export function downloadReceiptTxt(
  r,
  {
    sneakUsed = null,
    sneakMax = 3,
    submitReason = 'MANUAL',
    device = '',
    contactEmail = '',
    network = null,
    sneakLog = [],
  } = {},
) {
  const cats = Object.entries(r.categoryBreakdown || {})
    .map(([cat, s]) => `  - ${cat}: ${s.correct} / ${s.total}`)
    .join('\n');
  const logLines = sneakLog.length
    ? ['Sneak-Out Log:', ...sneakLog.map((entry) => `  - ${formatSneakLogEntry(entry)}`)]
    : [];
  const lines = [
    `${CONFIG.INSTITUTION_NAME.toUpperCase()} — EXAM SUBMISSION RECEIPT`,
    `Engineered by ${CONFIG.DEVELOPED_BY}`,
    `==================================================================`,
    `Receipt ID: ${r.submissionId || '—'}`,
    `Test: ${r.testTitle || r.testId || 'Examination'}`,
    `Student: ${r.studentName || ''} (Roll: ${r.rollNumber || ''})`,
    contactEmail ? `Verified Contact Email: ${contactEmail}` : '',
    `Submitted: ${r.submittedAt || new Date().toISOString()}`,
    `Score: ${r.score} / ${r.totalMarks} (${Number(r.percentage || 0).toFixed(1)}%)`,
    `Correct: ${r.correctCount} | Incorrect: ${r.incorrectCount} | Unanswered: ${r.unansweredCount}`,
    `Sneak-Outs: ${sneakUsed != null ? `${sneakUsed} / ${sneakMax}` : '—'} | Submitted Via: ${submitReason}`,
    device ? `Device: ${device}` : '',
    network?.ip && !network.ip.startsWith('Offline') && !network.ip.startsWith('Unavailable')
      ? `Network: ${network.ip} · ${network.location} · ${network.isp}`
      : '',
    cats ? `Category Summary:\n${cats}` : '',
    ...logLines,
    '',
    'For exam security, individual question answers and answer keys are withheld.',
  ].filter((line) => line !== '');

  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `receipt_${String(r.rollNumber || 'student').replace(/[^A-Za-z0-9_-]/g, '')}_${String(r.testId || 'exam').replace(/[^A-Za-z0-9_-]/g, '')}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* --- Local Integrity Store & Attempt Lock --- */
function readMap(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeMap(key, map) {
  try {
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore quota
  }
}

export function recordLocalIntegrity(entry) {
  if (!entry) return;
  const map = readMap(INTEGRITY_KEY);
  const compact = {
    submissionId: entry.submissionId || '',
    rollNumber: entry.rollNumber || '',
    testId: entry.testId || '',
    sneakOuts: Number(entry.sneakOuts) || 0,
    maxSneakOuts: Number(entry.maxSneakOuts) || CONFIG.MAX_SNEAK_OUTS,
    sneakLog: Array.isArray(entry.sneakLog) ? entry.sneakLog.slice(-20) : [],
    autoSubmitReason: entry.autoSubmitReason || 'MANUAL',
    device: entry.device || '',
    contactEmail: entry.contactEmail || '',
    googleDisplayName: entry.googleDisplayName || '',
    diagnostics: entry.diagnostics && typeof entry.diagnostics === 'object' ? entry.diagnostics : null,
    network: entry.network && typeof entry.network === 'object' ? entry.network : null,
    recordedAt: new Date().toISOString(),
  };
  if (compact.submissionId) map[compact.submissionId] = compact;
  if (compact.rollNumber && compact.testId) {
    map[`${compact.rollNumber.toLowerCase()}::${compact.testId}`] = compact;
  }
  const keys = Object.keys(map);
  if (keys.length > 240) {
    keys.slice(0, keys.length - 240).forEach((k) => delete map[k]);
  }
  writeMap(INTEGRITY_KEY, map);
}

export function getLocalIntegrity(submissionId, rollNumber, testId) {
  const map = readMap(INTEGRITY_KEY);
  if (submissionId && map[submissionId]) return map[submissionId];
  if (rollNumber && testId) {
    const fallback = map[`${String(rollNumber).toLowerCase()}::${testId}`];
    if (fallback) return fallback;
  }
  return null;
}

export function lockLocalAttempt(scheduleId, rollNumber) {
  if (!scheduleId || !rollNumber) return;
  const map = readMap(LOCK_KEY);
  map[`${String(rollNumber).toLowerCase()}::${scheduleId}`] = new Date().toISOString();
  writeMap(LOCK_KEY, map);
}

export function isLocalAttemptLocked(scheduleId, rollNumber) {
  if (!scheduleId || !rollNumber) return false;
  const map = readMap(LOCK_KEY);
  return Boolean(map[`${String(rollNumber).toLowerCase()}::${scheduleId}`]);
}

export function clearLocalAttemptLocksForRoll(rollNumber) {
  if (!rollNumber) return 0;
  const prefix = `${String(rollNumber).toLowerCase()}::`;
  const map = readMap(LOCK_KEY);
  let removed = 0;
  Object.keys(map).forEach((k) => {
    if (k.startsWith(prefix)) {
      delete map[k];
      removed += 1;
    }
  });
  writeMap(LOCK_KEY, map);
  return removed;
}

export function clearAllLocalAttemptLocks() {
  const map = readMap(LOCK_KEY);
  const count = Object.keys(map).length;
  try {
    window.localStorage.removeItem(LOCK_KEY);
  } catch {
    // ignore
  }
  return count;
}

export function deleteLocalIntegrity(submissionId, rollNumber, testId) {
  const map = readMap(INTEGRITY_KEY);
  let removed = false;
  if (submissionId && map[submissionId]) {
    delete map[submissionId];
    removed = true;
  }
  if (rollNumber && testId) {
    const key = `${String(rollNumber).toLowerCase()}::${testId}`;
    if (map[key]) {
      delete map[key];
      removed = true;
    }
  }
  if (removed) writeMap(INTEGRITY_KEY, map);
  return removed;
}

export function clearAllLocalIntegrity() {
  const map = readMap(INTEGRITY_KEY);
  const count = Object.keys(map).length;
  try {
    window.localStorage.removeItem(INTEGRITY_KEY);
  } catch {
    // ignore
  }
  return count;
}

/* --- Verified Contact Email Local Map (same-browser fallback for Code.gs v1.2.0) --- */
export function saveUserContactEmail(role, identifier, email, displayName = '') {
  if (!identifier || !email) return;
  const map = readMap(CONTACT_EMAIL_KEY);
  const key = `${String(role || 'USER').toUpperCase()}::${String(identifier).trim().toLowerCase()}`;
  map[key] = {
    email: String(email).trim().toLowerCase(),
    displayName: String(displayName || '').trim(),
    verifiedAt: new Date().toISOString(),
  };
  writeMap(CONTACT_EMAIL_KEY, map);
}

export function getUserContactEmail(role, identifier) {
  if (!identifier) return null;
  const map = readMap(CONTACT_EMAIL_KEY);
  const key = `${String(role || 'USER').toUpperCase()}::${String(identifier).trim().toLowerCase()}`;
  return map[key] || null;
}

/* --- Question-by-Question Review Builder --- */
function normFill(val) {
  return String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildReviewItems(questions, answerKey, answersObj) {
  return (questions || []).map((q) => {
    const rawChosen = answersObj?.[q.number];
    const chosen = typeof rawChosen === 'string' ? rawChosen.trim() : '';
    const expected = String(answerKey?.[q.number] ?? '').trim();
    const isFillUp = q.type === 'fillup' || Object.keys(q.options || {}).length === 0;
    let status = 'unanswered';
    if (chosen) {
      if (isFillUp) {
        const ok = expected.split('|').map(normFill).filter(Boolean).includes(normFill(chosen));
        status = ok ? 'correct' : 'incorrect';
      } else {
        status = chosen.toLowerCase() === expected.toLowerCase() ? 'correct' : 'incorrect';
      }
    }
    const fmtAns = (val) => {
      if (!val) return '';
      if (isFillUp) return val;
      const optText = q.options?.[val.toLowerCase()];
      return optText ? `${val.toUpperCase()}) ${optText}` : val.toUpperCase();
    };
    return {
      number: q.number,
      category: q.category || 'General',
      stem: q.stem,
      status,
      chosenLabel: fmtAns(chosen),
      expectedLabel: isFillUp ? expected.split('|').join(' / ') : fmtAns(expected),
    };
  });
}
