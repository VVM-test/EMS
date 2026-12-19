/**
 * Student Linked Gmail Directory (max 6 Gmail accounts per student)
 * + AES-256-GCM encrypted Cookie Credential Vault for one-tap Google Sign-In.
 *
 * How it works with Code.gs v1.2.0 (zero backend edits):
 * - Each student roll number can link up to CONFIG.MAX_LINKED_EMAILS (6) Gmail IDs.
 * - Both student and admin actions share the same browser-local directory
 *   (and each linked Gmail gets its own small encrypted cookie when saved).
 * - Saved passwords are NOT stored as plaintext: each copy is encrypted with
 *   AES-256-GCM using a PBKDF2 key derived from that Gmail's verified Firebase
 *   UID + email address, and stored in its own SameSite=Lax cookie.
 */
import { CONFIG, getPortalSettings } from './config.js';
import { getUserContactEmail, saveUserContactEmail } from './extras.js';

const DIR_KEY = 'vvm_lms_email_links_v1';
const COOKIE_PREFIX = 'vvm_gc_';
const META_COOKIE_KEY = 'vvm_email_dir_hint';
const COOKIE_MAX_AGE_SEC = 90 * 24 * 60 * 60; // 90 days

export const MAX_LINKED_EMAILS = CONFIG.MAX_LINKED_EMAILS || 6;

