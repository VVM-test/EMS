/**
 * Client-side VVM-test/english feature suite (works with zero Code.gs changes):
 * Theme toggle, Web Audio sound FX, device summary, shortcut blocker,
 * local attempt lock, local integrity store (sneak-out log), and review builder.
 */

const THEME_KEY = 'vvm_lms_theme_v1';
const SOUND_KEY = 'vvm_lms_sound_v1';
const INTEGRITY_KEY = 'vvm_lms_integrity_v1';
const LOCK_KEY = 'vvm_lms_attempt_locks_v1';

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

/* --- Sound FX (Web Audio API, no external files) --- */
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
  if (next) playTone(560, 0.06, 'sine', 0.05);
  return next;
}

function playTone(freq, durationSec, type = 'sine', gainVal = 0.05) {
  if (!isSoundEnabled()) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + durationSec);
  } catch {
    // ignore audio restrictions
  }
}

export function playClick() {
  playTone(520, 0.045, 'triangle', 0.035);
}

export function playWarn() {
  playTone(320, 0.14, 'square', 0.045);
  window.setTimeout(() => playTone(240, 0.18, 'square', 0.045), 160);
}

export function playSuccess() {
  playTone(523, 0.09, 'sine', 0.05);
  window.setTimeout(() => playTone(659, 0.11, 'sine', 0.05), 100);
  window.setTimeout(() => playTone(784, 0.18, 'sine', 0.05), 210);
}

/* --- Device Summary (non-invasive) --- */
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
      e.key === 'F12' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(key));
    const isBlockedCombo =
      mod && !isEditable(e.target) && ['c', 'x', 'u', 's', 'p', 'a'].includes(key);
    if (isDevTools || isBlockedCombo) {
      e.preventDefault();
      e.stopPropagation();
      onBlocked?.('Keyboard shortcut blocked during the examination.');
    }
  };

  document.addEventListener('contextmenu', onContext);
  document.addEventListener('copy', onCopyCut);
  document.addEventListener('cut', onCopyCut);
  window.addEventListener('keydown', onKey, true);

  return () => {
    document.removeEventListener('contextmenu', onContext);
    document.removeEventListener('copy', onCopyCut);
    document.removeEventListener('cut', onCopyCut);
    window.removeEventListener('keydown', onKey, true);
  };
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

/* --- Local Integrity Store & Attempt Lock (zero Code.gs changes required) --- */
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
    maxSneakOuts: Number(entry.maxSneakOuts) || 3,
    sneakLog: Array.isArray(entry.sneakLog) ? entry.sneakLog.slice(-20) : [],
    autoSubmitReason: entry.autoSubmitReason || 'MANUAL',
    device: entry.device || '',
    recordedAt: new Date().toISOString(),
  };
  if (compact.submissionId) map[compact.submissionId] = compact;
  if (compact.rollNumber && compact.testId) {
    map[`${compact.rollNumber.toLowerCase()}::${compact.testId}`] = compact;
  }
  // Cap store size to ~120 entries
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