export function getMaxLinkedEmails() {
  return getPortalSettings().maxLinkedEmails || MAX_LINKED_EMAILS;
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizeRoll(rollNumber) {
  return String(rollNumber || '').trim().toUpperCase();
}

export function isValidGmailAddress(email) {
  const e = normalizeEmail(email);
  return /^[^\s@]+@(gmail\.com|googlemail\.com|[^\s@]+\.[^\s@]+)$/.test(e);
}

function readDirectory() {
  try {
    const raw = window.localStorage.getItem(DIR_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDirectory(dir) {
  try {
    window.localStorage.setItem(DIR_KEY, JSON.stringify(dir));
  } catch {
    // ignore quota errors
  }
}

/* --- Base64 & Hashing Helpers --- */
function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return window.btoa(bin);
}

function base64ToBytes(b64) {
  const bin = window.atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(str) {
  const data = new TextEncoder().encode(String(str));
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function emailCookieName(email) {
  const hex = await sha256Hex(`vvm-cookie:${normalizeEmail(email)}`);
  return `${COOKIE_PREFIX}${hex.slice(0, 14)}`;
}

/* --- Cookie Primitives --- */
function setCookie(name, value, maxAgeSec = COOKIE_MAX_AGE_SEC) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSec}; SameSite=Lax${secure}`;
}

function getCookie(name) {
  const target = `${encodeURIComponent(name)}=`;
  const parts = String(document.cookie || '').split(';');
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i].trim();
    if (part.startsWith(target)) {
      return decodeURIComponent(part.slice(target.length));
    }
  }
  return null;
}

function deleteCookie(name) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${encodeURIComponent(name)}=; path=/; max-age=0; SameSite=Lax${secure}`;
}

function listAllVaultCookieNames() {
  const parts = String(document.cookie || '').split(';');
  const names = [];
  for (let i = 0; i < parts.length; i += 1) {
    const eq = parts[i].indexOf('=');
    if (eq === -1) continue;
    const rawName = decodeURIComponent(parts[i].slice(0, eq).trim());
    if (rawName.startsWith(COOKIE_PREFIX)) names.push(rawName);
  }
  return names;
}

/* --- AES-256-GCM Credential Encryption (bound to verified Google email + UID) --- */
async function deriveAesKey(email, uid, saltBytes) {
  const secret = new TextEncoder().encode(`${normalizeEmail(email)}::${String(uid || '')}`);
  const baseKey = await window.crypto.subtle.importKey('raw', secret, 'PBKDF2', false, ['deriveKey']);
  return window.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Encrypts { rollNumber, password } using the verified Google account's UID + email
 * and stores the compact ciphertext inside a per-email browser cookie.
 */
export async function savePasswordCookieForEmail({ email, uid, rollNumber, password }) {
  const normEmail = normalizeEmail(email);
  const normRoll = normalizeRoll(rollNumber);
  if (!normEmail || !uid || !normRoll || !password) return false;
  if (!window.crypto?.subtle) return false;

  try {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(normEmail, uid, salt);
    const plaintext = new TextEncoder().encode(JSON.stringify({ rollNumber: normRoll, password }));
    const cipherBuf = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
    const payload = JSON.stringify({
      v: 1,
      s: bytesToBase64(salt),
      i: bytesToBase64(iv),
      c: bytesToBase64(new Uint8Array(cipherBuf)),
    });
    const cookieName = await emailCookieName(normEmail);
    setCookie(cookieName, payload);
    setCookie(META_COOKIE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * Decrypts saved { rollNumber, password } from the browser cookie using the
 * verified Google email + UID returned by signInWithPopup().
 */
export async function loadPasswordCookieForEmail({ email, uid }) {
  const normEmail = normalizeEmail(email);
  if (!normEmail || !uid || !window.crypto?.subtle) return null;

  try {
    const cookieName = await emailCookieName(normEmail);
    const raw = getCookie(cookieName);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.v !== 1 || !parsed.s || !parsed.i || !parsed.c) return null;

    const salt = base64ToBytes(parsed.s);
    const iv = base64ToBytes(parsed.i);
    const ciphertext = base64ToBytes(parsed.c);
    const key = await deriveAesKey(normEmail, uid, salt);
    const plainBuf = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const data = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!data?.rollNumber || !data?.password) return null;
    return { rollNumber: normalizeRoll(data.rollNumber), password: String(data.password) };
  } catch {
    return null;
  }
}

export async function hasPasswordCookieForEmail(email) {
  const normEmail = normalizeEmail(email);
  if (!normEmail || !window.crypto?.subtle) return false;
  try {
    const cookieName = await emailCookieName(normEmail);
    return Boolean(getCookie(cookieName));
  } catch {
    return false;
  }
}

export async function removePasswordCookieForEmail(email) {
  const normEmail = normalizeEmail(email);
  if (!normEmail || !window.crypto?.subtle) return;
  try {
    const cookieName = await emailCookieName(normEmail);
    deleteCookie(cookieName);
  } catch {
    // ignore
  }
}

export async function clearAllPasswordCookiesForStudent(rollNumber) {
  const emails = getLinkedEmails(rollNumber);
  await Promise.all(emails.map((entry) => removePasswordCookieForEmail(entry.email)));
}

export function clearAllPasswordCookiesOnDevice() {
  listAllVaultCookieNames().forEach((name) => deleteCookie(name));
  deleteCookie(META_COOKIE_KEY);
}

/* --- Linked Email List Directory (max 6 emails per student) --- */
export function getLinkedEmails(rollNumber) {
  const roll = normalizeRoll(rollNumber);
  if (!roll) return [];
  const dir = readDirectory();
  const list = Array.isArray(dir[roll]) ? dir[roll] : [];
  // Merge legacy single contact email recorded prior to multi-email support
  const legacy = getUserContactEmail('STUDENT', roll);
  if (legacy?.email && !list.some((e) => normalizeEmail(e.email) === normalizeEmail(legacy.email))) {
    return [
      {
        email: normalizeEmail(legacy.email),
        displayName: legacy.displayName || '',
        addedAt: legacy.verifiedAt || new Date().toISOString(),
        addedBy: 'google_signin',
        verified: true,
      },
      ...list,
    ].slice(0, getMaxLinkedEmails());
  }
  return list;
}

export function findRollByLinkedEmail(email) {
  const target = normalizeEmail(email);
  if (!target) return null;
  const dir = readDirectory();
  for (const [roll, list] of Object.entries(dir)) {
    if (Array.isArray(list) && list.some((e) => normalizeEmail(e.email) === target)) {
      return roll;
    }
  }
  return null;
}

export function getEmailLimitStatus(rollNumber) {
  const max = getMaxLinkedEmails();
  const list = getLinkedEmails(rollNumber);
  return {
    count: list.length,
    max,
    remaining: Math.max(0, max - list.length),
    full: list.length >= max,
  };
}

/**
 * Links an email address to a student's roll number.
 * Enforces:
 * 1. Maximum 6 emails per student (configurable via CONFIG.MAX_LINKED_EMAILS)
 * 2. One Gmail cannot belong to two different students in the directory
 */
export function linkEmailToStudent(
  rollNumber,
  email,
  { displayName = '', addedBy = 'student', verified = false } = {},
) {
  const roll = normalizeRoll(rollNumber);
  const normEmail = normalizeEmail(email);

  if (!roll) return { ok: false, error: 'Missing student roll number.' };
  if (!isValidGmailAddress(normEmail)) {
    return { ok: false, error: 'Please enter a valid email address (e.g. student@gmail.com).' };
  }

  const existingOwner = findRollByLinkedEmail(normEmail);
  if (existingOwner && existingOwner !== roll) {
    return {
      ok: false,
      error: `This email (${normEmail}) is already linked to Roll ${existingOwner}. Remove it from that account first.`,
    };
  }

  const dir = readDirectory();
  const current = getLinkedEmails(roll);
  const existingIdx = current.findIndex((e) => normalizeEmail(e.email) === normEmail);

  if (existingIdx !== -1) {
    const updated = [...current];
    updated[existingIdx] = {
      ...updated[existingIdx],
      displayName: displayName || updated[existingIdx].displayName || '',
      verified: verified || updated[existingIdx].verified,
      lastUsedAt: new Date().toISOString(),
    };
    dir[roll] = updated;
    writeDirectory(dir);
    saveUserContactEmail('STUDENT', roll, normEmail, updated[existingIdx].displayName);
    return { ok: true, alreadyLinked: true, emails: updated };
  }

  const max = getMaxLinkedEmails();
  if (current.length >= max) {
    return {
      ok: false,
      error: `Maximum of ${max} Gmail accounts allowed per student. Remove one before adding another.`,
    };
  }

  const entry = {
    email: normEmail,
    displayName: String(displayName || '').trim(),
    addedAt: new Date().toISOString(),
    lastUsedAt: verified ? new Date().toISOString() : null,
    addedBy,
    verified: Boolean(verified),
  };
  const next = [...current, entry];
  dir[roll] = next;
  writeDirectory(dir);
  saveUserContactEmail('STUDENT', roll, normEmail, entry.displayName);
  return { ok: true, alreadyLinked: false, emails: next };
}

export async function unlinkEmailFromStudent(rollNumber, email) {
  const roll = normalizeRoll(rollNumber);
  const normEmail = normalizeEmail(email);
  if (!roll || !normEmail) return { ok: false, error: 'Missing roll number or email.' };

  const dir = readDirectory();
  const current = getLinkedEmails(roll);
  const next = current.filter((e) => normalizeEmail(e.email) !== normEmail);
  dir[roll] = next;
  writeDirectory(dir);

  await removePasswordCookieForEmail(normEmail);
  return { ok: true, emails: next };
}

/**
 * Returns true if any linked email for this student currently has an encrypted
 * password cookie stored on this browser.
 */
export async function countSavedCookiesForStudent(rollNumber) {
  const list = getLinkedEmails(rollNumber);
  if (!list.length) return 0;
  const flags = await Promise.all(list.map((e) => hasPasswordCookieForEmail(e.email)));
  return flags.filter(Boolean).length;
}

/* --- Global Directory Management (Admin / Super Admin) --- */
export function listAllLinkedEmails() {
  const dir = readDirectory();
  const rows = [];
  for (const [rollNumber, list] of Object.entries(dir)) {
    if (!Array.isArray(list)) continue;
    list.forEach((entry) => {
      if (entry?.email) {
        rows.push({
          rollNumber,
          email: normalizeEmail(entry.email),
          displayName: entry.displayName || '',
          addedBy: entry.addedBy || 'student',
          verified: Boolean(entry.verified),
          addedAt: entry.addedAt || '',
          lastUsedAt: entry.lastUsedAt || '',
        });
      }
    });
  }
  rows.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber) || a.email.localeCompare(b.email));
  return rows;
}

export function bulkImportEmailsCsv(csvText, addedBy = 'admin_csv') {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const results = [];
  lines.forEach((line, idx) => {
    const parts = line.split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
    if (idx === 0 && /^roll/i.test(parts[0]) && /email|gmail/i.test(parts[1] || '')) return;
    const roll = parts[0] || '';
    const email = parts[1] || '';
    if (!roll || !email) {
      results.push({ row: idx + 1, roll, email, ok: false, error: 'Missing rollNumber or email.' });
      return;
    }
    const res = linkEmailToStudent(roll, email, { addedBy, verified: false });
    results.push({ row: idx + 1, roll: normalizeRoll(roll), email: normalizeEmail(email), ...res });
  });
  return results;
}

export function exportEmailDirectoryJson() {
  const dir = readDirectory();
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      maxLinkedEmails: getMaxLinkedEmails(),
      directory: dir,
    },
    null,
    2,
  );
}

export function importEmailDirectoryJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(String(jsonText || ''));
  } catch {
    return { ok: false, error: 'Invalid JSON file.' };
  }
  const source = parsed?.directory && typeof parsed.directory === 'object' ? parsed.directory : parsed;
  if (!source || typeof source !== 'object') {
    return { ok: false, error: 'JSON does not contain an email directory map.' };
  }
  let added = 0;
  let skipped = 0;
  for (const [roll, list] of Object.entries(source)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const email = typeof item === 'string' ? item : item?.email;
      if (!email) continue;
      const res = linkEmailToStudent(roll, email, {
        displayName: typeof item === 'object' ? item.displayName || '' : '',
        addedBy: typeof item === 'object' ? item.addedBy || 'import' : 'import',
        verified: typeof item === 'object' ? Boolean(item.verified) : false,
      });
      if (res.ok && !res.alreadyLinked) added += 1;
      else skipped += 1;
    }
  }
  return { ok: true, added, skipped };
}
