/**
 * Firebase Auth & Firestore Account Database Layer
 * Moves authentication, account profiles, linked Gmail directory, session epochs,
 * portal auth policies, and auth audit logs to Firebase Auth + Cloud Firestore.
 */
import {
  applyServerPortalSettings,
  CONFIG,
  DEFAULT_PORTAL_SETTINGS,
  getPortalSettings,
} from './config.js';
import {
  auth,
  db,
  firebaseAuthApi,
  firestoreApi,
  getProvisionerAuth,
  handleFirestoreError,
  OperationType,
} from './firebase.js';
import {
  findRollByLinkedEmail,
  getLinkedEmails,
  linkEmailToStudent,
  loadPasswordCookieForEmail,
} from './email-links.js';
import { BOOTSTRAP_SUPER_ADMIN_EMAILS } from './firebase-config.js';
import { gasCall } from './gas-client.js';
import { signInWithGooglePrimary, signOutFirebase } from './google-auth.js';

const {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  serverTimestamp,
} = firestoreApi;

const COLLECTIONS = Object.freeze({
  USERS: 'users',
  STUDENTS: 'students',
  ADMINS: 'admins',
  EMAIL_LINKS: 'email_links',
  PORTAL_SETTINGS: 'portal_settings',
  AUTH_AUDIT: 'auth_audit_logs',
});

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizeRoll(rollNumber) {
  return String(rollNumber || '').trim().toUpperCase();
}

export function normalizeUsername(username) {
  return String(username || '').trim().toLowerCase();
}

export function isValidEmail(email) {
  const e = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 160;
}

export function isBootstrapSuperAdminEmail(email) {
  const norm = normalizeEmail(email);
  return Boolean(norm && BOOTSTRAP_SUPER_ADMIN_EMAILS.includes(norm));
}

export function studentSyntheticAuthEmail(rollNumber) {
  const clean = normalizeRoll(rollNumber).toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `${clean || 'student'}@student.vvm-lms.local`;
}

export function adminSyntheticAuthEmail(username) {
  const clean = normalizeUsername(username).replace(/[^a-z0-9._-]/g, '');
  return `${clean || 'admin'}@admin.vvm-lms.local`;
}

export async function sha256Hex(str) {
  const data = new TextEncoder().encode(String(str));
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeShortId(prefix) {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `${prefix}-${raw.slice(0, 10).toUpperCase()}`;
}

function generateTempPassword(len = 10) {
  const alpha = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += alpha.charAt(bytes[i] % alpha.length);
  }
  return out;
}

function toIsoString(val) {
  if (!val) return null;
  if (typeof val === 'string') return val;
  if (typeof val.toDate === 'function') return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  return null;
}

function buildEmailIndex(linked) {
  return Array.from(
    new Set(
      (Array.isArray(linked) ? linked : [])
        .map((e) => normalizeEmail(typeof e === 'string' ? e : e?.email))
        .filter(Boolean),
    ),
  ).slice(0, 10);
}

function mapStudentDoc(snap) {
  if (!snap || !snap.exists()) return null;
  const d = snap.data() || {};
  const linked = Array.isArray(d.linkedEmails)
    ? d.linkedEmails.map((e) => ({
        email: normalizeEmail(typeof e === 'string' ? e : e?.email),
        displayName: (typeof e === 'object' && e?.displayName) || '',
        verified: Boolean(typeof e === 'object' && e?.verified),
        addedBy: (typeof e === 'object' && e?.addedBy) || 'student',
        addedAt: (typeof e === 'object' && e?.addedAt) || '',
        lastUsedAt: (typeof e === 'object' && e?.lastUsedAt) || '',
      }))
    : [];
  const primary = normalizeEmail(d.contactEmail || linked[0]?.email || '');
  return {
    studentId: d.studentId || snap.id,
    rollNumber: normalizeRoll(d.rollNumber || ''),
    name: String(d.name || ''),
    active: d.active !== false,
    contactEmail: primary,
    linkedEmails: linked,
    authEmail: normalizeEmail(d.authEmail || ''),
    uid: d.uid || null,
    sessionEpoch: Number(d.sessionEpoch) || 0,
    createdAt: toIsoString(d.createdAt),
    updatedAt: toIsoString(d.updatedAt),
    lastLoginAt: toIsoString(d.lastLoginAt),
    createdBy: d.createdBy || '',
    meta: d.meta || null,
  };
}

function mapAdminDoc(snap) {
  if (!snap || !snap.exists()) return null;
  const d = snap.data() || {};
  return {
    adminId: d.adminId || snap.id,
    username: normalizeUsername(d.username || ''),
    displayName: String(d.displayName || d.username || ''),
    role: d.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
    active: d.active !== false,
    contactEmail: normalizeEmail(d.contactEmail || ''),
    authEmail: normalizeEmail(d.authEmail || ''),
    uid: d.uid || null,
    sessionEpoch: Number(d.sessionEpoch) || 0,
    createdAt: toIsoString(d.createdAt),
    updatedAt: toIsoString(d.updatedAt),
    lastLoginAt: toIsoString(d.lastLoginAt),
    createdBy: d.createdBy || '',
  };
}

/* -------------------------------------------------------------------------- */
/*  Auth Audit Logging (Firestore)                                            */
/* -------------------------------------------------------------------------- */

export async function recordAuthAudit(actor, action, target, outcome = 'OK', detail = '') {
  const uid = auth.currentUser?.uid || actor?.uid || '';
  if (!uid) return;
  const id = `AUD_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `${COLLECTIONS.AUTH_AUDIT}/${id}`;
  try {
    await setDoc(doc(db, COLLECTIONS.AUTH_AUDIT, id), {
      timestamp: serverTimestamp(),
      timestampIso: new Date().toISOString(),
      actorType: String(actor?.type || 'USER').slice(0, 24),
      actorId: String(actor?.id || uid).slice(0, 80),
      actorUid: String(uid).slice(0, 128),
      actorEmail: normalizeEmail(actor?.email || auth.currentUser?.email || '').slice(0, 160),
      action: String(action || 'auth.event').slice(0, 80),
      target: String(target || '').slice(0, 120),
      outcome: String(outcome || 'OK').slice(0, 24),
      detail: String(detail || '').slice(0, 300),
    });
  } catch {
    // Audit logging should never block primary auth flows if rules deny non-admin writes
  }
}

export async function listAuthAuditLogs({ limitCount = 100, onlyOwn = false, actorUid = null } = {}) {
  const maxRows = Math.min(500, Math.max(1, Number(limitCount) || 100));
  const path = COLLECTIONS.AUTH_AUDIT;
  try {
    const colRef = collection(db, path);
    const q = onlyOwn && actorUid
      ? query(colRef, where('actorUid', '==', actorUid), orderBy('timestamp', 'desc'), limit(maxRows))
      : query(colRef, orderBy('timestamp', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        timestamp: data.timestampIso || toIsoString(data.timestamp) || '',
        actorType: data.actorType || 'FIREBASE',
        actorId: data.actorId || data.actorEmail || data.actorUid || '',
        action: data.action || '',
        target: data.target || '',
        outcome: data.outcome || 'OK',
        detail: data.detail || '',
      };
    });
  } catch (err) {
    // Fallback without orderBy index if composite index isn't built yet
    try {
      const colRef = collection(db, path);
      const q = onlyOwn && actorUid
        ? query(colRef, where('actorUid', '==', actorUid), limit(maxRows))
        : query(colRef, limit(maxRows));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => {
          const data = d.data() || {};
          return {
            id: d.id,
            timestamp: data.timestampIso || toIsoString(data.timestamp) || '',
            actorType: data.actorType || 'FIREBASE',
            actorId: data.actorId || data.actorEmail || data.actorUid || '',
            action: data.action || '',
            target: data.target || '',
            outcome: data.outcome || 'OK',
            detail: data.detail || '',
          };
        })
        .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, path);
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Firebase Free-Tier Quota Shield & Drive Storage Offloader                 */
/* -------------------------------------------------------------------------- */

const FS_CACHE = new Map();
const QUOTA_STATS = {
  readsPrevented: 0,
  readsExecuted: 0,
  writesExecuted: 0,
  lastOffloadToDrive: null,
};

function getCached(key, ttlMs = 60000) {
  const hit = FS_CACHE.get(key);
  if (hit && Date.now() - hit.timestamp < ttlMs) {
    QUOTA_STATS.readsPrevented += (hit.estimatedDocs || 1);
    return hit.data;
  }
  return null;
}

function setCached(key, data, estimatedDocs = 1) {
  FS_CACHE.set(key, { data, timestamp: Date.now(), estimatedDocs });
}

export function invalidateFirestoreCache(prefix = '') {
  if (!prefix) {
    FS_CACHE.clear();
    return;
  }
  for (const k of FS_CACHE.keys()) {
    if (k.startsWith(prefix)) FS_CACHE.delete(k);
  }
}

export function getFirestoreFreeTierMetrics() {
  return {
    ...QUOTA_STATS,
    cachedKeysCount: FS_CACHE.size,
    dailyReadLimit: 50000,
    dailyWriteLimit: 20000,
    maxStorageBytes: 1024 * 1024 * 1024, // 1 GiB
    activeCacheKeys: Array.from(FS_CACHE.keys()),
  };
}

/**
 * Offloads Firestore rosters, linked emails, and system snapshots directly into Google Drive
 * via Google Apps Script (extensions store & safety backups) to stay well within Firebase Free-Tier caps.
 */
export async function offloadFirestoreToDrive({ token, actor = {} }) {
  if (!token) throw new Error('Connect the Apps Script engine first to offload snapshots to Google Drive.');
  const [admins, students, emailLinks, settings] = await Promise.all([
    listAdminAccounts(true),
    listStudentsFromFirestore({ pageSize: 1000 }, true),
    listAllEmailLinksFromFirestore({}, true),
    loadPortalSettingsFromFirestore(true),
  ]);

  const archivePayload = {
    source: 'Firestore Spark Tier Archive',
    archivedAt: new Date().toISOString(),
    actor: actor.id || actor.uid || 'admin',
    summary: {
      adminsCount: admins.length,
      studentsCount: students.total,
      emailsCount: emailLinks.length,
    },
    data: {
      admins,
      students: students.items,
      emailLinks,
      settings: settings.settings,
    },
  };

  const [extRes, bkpRes] = await Promise.all([
    gasCall('admin/extensions', { op: 'set', key: 'firestore_drive_offload', data: archivePayload }, { token }).catch(() => null),
    gasCall('admin/backups', { op: 'create', kind: 'full' }, { token }).catch(() => null),
  ]);

  QUOTA_STATS.lastOffloadToDrive = new Date().toISOString();
  void recordAuthAudit(
    actor,
    'storage.offloadToDrive',
    'Google Drive',
    'OK',
    `Offloaded ${students.total} students & ${admins.length} admins to Drive`,
  );
  return {
    ok: true,
    archivedAt: archivePayload.archivedAt,
    backupId: bkpRes?.data?.backupId || 'DRIVE-EXT-SNAPSHOT',
    size: JSON.stringify(archivePayload).length,
    summary: archivePayload.summary,
  };
}

/* -------------------------------------------------------------------------- */
/*  Portal Settings (Firestore)                                               */
/* -------------------------------------------------------------------------- */

export async function loadPortalSettingsFromFirestore(forceRefresh = false) {
  const cacheKey = 'portal_settings:global';
  if (!forceRefresh) {
    const cached = getCached(cacheKey, 120000);
    if (cached) return cached;
  }
  const path = `${COLLECTIONS.PORTAL_SETTINGS}/global`;
  try {
    QUOTA_STATS.readsExecuted += 1;
    const snap = await getDoc(doc(db, COLLECTIONS.PORTAL_SETTINGS, 'global'));
    if (!snap.exists()) {
      const res = { exists: false, changed: false, settings: getPortalSettings() };
      setCached(cacheKey, res, 1);
      return res;
    }
    const data = snap.data() || {};
    const changed = applyServerPortalSettings(data);
    const res = { exists: true, changed, settings: getPortalSettings() };
    setCached(cacheKey, res, 1);
    return res;
  } catch {
    return { exists: false, changed: false, settings: getPortalSettings() };
  }
}

export async function savePortalSettingsToFirestore(settings, actor = {}) {
  const path = `${COLLECTIONS.PORTAL_SETTINGS}/global`;
  const payload = {
    appName: String(settings.appName || DEFAULT_PORTAL_SETTINGS.appName).slice(0, 100),
    institutionName: String(settings.institutionName || DEFAULT_PORTAL_SETTINGS.institutionName).slice(0, 140),
    institutionShort: String(settings.institutionShort || DEFAULT_PORTAL_SETTINGS.institutionShort).slice(0, 24),
    subtitle: String(settings.subtitle || DEFAULT_PORTAL_SETTINGS.subtitle).slice(0, 140),
    heroTitle: String(settings.heroTitle || DEFAULT_PORTAL_SETTINGS.heroTitle).slice(0, 160),
    heroLead: String(settings.heroLead || DEFAULT_PORTAL_SETTINGS.heroLead).slice(0, 500),
    developedBy: String(settings.developedBy || DEFAULT_PORTAL_SETTINGS.developedBy).slice(0, 140),
    maxSneakOuts: Math.min(20, Math.max(1, Number(settings.maxSneakOuts) || DEFAULT_PORTAL_SETTINGS.maxSneakOuts)),
    maxLinkedEmails: Math.min(10, Math.max(1, Number(settings.maxLinkedEmails) || DEFAULT_PORTAL_SETTINGS.maxLinkedEmails)),
    enforceOsGate: Boolean(settings.enforceOsGate),
    requireGoogleGate: Boolean(settings.requireGoogleGate),
    allowCookieLogin: Boolean(settings.allowCookieLogin),
    shortcutBlocker: Boolean(settings.shortcutBlocker),
    devtoolsHeuristic: Boolean(settings.devtoolsHeuristic),
    strictNoAnswers: Boolean(settings.strictNoAnswers),
    defaultStrategyNote: String(settings.defaultStrategyNote || '').slice(0, 2000),
    updatedAt: serverTimestamp(),
    updatedBy: String(actor?.uid || auth.currentUser?.uid || '').slice(0, 128),
  };
  try {
    QUOTA_STATS.writesExecuted += 1;
    await setDoc(doc(db, COLLECTIONS.PORTAL_SETTINGS, 'global'), payload, { merge: true });
    invalidateFirestoreCache('portal_settings');
    applyServerPortalSettings(payload);
    void recordAuthAudit(actor, 'portal.settings.update', 'global', 'OK', 'Firestore portal_settings synced');
    return getPortalSettings();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function resetPortalSettingsInFirestore(actor = {}) {
  return savePortalSettingsToFirestore({ ...DEFAULT_PORTAL_SETTINGS }, actor);
}

/* -------------------------------------------------------------------------- */
/*  Email Link Helpers (Firestore `email_links` + `students` / `admins`)      */
/* -------------------------------------------------------------------------- */

function isFirestoreUnavailable(err) {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code.includes('not-found') ||
    code.includes('unavailable') ||
    code.includes('failed-precondition') ||
    code.includes('permission-denied') ||
    msg.includes('does not exist')
  );
}

export async function lookupEmailLinkDoc(email) {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  const hash = await sha256Hex(norm);
  const path = `${COLLECTIONS.EMAIL_LINKS}/${hash}`;
  try {
    const snap = await getDoc(doc(db, COLLECTIONS.EMAIL_LINKS, hash));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() };
  } catch (err) {
    if (isFirestoreUnavailable(err)) return null;
    handleFirestoreError(err, OperationType.GET, path);
  }
}

async function writeEmailLinkRecord({ email, ownerType, ownerId, rollNumber = '', username = '', role = 'STUDENT', displayName = '', verified = false, addedBy = 'system', uid = '' }) {
  const norm = normalizeEmail(email);
  const hash = await sha256Hex(norm);
  const path = `${COLLECTIONS.EMAIL_LINKS}/${hash}`;
  try {
    await setDoc(
      doc(db, COLLECTIONS.EMAIL_LINKS, hash),
      {
        email: norm,
        ownerType,
        ownerId,
        rollNumber: rollNumber ? normalizeRoll(rollNumber) : '',
        username: username ? normalizeUsername(username) : '',
        role,
        displayName: String(displayName || '').slice(0, 120),
        verified: Boolean(verified),
        addedBy: String(addedBy || 'system').slice(0, 80),
        uid: String(uid || '').slice(0, 128),
        updatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function deleteEmailLinkRecord(email) {
  const norm = normalizeEmail(email);
  if (!norm) return;
  const hash = await sha256Hex(norm);
  const path = `${COLLECTIONS.EMAIL_LINKS}/${hash}`;
  try {
    await deleteDoc(doc(db, COLLECTIONS.EMAIL_LINKS, hash));
  } catch (err) {
    if (!String(err?.code || '').includes('not-found')) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  User Profile & Session Resolution                                         */
/* -------------------------------------------------------------------------- */

async function upsertUserDoc(uid, fields) {
  const path = `${COLLECTIONS.USERS}/${uid}`;
  try {
    const ref = doc(db, COLLECTIONS.USERS, uid);
    const snap = await getDoc(ref);
    const base = snap.exists() ? {} : { createdAt: serverTimestamp() };
    await setDoc(
      ref,
      {
        ...base,
        uid,
        ...fields,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function ensureBootstrapSuperAdmin(fbUser) {
  const email = normalizeEmail(fbUser?.email);
  if (!isBootstrapSuperAdminEmail(email) || !fbUser?.uid) return null;

  const adminId = 'ADM-SUPER-BOOTSTRAP';
  const adminRef = doc(db, COLLECTIONS.ADMINS, adminId);
  let adminData = null;
  try {
    const snap = await getDoc(adminRef);
    if (snap.exists()) {
      adminData = mapAdminDoc(snap);
    } else {
      const username = email.split('@')[0].replace(/[^a-z0-9._-]/g, '') || 'superadmin';
      const nowIso = new Date().toISOString();
      const record = {
        adminId,
        username,
        displayName: fbUser.displayName || username,
        role: 'SUPER_ADMIN',
        active: true,
        contactEmail: email,
        authEmail: email,
        uid: fbUser.uid,
        sessionEpoch: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        createdBy: 'bootstrap',
      };
      await setDoc(adminRef, record);
      await writeEmailLinkRecord({
        email,
        ownerType: 'ADMIN',
        ownerId: adminId,
        username,
        role: 'SUPER_ADMIN',
        displayName: record.displayName,
        verified: true,
        addedBy: 'bootstrap',
        uid: fbUser.uid,
      });
      await upsertUserDoc(fbUser.uid, {
        email,
        displayName: record.displayName,
        photoURL: fbUser.photoURL || '',
        role: 'SUPER_ADMIN',
        accountType: 'admin',
        accountId: adminId,
        username,
        active: true,
        sessionEpoch: 0,
        authProvider: 'google',
        lastLoginAt: nowIso,
      });
      void recordAuthAudit(
        { type: 'admin', id: adminId, uid: fbUser.uid, email },
        'auth.bootstrap_super_admin',
        email,
        'OK',
        'Bootstrapped Super Admin in Firestore',
      );
      adminData = mapAdminDoc(await getDoc(adminRef));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${COLLECTIONS.ADMINS}/${adminId}`);
  }
  return adminData;
}

/**
 * Exchanges a Firebase ID token for an Apps Script Exam Engine session token (`auth/firebase/exchange`).
 * Silently returns null if the Apps Script deployment has not been updated to v1.4.0+ or the user isn't linked there yet.
 */
export async function exchangeFirebaseTokenForGas(fbUser, preferredMode = '', explicitIdToken = null) {
  try {
    const idToken = explicitIdToken || (fbUser && typeof fbUser.getIdToken === 'function' ? await fbUser.getIdToken() : null);
    if (!idToken) return null;
    const res = await gasCall(
      'auth/firebase/exchange',
      { idToken, ...(preferredMode ? { mode: preferredMode } : {}) },
      { skipAuthHandler: true },
    );
    if (res?.data?.token) {
      return {
        token: res.data.token,
        expiresAt: res.data.expiresAt || null,
        type: res.data.type || null,
        role: res.data.role || null,
        user: res.data.user || null,
      };
    }
  } catch {
    // Backwards compatible with GAS v1.3.0 or unlinked states
  }
  return null;
}

async function resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, preferredMode) {
  if (existingGasToken) {
    return {
      token: existingGasToken,
      expiresAt: existingGasExpiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
    };
  }
  const ex = await exchangeFirebaseTokenForGas(fbUser, preferredMode);
  if (ex?.token) {
    return {
      token: ex.token,
      expiresAt: ex.expiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
    };
  }
  return {
    token: null,
    expiresAt: existingGasExpiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
  };
}

/**
 * Given a signed-in Firebase Auth User, resolves their full LMS session object from Firestore.
 */
export async function resolveFirebaseUserSession(fbUser, { existingGasToken = null, existingGasExpiresAt = null } = {}) {
  if (!fbUser?.uid) return null;

  const uid = fbUser.uid;
  const authEmail = normalizeEmail(fbUser.email);
  const nowIso = new Date().toISOString();

  // 1. Check users/{uid}
  let userDocData = null;
  try {
    const uSnap = await getDoc(doc(db, COLLECTIONS.USERS, uid));
    if (uSnap.exists()) userDocData = uSnap.data();
  } catch (err) {
    if (!isFirestoreUnavailable(err)) {
      handleFirestoreError(err, OperationType.GET, `${COLLECTIONS.USERS}/${uid}`);
    }
  }

  // 2. If userDoc points to an admin or student, fetch the authoritative account doc
  if (userDocData?.accountType === 'admin' && userDocData?.accountId) {
    try {
      const aSnap = await getDoc(doc(db, COLLECTIONS.ADMINS, userDocData.accountId));
      if (aSnap.exists()) {
        const admin = mapAdminDoc(aSnap);
        if (!admin.active) {
          throw new Error('This administrator account is deactivated.');
        }
        await updateDoc(doc(db, COLLECTIONS.ADMINS, admin.adminId), {
          uid,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await upsertUserDoc(uid, {
          email: authEmail || admin.contactEmail || '',
          displayName: admin.displayName,
          role: admin.role,
          accountType: 'admin',
          accountId: admin.adminId,
          username: admin.username,
          active: admin.active,
          sessionEpoch: admin.sessionEpoch,
          lastLoginAt: nowIso,
        });
        const gasAuth = await resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, 'admin');
        return {
          authProvider: 'firebase',
          firebaseUid: uid,
          token: gasAuth.token,
          expiresAt: gasAuth.expiresAt,
          sessionEpoch: admin.sessionEpoch,
          type: 'admin',
          role: admin.role,
          user: admin,
          googleEmail: authEmail.endsWith('.vvm-lms.local') ? admin.contactEmail || '' : authEmail,
          googleDisplayName: fbUser.displayName || admin.displayName,
          googleVerifiedAt: fbUser.emailVerified ? nowIso : null,
        };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('deactivated')) throw err;
    }
  }

  if (userDocData?.accountType === 'student' && userDocData?.accountId) {
    try {
      const sSnap = await getDoc(doc(db, COLLECTIONS.STUDENTS, userDocData.accountId));
      if (sSnap.exists()) {
        const stu = mapStudentDoc(sSnap);
        if (!stu.active) {
          throw new Error('This student account has been deactivated. Please contact your teacher.');
        }
        await updateDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId), {
          uid,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await upsertUserDoc(uid, {
          email: authEmail || stu.contactEmail || '',
          displayName: stu.name,
          role: 'STUDENT',
          accountType: 'student',
          accountId: stu.studentId,
          rollNumber: stu.rollNumber,
          active: stu.active,
          sessionEpoch: stu.sessionEpoch,
          lastLoginAt: nowIso,
        });
        const realEmail = authEmail && !authEmail.endsWith('.vvm-lms.local') ? authEmail : stu.contactEmail || '';
        const gasAuth = await resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, 'student');
        return {
          authProvider: 'firebase',
          firebaseUid: uid,
          token: gasAuth.token,
          expiresAt: gasAuth.expiresAt,
          sessionEpoch: stu.sessionEpoch,
          type: 'student',
          role: 'STUDENT',
          user: stu,
          googleEmail: realEmail,
          googleDisplayName: fbUser.displayName || stu.name,
          googleVerifiedAt: realEmail ? nowIso : null,
        };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('deactivated')) throw err;
    }
  }

  // 3. Look up via email_links/{sha256(authEmail)} (e.g. Google Sign-In)
  if (authEmail && !authEmail.endsWith('.vvm-lms.local')) {
    const link = await lookupEmailLinkDoc(authEmail);
    if (link?.ownerType === 'ADMIN' && link.ownerId) {
      const aSnap = await getDoc(doc(db, COLLECTIONS.ADMINS, link.ownerId));
      if (aSnap.exists()) {
        const admin = mapAdminDoc(aSnap);
        if (!admin.active) throw new Error('This administrator account is deactivated.');
        await updateDoc(doc(db, COLLECTIONS.ADMINS, admin.adminId), {
          uid,
          contactEmail: admin.contactEmail || authEmail,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await upsertUserDoc(uid, {
          email: authEmail,
          displayName: admin.displayName,
          photoURL: fbUser.photoURL || '',
          role: admin.role,
          accountType: 'admin',
          accountId: admin.adminId,
          username: admin.username,
          active: admin.active,
          sessionEpoch: admin.sessionEpoch,
          authProvider: 'google',
          lastLoginAt: nowIso,
        });
        const gasAuth = await resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, 'admin');
        return {
          authProvider: 'firebase',
          firebaseUid: uid,
          token: gasAuth.token,
          expiresAt: gasAuth.expiresAt,
          sessionEpoch: admin.sessionEpoch,
          type: 'admin',
          role: admin.role,
          user: admin,
          googleEmail: authEmail,
          googleDisplayName: fbUser.displayName || admin.displayName,
          googleVerifiedAt: nowIso,
        };
      }
    }

    if (link?.ownerType === 'STUDENT' && link.ownerId) {
      const sSnap = await getDoc(doc(db, COLLECTIONS.STUDENTS, link.ownerId));
      if (sSnap.exists()) {
        const stu = mapStudentDoc(sSnap);
        if (!stu.active) throw new Error('This student account has been deactivated. Please contact your teacher.');
        const nextLinked = [...(stu.linkedEmails || [])];
        const idx = nextLinked.findIndex((e) => normalizeEmail(e.email) === authEmail);
        if (idx >= 0) {
          nextLinked[idx] = {
            ...nextLinked[idx],
            verified: true,
            displayName: fbUser.displayName || nextLinked[idx].displayName || '',
            lastUsedAt: nowIso,
          };
        }
        await updateDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId), {
          uid,
          contactEmail: stu.contactEmail || authEmail,
          linkedEmails: nextLinked,
          emailIndex: buildEmailIndex(nextLinked),
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        await upsertUserDoc(uid, {
          email: authEmail,
          displayName: stu.name,
          photoURL: fbUser.photoURL || '',
          role: 'STUDENT',
          accountType: 'student',
          accountId: stu.studentId,
          rollNumber: stu.rollNumber,
          active: stu.active,
          sessionEpoch: stu.sessionEpoch,
          authProvider: 'google',
          lastLoginAt: nowIso,
        });
        const gasAuth = await resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, 'student');
        return {
          authProvider: 'firebase',
          firebaseUid: uid,
          token: gasAuth.token,
          expiresAt: gasAuth.expiresAt,
          sessionEpoch: stu.sessionEpoch,
          type: 'student',
          role: 'STUDENT',
          user: { ...stu, linkedEmails: nextLinked, contactEmail: stu.contactEmail || authEmail },
          googleEmail: authEmail,
          googleDisplayName: fbUser.displayName || stu.name,
          googleVerifiedAt: nowIso,
        };
      }
    }

    // 4. Bootstrap Super Admin if email matches BOOTSTRAP_SUPER_ADMIN_EMAILS
    if (isBootstrapSuperAdminEmail(authEmail) && fbUser.emailVerified) {
      const bootAdmin = await ensureBootstrapSuperAdmin(fbUser);
      if (bootAdmin) {
        const gasAuth = await resolveMissingGasToken(fbUser, existingGasToken, existingGasExpiresAt, 'admin');
        return {
          authProvider: 'firebase',
          firebaseUid: uid,
          token: gasAuth.token,
          expiresAt: gasAuth.expiresAt,
          sessionEpoch: bootAdmin.sessionEpoch,
          type: 'admin',
          role: bootAdmin.role,
          user: bootAdmin,
          googleEmail: authEmail,
          googleDisplayName: fbUser.displayName || bootAdmin.displayName,
          googleVerifiedAt: nowIso,
        };
      }
    }

    // 5. Fallback: resolve via Apps Script Exam Engine (`auth/firebase/exchange`)
    // Covers admins/students who verified their original Gmail on GAS before Firestore sync ran
    if (fbUser.emailVerified) {
      const ex = existingGasToken
        ? null
        : await exchangeFirebaseTokenForGas(fbUser);
      if (ex?.token && ex?.user) {
        if (ex.type === 'admin' || ex.role === 'ADMIN' || ex.role === 'SUPER_ADMIN') {
          return {
            authProvider: 'firebase',
            firebaseUid: uid,
            token: ex.token,
            expiresAt: ex.expiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
            sessionEpoch: Number(ex.user.sessionEpoch) || 0,
            type: 'admin',
            role: ex.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
            user: { ...ex.user, contactEmail: ex.user.contactEmail || authEmail },
            googleEmail: authEmail,
            googleDisplayName: fbUser.displayName || ex.user.displayName || '',
            googleVerifiedAt: nowIso,
          };
        }
        if (ex.type === 'student' || ex.role === 'STUDENT') {
          return buildGasStudentSession({
            gasUser: ex.user,
            gasToken: ex.token,
            gasExpiresAt: ex.expiresAt,
            fbUser,
            linkedEmailHint: authEmail,
          });
        }
      }
    }
  }

  return null;
}

/* -------------------------------------------------------------------------- */
/*  Firebase Password Auth + Seamless GAS Account Provisioning                */
/* -------------------------------------------------------------------------- */

async function provisionAuthUserOnPrimary(email, password, displayName) {
  try {
    const cred = await firebaseAuthApi.createUserWithEmailAndPassword(auth, email, password);
    if (displayName) {
      await firebaseAuthApi.updateProfile(cred.user, { displayName }).catch(() => {});
    }
    return cred.user;
  } catch (err) {
    if (String(err?.code || '') === 'auth/email-already-in-use') {
      try {
        const signInCred = await firebaseAuthApi.signInWithEmailAndPassword(auth, email, password);
        return signInCred.user;
      } catch {
        return auth.currentUser || null;
      }
    }
    throw err;
  }
}

async function provisionAuthUserIsolated(email, password, displayName) {
  if (!email || !password) return { ok: false, reason: 'missing_fields' };
  const pAuth = getProvisionerAuth();
  try {
    const cred = await firebaseAuthApi.createUserWithEmailAndPassword(pAuth, email, password);
    if (displayName) {
      await firebaseAuthApi.updateProfile(cred.user, { displayName }).catch(() => {});
    }
    return { ok: true, uid: cred.user.uid };
  } catch (err) {
    const code = String(err?.code || '');
    if (code === 'auth/email-already-in-use') {
      return { ok: true, alreadyExists: true };
    }
    return { ok: false, code, message: err instanceof Error ? err.message : 'Provisioning failed.' };
  } finally {
    await firebaseAuthApi.signOut(pAuth).catch(() => {});
  }
}

export async function resolveLinkedStudentRoll(email) {
  const norm = normalizeEmail(email);
  if (!norm) return null;
  const localRoll = findRollByLinkedEmail(norm);
  if (localRoll) return localRoll;
  try {
    const res = await gasCall('auth/student/emailLookup', { email: norm }, { skipAuthHandler: true });
    if (res?.data?.linked && res.data.rollNumber) {
      return normalizeRoll(res.data.rollNumber);
    }
  } catch {
    // GAS emailLookup optional if offline
  }
  return null;
}

function buildGasStudentSession({ gasUser, gasToken = null, gasExpiresAt = null, fbUser = null, linkedEmailHint = '' }) {
  const finalRoll = normalizeRoll(gasUser.rollNumber || '');
  const studentId = gasUser.studentId || `STU_${finalRoll.replace(/[^A-Z0-9_-]/g, '_')}`;
  const rawLinked = Array.isArray(gasUser.linkedEmails) ? gasUser.linkedEmails : [];
  const mergedMap = new Map();
  rawLinked.forEach((e) => {
    const email = normalizeEmail(typeof e === 'string' ? e : e?.email);
    if (!email) return;
    mergedMap.set(email, {
      email,
      displayName: (typeof e === 'object' && e?.displayName) || '',
      verified: Boolean(typeof e === 'object' && e?.verified),
      addedBy: (typeof e === 'object' && e?.addedBy) || 'gas',
      addedAt: (typeof e === 'object' && e?.addedAt) || '',
      lastUsedAt: (typeof e === 'object' && e?.lastUsedAt) || '',
    });
  });
  const contactEmail = normalizeEmail(gasUser.contactEmail || '');
  if (contactEmail && !mergedMap.has(contactEmail)) {
    mergedMap.set(contactEmail, {
      email: contactEmail,
      displayName: gasUser.googleDisplayName || '',
      verified: true,
      addedBy: 'gas',
      addedAt: gasUser.googleVerifiedAt || new Date().toISOString(),
      lastUsedAt: '',
    });
  }
  getLinkedEmails(finalRoll).forEach((e) => {
    const email = normalizeEmail(e.email);
    if (!email || mergedMap.has(email)) return;
    if (e.verified) {
      mergedMap.set(email, e);
    }
  });
  const cleanHint = normalizeEmail(linkedEmailHint);
  if (cleanHint && !mergedMap.has(cleanHint)) {
    mergedMap.set(cleanHint, {
      email: cleanHint,
      displayName: fbUser?.displayName || '',
      verified: true,
      addedBy: 'google_signin',
      addedAt: new Date().toISOString(),
      lastUsedAt: new Date().toISOString(),
    });
  }
  const linkedEmails = Array.from(mergedMap.values()).slice(0, getPortalSettings().maxLinkedEmails);
  const resolvedGoogleEmail =
    cleanHint ||
    contactEmail ||
    linkedEmails.find((e) => e.verified)?.email ||
    '';

  const nowIso = new Date().toISOString();
  return {
    authProvider: fbUser ? 'firebase' : 'gas',
    firebaseUid: fbUser?.uid || null,
    token: gasToken || null,
    expiresAt: gasExpiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
    sessionEpoch: 0,
    type: 'student',
    role: 'STUDENT',
    user: {
      studentId,
      rollNumber: finalRoll,
      name: String(gasUser.name || finalRoll),
      active: gasUser.active !== false,
      contactEmail: resolvedGoogleEmail,
      linkedEmails,
      authEmail: studentSyntheticAuthEmail(finalRoll),
      uid: fbUser?.uid || null,
      sessionEpoch: 0,
    },
    googleEmail: resolvedGoogleEmail,
    googleDisplayName: gasUser.googleDisplayName || fbUser?.displayName || gasUser.name || '',
    googleVerifiedAt: resolvedGoogleEmail ? gasUser.googleVerifiedAt || nowIso : null,
  };
}

async function trySyncStudentToFirestore(gasUser, fbUser, linkedEmailHint = '') {
  const finalRoll = normalizeRoll(gasUser.rollNumber || '');
  const studentId = gasUser.studentId || `STU_${finalRoll.replace(/[^A-Z0-9_-]/g, '_')}`;
  const authEmail = studentSyntheticAuthEmail(finalRoll);
  const linked = Array.isArray(gasUser.linkedEmails) ? [...gasUser.linkedEmails] : [];
  const primaryContact = normalizeEmail(gasUser.contactEmail || linkedEmailHint || '');

  if (primaryContact && !linked.some((e) => normalizeEmail(e.email) === primaryContact)) {
    linked.unshift({
      email: primaryContact,
      displayName: gasUser.googleDisplayName || fbUser?.displayName || '',
      verified: true,
      addedBy: 'gas_migration',
      addedAt: new Date().toISOString(),
      lastUsedAt: '',
    });
  }
  const slicedLinked = linked.slice(0, getPortalSettings().maxLinkedEmails);
  try {
    await setDoc(
      doc(db, COLLECTIONS.STUDENTS, studentId),
      {
        studentId,
        rollNumber: finalRoll,
        name: String(gasUser.name || finalRoll).slice(0, 80),
        active: gasUser.active !== false,
        contactEmail: normalizeEmail(primaryContact || slicedLinked[0]?.email || ''),
        linkedEmails: slicedLinked,
        emailIndex: buildEmailIndex(slicedLinked),
        authEmail,
        uid: fbUser?.uid || null,
        sessionEpoch: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        createdBy: 'gas_migration',
      },
      { merge: true },
    );
    for (const entry of slicedLinked) {
      if (entry?.email) {
        await writeEmailLinkRecord({
          email: entry.email,
          ownerType: 'STUDENT',
          ownerId: studentId,
          rollNumber: finalRoll,
          role: 'STUDENT',
          displayName: entry.displayName || '',
          verified: Boolean(entry.verified),
          addedBy: entry.addedBy || 'gas_migration',
          uid: fbUser?.uid || '',
        }).catch(() => {});
      }
    }
    if (fbUser?.uid) {
      await upsertUserDoc(fbUser.uid, {
        email: fbUser.email && !fbUser.email.endsWith('.vvm-lms.local') ? normalizeEmail(fbUser.email) : authEmail,
        displayName: gasUser.name || finalRoll,
        role: 'STUDENT',
        accountType: 'student',
        accountId: studentId,
        rollNumber: finalRoll,
        active: gasUser.active !== false,
        sessionEpoch: 0,
        authProvider: fbUser.email && !fbUser.email.endsWith('.vvm-lms.local') ? 'google' : 'password',
        lastLoginAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return true;
  } catch (err) {
    if (isFirestoreUnavailable(err)) {
      console.warn('Firestore student sync skipped (database not ready):', err?.message || err);
      return false;
    }
    console.warn('Firestore student sync warning:', err?.message || err);
    return false;
  }
}

export async function signInStudentWithPasswordFirebase(identifierInput, password, { extraGoogleEmail = '' } = {}) {
  const raw = String(identifierInput || '').trim();
  const isEmailInput = raw.includes('@');
  const rollNorm = isEmailInput ? '' : normalizeRoll(raw);
  const candidateAuthEmail = isEmailInput ? normalizeEmail(raw) : studentSyntheticAuthEmail(rollNorm);

  let fbUser = null;
  let gasResult = null;
  let firebaseAuthErr = null;

  try {
    const cred = await firebaseAuthApi.signInWithEmailAndPassword(auth, candidateAuthEmail, password);
    fbUser = cred.user;
  } catch (err) {
    firebaseAuthErr = err;
  }

  // If signing in with a linked Gmail address + password, resolve the student's Roll Number and authenticate with it
  if (!fbUser && isEmailInput) {
    const linkedRoll = await resolveLinkedStudentRoll(candidateAuthEmail);
    if (linkedRoll) {
      return signInStudentWithPasswordFirebase(linkedRoll, password, { extraGoogleEmail: candidateAuthEmail });
    }
    throw new Error(
      'No student Roll Number is linked to this email yet. Sign in with your Roll Number and Password first to link your Gmail ID.',
    );
  }

  // If not yet in Firebase Auth (or Firebase Auth credentials differ), authenticate against GAS & auto-migrate
  if (!fbUser && !isEmailInput) {
    const code = String(firebaseAuthErr?.code || '');
    const canTryGasMigrate =
      code === 'auth/user-not-found' ||
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials' ||
      code === 'auth/operation-not-allowed';

    if (canTryGasMigrate) {
      gasResult = await gasCall(
        'auth/student/login',
        { rollNumber: rollNorm, password },
        { skipAuthHandler: true },
      );

      // Validated by GAS: auto-provision into Firebase Auth + attempt Firestore sync (non-blocking if Firestore DB not ready)
      const gasUser = gasResult.data.user || {};
      const finalRoll = normalizeRoll(gasUser.rollNumber || rollNorm);
      const authEmail = studentSyntheticAuthEmail(finalRoll);
      if (code !== 'auth/operation-not-allowed') {
        try {
          fbUser = await provisionAuthUserOnPrimary(authEmail, password, gasUser.name || finalRoll);
        } catch {
          fbUser = auth.currentUser || null;
        }
      }
      await trySyncStudentToFirestore(gasUser, fbUser, extraGoogleEmail);
    } else {
      throw new Error(describeFirebasePasswordError(firebaseAuthErr));
    }
  }

  // Acquire a GAS exam-engine token if not yet fetched
  if (!gasResult && !isEmailInput) {
    try {
      const idToken = fbUser ? await fbUser.getIdToken().catch(() => null) : null;
      gasResult = await gasCall(
        'auth/student/login',
        { rollNumber: rollNorm, password, ...(idToken ? { idToken } : {}) },
        { skipAuthHandler: true },
      );
    } catch {
      gasResult = null;
    }
  }

  let session = null;
  if (fbUser) {
    try {
      session = await resolveFirebaseUserSession(fbUser, {
        existingGasToken: gasResult?.data?.token || null,
        existingGasExpiresAt: gasResult?.data?.expiresAt || null,
      });
    } catch (err) {
      if (!isFirestoreUnavailable(err)) throw err;
    }
  }

  if (!session && isEmailInput && fbUser) {
    const link = await lookupEmailLinkDoc(candidateAuthEmail);
    if (link?.ownerType === 'STUDENT' && link.ownerId) {
      await upsertUserDoc(fbUser.uid, {
        email: candidateAuthEmail,
        role: 'STUDENT',
        accountType: 'student',
        accountId: link.ownerId,
        rollNumber: link.rollNumber || '',
        active: true,
        sessionEpoch: 0,
        authProvider: 'password',
      }).catch(() => {});
      session = await resolveFirebaseUserSession(fbUser, {
        existingGasToken: gasResult?.data?.token || null,
        existingGasExpiresAt: gasResult?.data?.expiresAt || null,
      }).catch(() => null);
    }
  }

  // Fallback to GAS-verified student session if Firestore wasn't seeded or (default) DB is pending creation
  if (!session && gasResult?.data?.user) {
    if (fbUser) {
      await trySyncStudentToFirestore(gasResult.data.user, fbUser, extraGoogleEmail);
    }
    session = buildGasStudentSession({
      gasUser: gasResult.data.user,
      gasToken: gasResult.data.token || null,
      gasExpiresAt: gasResult.data.expiresAt || null,
      fbUser,
      linkedEmailHint: extraGoogleEmail,
    });
  }

  if (!session || session.role !== 'STUDENT') {
    await signOutFirebase();
    throw new Error('No active student account is linked to these credentials.');
  }

  if (extraGoogleEmail && !session.googleEmail) {
    session.googleEmail = normalizeEmail(extraGoogleEmail);
  }

  // Sync any verified email from GAS into local email directory so all checks agree
  if (session.googleEmail && session.user?.rollNumber) {
    linkEmailToStudent(session.user.rollNumber, session.googleEmail, {
      displayName: session.googleDisplayName || '',
      addedBy: 'google_signin',
      verified: true,
    });
  }

  void recordAuthAudit(
    { type: 'student', id: session.user.studentId, uid: fbUser?.uid || session.user.studentId, email: fbUser?.email || '' },
    'auth.student.login',
    session.user.rollNumber,
    'OK',
    fbUser ? 'Firebase Auth password sign-in' : 'GAS-backed student sign-in',
  );

  return session;
}

export async function signInAdminWithPasswordFirebase(usernameInput, password, { pendingGoogle = null } = {}) {
  const raw = String(usernameInput || '').trim();
  const isEmailInput = raw.includes('@');
  const unNorm = isEmailInput ? '' : normalizeUsername(raw);

  // Username sign-in: authenticate against Apps Script Exam Engine first so we NEVER create synthetic @admin.vvm-lms.local users in Firebase Auth.
  // First-time admins without a linked email will proceed to Step 2 (Google Gate) to verify & collect their real Gmail ID.
  if (!isEmailInput) {
    let gasResult = null;
    let gasErr = null;
    try {
      gasResult = await gasCall(
        'auth/admin/login',
        {
          username: unNorm,
          password,
          ...(pendingGoogle?.idToken ? { idToken: pendingGoogle.idToken } : {}),
        },
        { skipAuthHandler: true },
      );
    } catch (err) {
      gasErr = err;
    }

    if (gasResult?.data?.user) {
      let gasUser = gasResult.data.user;
      if (!gasUser.contactEmail && pendingGoogle?.email && pendingGoogle?.uid) {
        try {
          const verRes = await gasCall(
            'auth/google/verify',
            {
              email: pendingGoogle.email,
              displayName: pendingGoogle.displayName || '',
              ...(pendingGoogle.idToken ? { idToken: pendingGoogle.idToken } : {}),
            },
            { token: gasResult.data.token, skipAuthHandler: true },
          );
          if (verRes?.data?.user) gasUser = verRes.data.user;
          else gasUser = { ...gasUser, contactEmail: pendingGoogle.email };
        } catch {
          // Leave empty so Google Gate collects/retries verification
        }
      }

      const realEmail = normalizeEmail(gasUser.contactEmail || '');
      const fbCurrent =
        auth.currentUser && !normalizeEmail(auth.currentUser.email).endsWith('.vvm-lms.local')
          ? auth.currentUser
          : null;

      return {
        authProvider: fbCurrent ? 'firebase' : 'gas',
        firebaseUid: fbCurrent?.uid || gasUser.firebaseUid || null,
        token: gasResult.data.token || null,
        expiresAt: gasResult.data.expiresAt || new Date(Date.now() + 12 * 3600000).toISOString(),
        sessionEpoch: Number(gasUser.sessionEpoch) || 0,
        type: 'admin',
        role: gasUser.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
        user: { ...gasUser, contactEmail: realEmail },
        googleEmail: realEmail,
        googleDisplayName: pendingGoogle?.displayName || fbCurrent?.displayName || gasUser.displayName || unNorm,
        googleVerifiedAt: realEmail ? gasUser.googleVerifiedAt || new Date().toISOString() : null,
      };
    }

    // Legacy fallback: only if a pre-existing synthetic @admin.vvm-lms.local user already exists in Firebase Auth
    try {
      const cred = await firebaseAuthApi.signInWithEmailAndPassword(auth, adminSyntheticAuthEmail(unNorm), password);
      const fbUser = cred.user;
      const session = await resolveFirebaseUserSession(fbUser);
      if (session && (session.role === 'ADMIN' || session.role === 'SUPER_ADMIN')) {
        void recordAuthAudit(
          { type: 'admin', id: session.user.adminId, uid: fbUser.uid, email: fbUser.email },
          'auth.admin.login',
          session.user.username,
          'OK',
          'Legacy Firebase Auth admin password sign-in',
        );
        return session;
      }
      await signOutFirebase();
    } catch {
      // Ignore legacy fallback failure; raise the authoritative GAS error below
    }

    throw gasErr || new Error('Invalid administrator username or password.');
  }

  // Direct email + password sign-in (uses the administrator's real email in Firebase Auth)
  const candidateEmail = normalizeEmail(raw);
  let fbUser = null;
  try {
    const cred = await firebaseAuthApi.signInWithEmailAndPassword(auth, candidateEmail, password);
    fbUser = cred.user;
  } catch (err) {
    throw new Error(describeFirebasePasswordError(err));
  }

  const session = await resolveFirebaseUserSession(fbUser);
  if (!session || (session.role !== 'ADMIN' && session.role !== 'SUPER_ADMIN')) {
    await signOutFirebase();
    throw new Error('No active administrator account is linked to these credentials.');
  }

  void recordAuthAudit(
    { type: 'admin', id: session.user.adminId, uid: fbUser.uid, email: fbUser.email },
    'auth.admin.login',
    session.user.username,
    'OK',
    'Firebase Auth admin sign-in',
  );

  return session;
}

function describeFirebasePasswordError(err) {
  const code = String(err?.code || '');
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console → Authentication → Sign-in method. Enable Email/Password or use Sign in with Google.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid credentials. Check your ID and password, or sign in with Google.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed sign-in attempts. Please wait a few minutes before trying again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error communicating with Firebase Auth.';
  }
  return err instanceof Error ? err.message : 'Sign-in failed.';
}

/**
 * Signs in with Google via Firebase Auth, then resolves the linked Student or Admin account in Firestore
 * (with fallback lookup against GAS email directory & encrypted local credential vault).
 */
export async function signInWithGoogleFirebase() {
  const gUser = await signInWithGooglePrimary();
  let session = null;
  try {
    session = await resolveFirebaseUserSession(gUser.user);
  } catch (err) {
    if (!isFirestoreUnavailable(err)) throw err;
  }

  if (session) {
    void recordAuthAudit(
      { type: session.type, id: session.user?.studentId || session.user?.adminId, uid: gUser.uid, email: gUser.email },
      session.type === 'admin' ? 'auth.admin.google_login' : 'auth.student.google_login',
      gUser.email,
      'OK',
      'Firebase Auth Google Sign-In',
    );
    return { status: 'authenticated', session, googleUser: gUser };
  }

  // Fallback check: is this Gmail already linked in local directory or GAS backend?
  const suggestedRoll = await resolveLinkedStudentRoll(gUser.email);
  if (suggestedRoll) {
    const savedCred = await loadPasswordCookieForEmail({ email: gUser.email, uid: gUser.uid });
    if (savedCred && savedCred.rollNumber === suggestedRoll) {
      try {
        const autoSession = await linkGoogleUserToStudent({
          rollNumber: suggestedRoll,
          password: savedCred.password,
          googleUser: gUser,
        });
        if (autoSession) {
          return { status: 'authenticated', session: autoSession, googleUser: gUser };
        }
      } catch {
        // Fall through to pre-filled link prompt if password changed
      }
    }
  }

  return { status: 'unlinked', suggestedRollNumber: suggestedRoll || '', googleUser: gUser };
}

export async function linkGoogleUserToStudent({ rollNumber, password, googleUser }) {
  const roll = normalizeRoll(rollNumber);
  if (!roll || !password) throw new Error('Enter both your Roll Number and Password.');
  if (!googleUser?.email || !googleUser?.uid) throw new Error('Google sign-in context expired. Click Sign in with Google again.');

  // Verify Roll Number + Password (via isolated auth or GAS migration)
  const pAuth = getProvisionerAuth();
  const authEmail = studentSyntheticAuthEmail(roll);
  let gasResult = null;
  let pwdVerified = false;

  try {
    await firebaseAuthApi.signInWithEmailAndPassword(pAuth, authEmail, password);
    pwdVerified = true;
    await firebaseAuthApi.signOut(pAuth).catch(() => {});
  } catch {
    pwdVerified = false;
  }

  if (!pwdVerified) {
    gasResult = await gasCall(
      'auth/student/login',
      { rollNumber: roll, password },
      { skipAuthHandler: true },
    );
    const gasStu = gasResult.data.user || {};
    await provisionAuthUserIsolated(authEmail, password, gasStu.name || roll).catch(() => {});
    await trySyncStudentToFirestore(gasStu, null);
  }

  // Acquire GAS token if we don't have it yet
  if (!gasResult) {
    try {
      gasResult = await gasCall('auth/student/login', { rollNumber: roll, password }, { skipAuthHandler: true });
    } catch {
      gasResult = null;
    }
  }

  // Persist link on GAS when token is present (global cross-device conflict enforcement)
  if (gasResult?.data?.token) {
    await gasCall(
      'auth/google/verify',
      {
        email: googleUser.email,
        displayName: googleUser.displayName || '',
        ...(googleUser.idToken ? { idToken: googleUser.idToken } : {}),
      },
      { token: gasResult.data.token, skipAuthHandler: true },
    );
  }

  // Persist link in Firestore (graceful fallback if Firestore default DB isn't created yet)
  let stuDoc = null;
  try {
    const qSnap = await getDocs(query(collection(db, COLLECTIONS.STUDENTS), where('rollNumber', '==', roll), limit(1)));
    if (!qSnap.empty) {
      stuDoc = mapStudentDoc(qSnap.docs[0]);
      if (!stuDoc.active) {
        throw new Error('This student account has been deactivated. Please contact your teacher.');
      }
      const linkRes = await linkStudentEmail(
        {
          studentId: stuDoc.studentId,
          rollNumber: stuDoc.rollNumber,
          email: googleUser.email,
          displayName: googleUser.displayName,
          verified: true,
          addedBy: 'google_signin',
          uid: googleUser.uid,
        },
        { type: 'student', id: stuDoc.studentId, uid: googleUser.uid, email: googleUser.email },
      );
      if (!linkRes.ok) {
        throw new Error(linkRes.error);
      }
      await upsertUserDoc(googleUser.uid, {
        email: normalizeEmail(googleUser.email),
        displayName: stuDoc.name,
        photoURL: googleUser.photoURL || '',
        role: 'STUDENT',
        accountType: 'student',
        accountId: stuDoc.studentId,
        rollNumber: stuDoc.rollNumber,
        active: stuDoc.active,
        sessionEpoch: stuDoc.sessionEpoch,
        authProvider: 'google',
        lastLoginAt: new Date().toISOString(),
      }).catch(() => {});

      const fsSession = await resolveFirebaseUserSession(auth.currentUser, {
        existingGasToken: gasResult?.data?.token || null,
        existingGasExpiresAt: gasResult?.data?.expiresAt || null,
      }).catch(() => null);
      if (fsSession) return fsSession;
    }
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('deactivated') ||
        err.message.includes('already linked') ||
        err.message.includes('Maximum of'))
    ) {
      throw err;
    }
    if (!isFirestoreUnavailable(err) && !gasResult?.data?.user) {
      throw err;
    }
  }

  // Fallback: save locally & build GAS-backed student session
  const localRes = linkEmailToStudent(roll, googleUser.email, {
    displayName: googleUser.displayName,
    addedBy: 'google_signin',
    verified: true,
  });
  if (!localRes.ok) {
    throw new Error(localRes.error);
  }

  if (gasResult?.data?.user) {
    return buildGasStudentSession({
      gasUser: gasResult.data.user,
      gasToken: gasResult.data.token || null,
      gasExpiresAt: gasResult.data.expiresAt || null,
      fbUser: auth.currentUser || googleUser.user || null,
      linkedEmailHint: googleUser.email,
    });
  }

  throw new Error(`Student record for Roll ${roll} was not found.`);
}

/**
 * Verifies that the active Firebase user + Firestore account is still active and has matching sessionEpoch.
 */
export async function verifyActiveSessionInFirestore(session) {
  if (!session) return { valid: false, reason: 'No active session.' };
  if (session.authProvider === 'gas' && session.token) {
    return { valid: true };
  }
  const uid = auth.currentUser?.uid || session.firebaseUid;
  if (!uid) return { valid: false, reason: 'Firebase authentication session ended.' };

  if (session.type === 'admin' && session.user?.adminId) {
    try {
      const snap = await getDoc(doc(db, COLLECTIONS.ADMINS, session.user.adminId));
      if (!snap.exists()) {
        // Admin may have signed in via GAS exchange while Firestore reconciliation is pending
        return session.token ? { valid: true } : { valid: false, reason: 'Administrator account no longer exists.' };
      }
      const admin = mapAdminDoc(snap);
      if (!admin.active) return { valid: false, reason: 'This administrator account has been deactivated.' };
      if (typeof session.sessionEpoch === 'number' && admin.sessionEpoch !== session.sessionEpoch) {
        return { valid: false, reason: 'Your session was revoked by a Super Admin.' };
      }
      return { valid: true, role: admin.role, user: admin };
    } catch {
      return { valid: true };
    }
  }

  if (session.type === 'student' && session.user?.studentId) {
    try {
      const snap = await getDoc(doc(db, COLLECTIONS.STUDENTS, session.user.studentId));
      if (!snap.exists()) return { valid: false, reason: 'Student account no longer exists.' };
      const stu = mapStudentDoc(snap);
      if (!stu.active) return { valid: false, reason: 'This student account has been deactivated.' };
      if (typeof session.sessionEpoch === 'number' && stu.sessionEpoch !== session.sessionEpoch) {
        return { valid: false, reason: 'Your session was revoked. Please sign in again.' };
      }
      return { valid: true, role: 'STUDENT', user: stu };
    } catch {
      return { valid: true };
    }
  }

  return { valid: true };
}

/* -------------------------------------------------------------------------- */
/*  Admin Accounts CRUD (Firestore + Firebase Auth)                           */
/* -------------------------------------------------------------------------- */

export async function listAdminAccounts(forceRefresh = false) {
  const cacheKey = 'admins:list';
  if (!forceRefresh) {
    const cached = getCached(cacheKey, 60000);
    if (cached) return cached;
  }
  const path = COLLECTIONS.ADMINS;
  try {
    const snap = await getDocs(query(collection(db, path), limit(200)));
    QUOTA_STATS.readsExecuted += snap.docs.length;
    const list = snap.docs
      .map(mapAdminDoc)
      .filter(Boolean)
      .sort((a, b) => a.username.localeCompare(b.username));
    setCached(cacheKey, list, list.length);
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createAdminAccount(
  { adminId: preferredAdminId = '', username, displayName, role = 'ADMIN', contactEmail = '', password = '', hasGasEngine = false },
  actor = {},
) {
  const un = normalizeUsername(username);
  if (!/^[a-z0-9._-]{3,40}$/.test(un)) {
    throw new Error('Username must be 3–40 lowercase letters, numbers, dots, underscores, or hyphens.');
  }
  const normRole = role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
  const cleanEmail = normalizeEmail(contactEmail);
  if (cleanEmail && !isValidEmail(cleanEmail)) {
    throw new Error('Enter a valid contact email address.');
  }
  if (!password || password.length < 10) {
    if (!cleanEmail) {
      throw new Error('Administrator password must be at least 10 characters.');
    }
  }
  if (!cleanEmail && !hasGasEngine) {
    throw new Error('Connect the Exam Engine first so the administrator password is stored in Apps Script and their real Gmail is collected on first sign-in.');
  }

  const existing = await getDocs(query(collection(db, COLLECTIONS.ADMINS), where('username', '==', un), limit(1)));
  if (!existing.empty) {
    throw new Error(`Username "${un}" already exists.`);
  }

  if (cleanEmail) {
    const conflict = await lookupEmailLinkDoc(cleanEmail);
    if (conflict) {
      throw new Error(`Email ${cleanEmail} is already linked to ${conflict.ownerType === 'ADMIN' ? conflict.username : `Roll ${conflict.rollNumber}`}.`);
    }
  }

  const adminId = String(preferredAdminId || '').trim() || makeShortId('ADM');
  const finalName = String(displayName || un).trim().slice(0, 60);

  // Never pre-create synthetic `@admin.vvm-lms.local` accounts in Firebase Authentication.
  // Only provision a Firebase Auth password account when a real email is supplied AND no Exam Engine is attached;
  // otherwise wait for the administrator's first Google Sign-In to link their genuine Gmail account.
  let authProvisionNote = cleanEmail
    ? ''
    : ' Original Gmail will be collected when the administrator first signs in.';
  if (cleanEmail && password && !hasGasEngine) {
    const prov = await provisionAuthUserIsolated(cleanEmail, password, finalName);
    if (!prov.ok) {
      authProvisionNote =
        prov.code === 'auth/operation-not-allowed'
          ? ' (Google Sign-In works immediately for this email.)'
          : ` (${prov.message})`;
    }
  }

  const path = `${COLLECTIONS.ADMINS}/${adminId}`;
  try {
    await setDoc(doc(db, COLLECTIONS.ADMINS, adminId), {
      adminId,
      username: un,
      displayName: finalName,
      role: normRole,
      active: true,
      contactEmail: cleanEmail,
      authEmail: cleanEmail,
      uid: null,
      sessionEpoch: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: null,
      createdBy: actor?.id || actor?.uid || 'admin',
    });
    if (cleanEmail) {
      await writeEmailLinkRecord({
        email: cleanEmail,
        ownerType: 'ADMIN',
        ownerId: adminId,
        username: un,
        role: normRole,
        displayName: finalName,
        verified: false,
        addedBy: actor?.id || 'admin',
      });
    }
    invalidateFirestoreCache('admins');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'account.create', adminId, 'OK', `${un} (${normRole})`);
    const created = mapAdminDoc(await getDoc(doc(db, COLLECTIONS.ADMINS, adminId)));
    return { account: created, authProvisionNote };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateAdminAccount({ adminId, displayName, contactEmail }, actor = {}) {
  const path = `${COLLECTIONS.ADMINS}/${adminId}`;
  try {
    const ref = doc(db, COLLECTIONS.ADMINS, adminId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Administrator account not found.');
    const cur = mapAdminDoc(snap);
    const nextName = String(displayName || cur.displayName).trim().slice(0, 60);
    const nextEmail = contactEmail !== undefined ? normalizeEmail(contactEmail) : cur.contactEmail;
    if (nextEmail && !isValidEmail(nextEmail)) throw new Error('Invalid contact email address.');

    if (nextEmail && nextEmail !== cur.contactEmail) {
      const conflict = await lookupEmailLinkDoc(nextEmail);
      if (conflict && conflict.ownerId !== adminId) {
        throw new Error(`Email ${nextEmail} is already linked to another account.`);
      }
    }

    await updateDoc(ref, {
      displayName: nextName,
      contactEmail: nextEmail,
      updatedAt: serverTimestamp(),
    });

    if (cur.contactEmail && cur.contactEmail !== nextEmail) {
      await deleteEmailLinkRecord(cur.contactEmail);
    }
    if (nextEmail) {
      await writeEmailLinkRecord({
        email: nextEmail,
        ownerType: 'ADMIN',
        ownerId: adminId,
        username: cur.username,
        role: cur.role,
        displayName: nextName,
        verified: true,
        addedBy: actor?.id || 'admin',
      });
    }
    invalidateFirestoreCache('admins');
    invalidateFirestoreCache('email_links');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'account.update', adminId, 'OK', nextEmail || nextName);
    return mapAdminDoc(await getDoc(ref));
  } catch (err) {
    if (err instanceof Error && (err.message.includes('not found') || err.message.includes('Invalid') || err.message.includes('already linked'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setAdminRole({ adminId, role, currentAdminId }, actor = {}) {
  if (adminId === currentAdminId) throw new Error('You cannot change your own role.');
  const normRole = role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
  const all = await listAdminAccounts();
  const target = all.find((a) => a.adminId === adminId);
  if (!target) throw new Error('Administrator account not found.');
  if (target.role === 'SUPER_ADMIN' && normRole !== 'SUPER_ADMIN') {
    const otherActiveSupers = all.filter((a) => a.active && a.role === 'SUPER_ADMIN' && a.adminId !== adminId);
    if (otherActiveSupers.length < 1) {
      throw new Error('At least one active Super Admin must remain.');
    }
  }
  const path = `${COLLECTIONS.ADMINS}/${adminId}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.ADMINS, adminId), {
      role: normRole,
      sessionEpoch: (target.sessionEpoch || 0) + 1,
      updatedAt: serverTimestamp(),
    });
    if (target.uid) {
      await updateDoc(doc(db, COLLECTIONS.USERS, target.uid), {
        role: normRole,
        sessionEpoch: (target.sessionEpoch || 0) + 1,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    void recordAuthAudit(actor, 'account.setRole', adminId, 'OK', normRole);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setAdminActive({ adminId, active, currentAdminId }, actor = {}) {
  if (adminId === currentAdminId) throw new Error('You cannot deactivate your own account.');
  const all = await listAdminAccounts();
  const target = all.find((a) => a.adminId === adminId);
  if (!target) throw new Error('Administrator account not found.');
  if (!active && target.role === 'SUPER_ADMIN') {
    const otherActiveSupers = all.filter((a) => a.active && a.role === 'SUPER_ADMIN' && a.adminId !== adminId);
    if (otherActiveSupers.length < 1) {
      throw new Error('At least one active Super Admin must remain.');
    }
  }
  const path = `${COLLECTIONS.ADMINS}/${adminId}`;
  try {
    const nextEpoch = !active ? (target.sessionEpoch || 0) + 1 : target.sessionEpoch || 0;
    await updateDoc(doc(db, COLLECTIONS.ADMINS, adminId), {
      active: Boolean(active),
      sessionEpoch: nextEpoch,
      updatedAt: serverTimestamp(),
    });
    if (target.uid) {
      await updateDoc(doc(db, COLLECTIONS.USERS, target.uid), {
        active: Boolean(active),
        sessionEpoch: nextEpoch,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    void recordAuthAudit(actor, active ? 'account.activate' : 'account.deactivate', adminId, 'OK', '');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function revokeAdminSessions({ adminId }, actor = {}) {
  const path = `${COLLECTIONS.ADMINS}/${adminId}`;
  try {
    const ref = doc(db, COLLECTIONS.ADMINS, adminId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Administrator account not found.');
    const cur = mapAdminDoc(snap);
    const nextEpoch = (cur.sessionEpoch || 0) + 1;
    await updateDoc(ref, { sessionEpoch: nextEpoch, updatedAt: serverTimestamp() });
    if (cur.uid) {
      await updateDoc(doc(db, COLLECTIONS.USERS, cur.uid), {
        sessionEpoch: nextEpoch,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    void recordAuthAudit(actor, 'account.revokeSessions', adminId, 'OK', `epoch ${nextEpoch}`);
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) throw err;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendFirebasePasswordReset(email) {
  const norm = normalizeEmail(email);
  if (!isValidEmail(norm)) throw new Error('A valid email address is required for Firebase password reset.');
  await firebaseAuthApi.sendPasswordResetEmail(auth, norm);
  return { sentTo: norm };
}

/* -------------------------------------------------------------------------- */
/*  Students & Linked Gmails CRUD (Firestore + Firebase Auth)                 */
/* -------------------------------------------------------------------------- */

export async function listStudentsFromFirestore({ q = '', activeFilter = 'all', page = 1, pageSize = 25 } = {}, forceRefresh = false) {
  const allCacheKey = 'students:all';
  let allItems = !forceRefresh ? getCached(allCacheKey, 60000) : null;
  const path = COLLECTIONS.STUDENTS;
  try {
    if (!allItems) {
      const snap = await getDocs(query(collection(db, path), limit(1000)));
      QUOTA_STATS.readsExecuted += snap.docs.length;
      allItems = snap.docs.map(mapStudentDoc).filter(Boolean);
      setCached(allCacheKey, allItems, allItems.length);
      setCached(
        'students:counts',
        {
          total: allItems.length,
          active: allItems.filter((st) => st.active).length,
          linkedEmails: allItems.reduce(
            (acc, st) => acc + (Array.isArray(st.linkedEmails) ? st.linkedEmails.length : 0),
            0,
          ),
        },
        1,
      );
    }
    let items = allItems;
    const needle = String(q || '').trim().toLowerCase();
    if (needle) {
      items = items.filter((st) => {
        const emailHit =
          (st.contactEmail && st.contactEmail.toLowerCase().includes(needle)) ||
          st.linkedEmails.some((e) => e.email.toLowerCase().includes(needle));
        return (
          st.rollNumber.toLowerCase().includes(needle) ||
          st.name.toLowerCase().includes(needle) ||
          emailHit
        );
      });
    }
    if (activeFilter === 'active') items = items.filter((st) => st.active);
    if (activeFilter === 'inactive') items = items.filter((st) => !st.active);

    items.sort((a, b) => a.rollNumber.localeCompare(b.rollNumber, undefined, { numeric: true }));
    const total = items.length;
    const start = Math.max(0, (page - 1) * pageSize);
    return {
      items: items.slice(start, start + pageSize),
      total,
      page,
      pageSize,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getStudentCountsFromFirestore(forceRefresh = false) {
  if (!forceRefresh) {
    const cached = getCached('students:counts', 60000);
    if (cached) return cached;
  }
  const allCached = getCached('students:all', 60000);
  if (allCached) {
    const c = {
      total: allCached.length,
      active: allCached.filter((st) => st.active).length,
      linkedEmails: allCached.reduce(
        (acc, st) => acc + (Array.isArray(st.linkedEmails) ? st.linkedEmails.length : 0),
        0,
      ),
    };
    setCached('students:counts', c, 1);
    return c;
  }
  const path = COLLECTIONS.STUDENTS;
  try {
    const snap = await getDocs(query(collection(db, path), limit(1000)));
    QUOTA_STATS.readsExecuted += snap.docs.length;
    let total = 0;
    let active = 0;
    let linkedEmails = 0;
    snap.docs.forEach((d) => {
      const data = d.data() || {};
      total += 1;
      if (data.active !== false) active += 1;
      if (Array.isArray(data.linkedEmails)) linkedEmails += data.linkedEmails.length;
    });
    const counts = { total, active, linkedEmails };
    setCached('students:counts', counts, total || 1);
    return counts;
  } catch {
    return null;
  }
}

export async function findStudentByRoll(rollNumber) {
  const roll = normalizeRoll(rollNumber);
  if (!roll) return null;
  const path = COLLECTIONS.STUDENTS;
  try {
    const snap = await getDocs(query(collection(db, path), where('rollNumber', '==', roll), limit(1)));
    return snap.empty ? null : mapStudentDoc(snap.docs[0]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createStudentInFirestore({ rollNumber, name, password = '', contactEmail = '' }, actor = {}) {
  const roll = normalizeRoll(rollNumber);
  if (!/^[A-Z0-9._-]{2,32}$/.test(roll)) {
    throw new Error('Roll number must be 2–32 alphanumeric characters.');
  }
  const cleanName = String(name || '').trim().slice(0, 80);
  if (!cleanName) throw new Error('Student full name is required.');
  const cleanEmail = normalizeEmail(contactEmail);
  if (cleanEmail && !isValidEmail(cleanEmail)) throw new Error('Invalid contact email address.');
  if (password && password.length < 8) throw new Error('Initial password must be at least 8 characters.');

  const existing = await findStudentByRoll(roll);
  if (existing) throw new Error(`Roll number ${roll} already exists.`);

  if (cleanEmail) {
    const conflict = await lookupEmailLinkDoc(cleanEmail);
    if (conflict) throw new Error(`Email ${cleanEmail} is already linked to another account.`);
  }

  const studentId = `STU_${roll.replace(/[^A-Z0-9_-]/g, '_')}`;
  const authEmail = studentSyntheticAuthEmail(roll);

  let authProvisionNote = '';
  if (password) {
    const prov = await provisionAuthUserIsolated(authEmail, password, cleanName);
    if (!prov.ok) {
      authProvisionNote =
        prov.code === 'auth/operation-not-allowed'
          ? ' (Enable Email/Password in Firebase Console for password sign-in; Google Sign-In works immediately once a Gmail is linked.)'
          : ` (${prov.message})`;
    }
  }

  const nowIso = new Date().toISOString();
  const linkedEmails = cleanEmail
    ? [{ email: cleanEmail, displayName: '', verified: false, addedBy: actor?.id || 'admin', addedAt: nowIso, lastUsedAt: '' }]
    : [];

  const path = `${COLLECTIONS.STUDENTS}/${studentId}`;
  try {
    await setDoc(doc(db, COLLECTIONS.STUDENTS, studentId), {
      studentId,
      rollNumber: roll,
      name: cleanName,
      active: true,
      contactEmail: cleanEmail,
      linkedEmails,
      emailIndex: buildEmailIndex(linkedEmails),
      authEmail,
      uid: null,
      sessionEpoch: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLoginAt: null,
      createdBy: actor?.id || actor?.uid || 'admin',
    });
    if (cleanEmail) {
      await writeEmailLinkRecord({
        email: cleanEmail,
        ownerType: 'STUDENT',
        ownerId: studentId,
        rollNumber: roll,
        role: 'STUDENT',
        verified: false,
        addedBy: actor?.id || 'admin',
      });
    }
    invalidateFirestoreCache('students');
    invalidateFirestoreCache('email_links');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'student.create', roll, 'OK', cleanName);
    return { student: mapStudentDoc(await getDoc(doc(db, COLLECTIONS.STUDENTS, studentId))), authProvisionNote };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateStudentInFirestore({ studentId, rollNumber, name }, actor = {}) {
  const path = `${COLLECTIONS.STUDENTS}/${studentId}`;
  try {
    const ref = doc(db, COLLECTIONS.STUDENTS, studentId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Student not found.');
    const cur = mapStudentDoc(snap);
    const nextRoll = rollNumber !== undefined ? normalizeRoll(rollNumber) : cur.rollNumber;
    const nextName = name !== undefined ? String(name).trim().slice(0, 80) : cur.name;
    if (!nextRoll || !nextName) throw new Error('Roll number and name are required.');

    if (nextRoll !== cur.rollNumber) {
      const dup = await findStudentByRoll(nextRoll);
      if (dup && dup.studentId !== studentId) {
        throw new Error(`Roll number ${nextRoll} is already assigned to ${dup.name}.`);
      }
    }

    await updateDoc(ref, {
      rollNumber: nextRoll,
      name: nextName,
      updatedAt: serverTimestamp(),
    });
    if (nextRoll !== cur.rollNumber) {
      for (const entry of cur.linkedEmails || []) {
        await writeEmailLinkRecord({
          email: entry.email,
          ownerType: 'STUDENT',
          ownerId: studentId,
          rollNumber: nextRoll,
          role: 'STUDENT',
          displayName: entry.displayName || '',
          verified: Boolean(entry.verified),
          addedBy: entry.addedBy || 'admin',
        });
      }
    }
    invalidateFirestoreCache('students');
    invalidateFirestoreCache('email_links');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'student.update', nextRoll, 'OK', nextName);
    return mapStudentDoc(await getDoc(ref));
  } catch (err) {
    if (err instanceof Error && (err.message.includes('not found') || err.message.includes('already assigned') || err.message.includes('required'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setStudentActiveInFirestore({ studentId, active }, actor = {}) {
  const path = `${COLLECTIONS.STUDENTS}/${studentId}`;
  try {
    const ref = doc(db, COLLECTIONS.STUDENTS, studentId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Student not found.');
    const cur = mapStudentDoc(snap);
    const nextEpoch = !active ? (cur.sessionEpoch || 0) + 1 : cur.sessionEpoch || 0;
    await updateDoc(ref, {
      active: Boolean(active),
      sessionEpoch: nextEpoch,
      updatedAt: serverTimestamp(),
    });
    if (cur.uid) {
      await updateDoc(doc(db, COLLECTIONS.USERS, cur.uid), {
        active: Boolean(active),
        sessionEpoch: nextEpoch,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    invalidateFirestoreCache('students');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, active ? 'student.reactivate' : 'student.deactivate', cur.rollNumber, 'OK', '');
    return mapStudentDoc(await getDoc(ref));
  } catch (err) {
    if (err instanceof Error && err.message.includes('not found')) throw err;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function importStudentsChunkInFirestore(rows, actor = {}) {
  const results = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] || {};
    try {
      const res = await createStudentInFirestore(
        { rollNumber: r.rollNumber, name: r.name, password: r.password || '', contactEmail: r.contactEmail || r.email || '' },
        actor,
      );
      results.push({ row: i + 1, ok: true, rollNumber: res.student.rollNumber });
    } catch (err) {
      results.push({
        row: i + 1,
        ok: false,
        rollNumber: normalizeRoll(r.rollNumber),
        error: err instanceof Error ? err.message : 'Import error.',
      });
    }
  }
  return results;
}

export async function linkStudentEmail(
  { studentId = null, rollNumber = null, email, displayName = '', verified = false, addedBy = 'admin', uid = '' },
  actor = {},
) {
  const normEmail = normalizeEmail(email);
  if (!isValidEmail(normEmail)) {
    return { ok: false, error: 'Please enter a valid email address (e.g. student@gmail.com).' };
  }

  let stu = null;
  if (studentId) {
    const snap = await getDoc(doc(db, COLLECTIONS.STUDENTS, studentId));
    if (snap.exists()) stu = mapStudentDoc(snap);
  }
  if (!stu && rollNumber) {
    stu = await findStudentByRoll(rollNumber);
  }
  if (!stu) {
    return { ok: false, error: `Student ${rollNumber || studentId || ''} not found.` };
  }

  const conflict = await lookupEmailLinkDoc(normEmail);
  if (conflict && conflict.ownerId && conflict.ownerId !== stu.studentId) {
    const ownerLabel = conflict.ownerType === 'ADMIN' ? `Admin ${conflict.username}` : `Roll ${conflict.rollNumber}`;
    return {
      ok: false,
      error: `This email (${normEmail}) is already linked to ${ownerLabel}. Remove it from that account first.`,
    };
  }

  const maxEmails = getPortalSettings().maxLinkedEmails || CONFIG.MAX_LINKED_EMAILS;
  const current = Array.isArray(stu.linkedEmails) ? [...stu.linkedEmails] : [];
  const idx = current.findIndex((e) => normalizeEmail(e.email) === normEmail);
  const nowIso = new Date().toISOString();

  let alreadyLinked = false;
  if (idx >= 0) {
    alreadyLinked = true;
    current[idx] = {
      ...current[idx],
      displayName: displayName || current[idx].displayName || '',
      verified: Boolean(verified || current[idx].verified),
      lastUsedAt: verified ? nowIso : current[idx].lastUsedAt || '',
    };
  } else {
    if (current.length >= maxEmails) {
      return {
        ok: false,
        error: `Maximum of ${maxEmails} Gmail accounts allowed per student. Remove one before adding another.`,
      };
    }
    current.push({
      email: normEmail,
      displayName: String(displayName || '').trim().slice(0, 120),
      verified: Boolean(verified),
      addedBy: String(addedBy || 'admin').slice(0, 60),
      addedAt: nowIso,
      lastUsedAt: verified ? nowIso : '',
    });
  }

  const path = `${COLLECTIONS.STUDENTS}/${stu.studentId}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId), {
      linkedEmails: current,
      emailIndex: buildEmailIndex(current),
      contactEmail: stu.contactEmail || normEmail,
      updatedAt: serverTimestamp(),
    });
    await writeEmailLinkRecord({
      email: normEmail,
      ownerType: 'STUDENT',
      ownerId: stu.studentId,
      rollNumber: stu.rollNumber,
      role: 'STUDENT',
      displayName: displayName || current.find((e) => e.email === normEmail)?.displayName || '',
      verified: Boolean(verified || current.find((e) => e.email === normEmail)?.verified),
      addedBy,
      uid,
    });
    invalidateFirestoreCache('students');
    invalidateFirestoreCache('email_links');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'student.linkEmail', stu.rollNumber, 'OK', normEmail);
    const updated = mapStudentDoc(await getDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId)));
    return { ok: true, alreadyLinked, student: updated, emails: updated.linkedEmails };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function unlinkStudentEmail({ studentId = null, rollNumber = null, email }, actor = {}) {
  const normEmail = normalizeEmail(email);
  if (!normEmail) return { ok: false, error: 'Email is required.' };

  let stu = null;
  if (studentId) {
    const snap = await getDoc(doc(db, COLLECTIONS.STUDENTS, studentId));
    if (snap.exists()) stu = mapStudentDoc(snap);
  }
  if (!stu && rollNumber) {
    stu = await findStudentByRoll(rollNumber);
  }
  if (!stu) return { ok: false, error: 'Student not found.' };

  const next = (stu.linkedEmails || []).filter((e) => normalizeEmail(e.email) !== normEmail);
  const nextPrimary = stu.contactEmail === normEmail ? next[0]?.email || '' : stu.contactEmail;

  const path = `${COLLECTIONS.STUDENTS}/${stu.studentId}`;
  try {
    await updateDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId), {
      linkedEmails: next,
      emailIndex: buildEmailIndex(next),
      contactEmail: nextPrimary,
      updatedAt: serverTimestamp(),
    });
    await deleteEmailLinkRecord(normEmail);
    invalidateFirestoreCache('students');
    invalidateFirestoreCache('email_links');
    QUOTA_STATS.writesExecuted += 1;
    void recordAuthAudit(actor, 'student.unlinkEmail', stu.rollNumber, 'OK', normEmail);
    const updated = mapStudentDoc(await getDoc(doc(db, COLLECTIONS.STUDENTS, stu.studentId)));
    return { ok: true, student: updated, emails: updated.linkedEmails };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAllEmailLinksFromFirestore({ q = '' } = {}, forceRefresh = false) {
  const cacheKey = 'email_links:all';
  let allRows = !forceRefresh ? getCached(cacheKey, 60000) : null;
  const path = COLLECTIONS.EMAIL_LINKS;
  try {
    if (!allRows) {
      const snap = await getDocs(query(collection(db, path), limit(1500)));
      QUOTA_STATS.readsExecuted += snap.docs.length;
      allRows = snap.docs.map((d) => {
        const data = d.data() || {};
        return {
          id: d.id,
          email: normalizeEmail(data.email),
          ownerType: data.ownerType || 'STUDENT',
          ownerId: data.ownerId || '',
          rollNumber: data.rollNumber || '',
          username: data.username || '',
          role: data.role || 'STUDENT',
          displayName: data.displayName || '',
          verified: Boolean(data.verified),
          addedBy: data.addedBy || 'admin',
          addedAt: toIsoString(data.createdAt) || '',
          updatedAt: toIsoString(data.updatedAt) || '',
        };
      });
      setCached(cacheKey, allRows, allRows.length);
    }
    const needle = String(q || '').trim().toLowerCase();
    const rows = allRows.filter((r) => {
      if (!r.email) return false;
      if (!needle) return true;
      return (
        r.email.includes(needle) ||
        r.rollNumber.toLowerCase().includes(needle) ||
        r.username.toLowerCase().includes(needle) ||
        r.addedBy.toLowerCase().includes(needle)
      );
    });
    rows.sort(
      (a, b) =>
        (a.rollNumber || a.username).localeCompare(b.rollNumber || b.username, undefined, { numeric: true }) ||
        a.email.localeCompare(b.email),
    );
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function bulkImportStudentEmailsToFirestore(rows, addedBy = 'admin_csv', actor = {}) {
  const results = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || {};
    const roll = normalizeRoll(row.rollNumber || row.roll);
    const email = normalizeEmail(row.email);
    if (!roll || !email) {
      results.push({ row: i + 1, roll, email, ok: false, error: 'Missing rollNumber or email.' });
      continue;
    }
    const res = await linkStudentEmail(
      {
        rollNumber: roll,
        email,
        displayName: row.displayName || '',
        verified: Boolean(row.verified),
        addedBy,
      },
      actor,
    );
    results.push({ row: i + 1, roll, email, ...res });
  }
  return results;
}

/**
 * One-click migration helper: imports existing Students and/or Admin accounts
 * from the legacy Google Apps Script store into Firestore (non-destructive merge).
 */
export async function syncAccountsFromGasToFirestore({ token, includeStudents = true, includeAdmins = false }, actor = {}) {
  if (!token) throw new Error('Connect the Apps Script backend session first to import existing accounts.');
  let studentsSynced = 0;
  let adminsSynced = 0;

  if (includeStudents) {
    let page = 1;
    let total = Infinity;
    while ((page - 1) * 100 < total) {
      const res = await gasCall('admin/students', { op: 'list', page, pageSize: 100 }, { token });
      const items = res.data?.items || [];
      total = Number(res.data?.total || items.length);
      if (!items.length) break;

      const batch = writeBatch(db);
      for (const st of items) {
        const studentId = st.studentId || `STU_${normalizeRoll(st.rollNumber)}`;
        const linked = Array.isArray(st.linkedEmails) ? st.linkedEmails : [];
        if (st.contactEmail && !linked.some((e) => normalizeEmail(e.email) === normalizeEmail(st.contactEmail))) {
          linked.unshift({
            email: normalizeEmail(st.contactEmail),
            displayName: '',
            verified: true,
            addedBy: 'gas_sync',
            addedAt: new Date().toISOString(),
            lastUsedAt: '',
          });
        }
        const slicedLinked = linked.slice(0, getPortalSettings().maxLinkedEmails);
        batch.set(
          doc(db, COLLECTIONS.STUDENTS, studentId),
          {
            studentId,
            rollNumber: normalizeRoll(st.rollNumber),
            name: String(st.name || st.rollNumber).slice(0, 80),
            active: st.active !== false,
            contactEmail: normalizeEmail(st.contactEmail || linked[0]?.email || ''),
            linkedEmails: slicedLinked,
            emailIndex: buildEmailIndex(slicedLinked),
            authEmail: studentSyntheticAuthEmail(st.rollNumber),
            sessionEpoch: 0,
            updatedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            createdBy: 'gas_sync',
          },
          { merge: true },
        );
        for (const e of linked) {
          if (e?.email) {
            const hash = await sha256Hex(normalizeEmail(e.email));
            batch.set(
              doc(db, COLLECTIONS.EMAIL_LINKS, hash),
              {
                email: normalizeEmail(e.email),
                ownerType: 'STUDENT',
                ownerId: studentId,
                rollNumber: normalizeRoll(st.rollNumber),
                role: 'STUDENT',
                displayName: e.displayName || '',
                verified: Boolean(e.verified),
                addedBy: e.addedBy || 'gas_sync',
                updatedAt: serverTimestamp(),
                createdAt: serverTimestamp(),
              },
              { merge: true },
            );
          }
        }
        studentsSynced += 1;
      }
      await batch.commit();
      page += 1;
    }
  }

  if (includeAdmins) {
    const existingSnap = await getDocs(query(collection(db, COLLECTIONS.ADMINS), limit(200)));
    const byUsername = new Map();
    existingSnap.docs.forEach((d) => {
      const m = mapAdminDoc(d);
      if (m?.username) byUsername.set(m.username, m);
    });

    const res = await gasCall('admin/accounts', { op: 'list' }, { token });
    const accounts = res.data?.accounts || [];
    const batch = writeBatch(db);
    for (const a of accounts) {
      const un = normalizeUsername(a.username);
      const existing = byUsername.get(un);
      const adminId = existing?.adminId || a.adminId || makeShortId('ADM');
      const email = normalizeEmail(a.contactEmail || existing?.contactEmail || '');
      const cleanAuthEmail = email || (existing?.authEmail && !existing.authEmail.endsWith('.vvm-lms.local') ? existing.authEmail : '');
      batch.set(
        doc(db, COLLECTIONS.ADMINS, adminId),
        {
          adminId,
          username: un,
          displayName: String(a.displayName || a.username).slice(0, 60),
          role: a.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
          active: a.active !== false,
          contactEmail: email,
          authEmail: cleanAuthEmail,
          sessionEpoch: existing?.sessionEpoch ?? 0,
          updatedAt: serverTimestamp(),
          ...(existing ? {} : { createdAt: serverTimestamp(), createdBy: 'gas_sync' }),
        },
        { merge: true },
      );
      if (email) {
        const hash = await sha256Hex(email);
        batch.set(
          doc(db, COLLECTIONS.EMAIL_LINKS, hash),
          {
            email,
            ownerType: 'ADMIN',
            ownerId: adminId,
            username: un,
            role: a.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
            displayName: a.displayName || a.username,
            verified: true,
            addedBy: 'gas_sync',
            updatedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
          },
          { merge: true },
        );
      }
      adminsSynced += 1;
    }
    if (accounts.length) await batch.commit();
  }

  void recordAuthAudit(actor, 'accounts.syncFromGas', 'firestore', 'OK', `students=${studentsSynced}, admins=${adminsSynced}`);
  return { studentsSynced, adminsSynced, tempHelper: generateTempPassword(8) };
}

/**
 * Reconciles newly verified Google emails from Apps Script admin accounts back into Firestore
 * without overwriting pending admin records. Intended to run automatically when a Super Admin views Admin Accounts.
 */
export async function reconcileGasAdminsIntoFirestore(fsAdmins = [], gasAccounts = [], actor = {}) {
  if (!Array.isArray(gasAccounts) || !gasAccounts.length) return false;
  const fsByUn = new Map();
  fsAdmins.forEach((a) => {
    if (a?.username) fsByUn.set(normalizeUsername(a.username), a);
  });

  let updatedAny = false;
  for (const ga of gasAccounts) {
    const un = normalizeUsername(ga.username);
    if (!un) continue;
    const gasEmail = normalizeEmail(ga.contactEmail || '');
    const fsMatch = fsByUn.get(un);
    if (!fsMatch) {
      const adminId = ga.adminId || makeShortId('ADM');
      await setDoc(
        doc(db, COLLECTIONS.ADMINS, adminId),
        {
          adminId,
          username: un,
          displayName: String(ga.displayName || un).slice(0, 60),
          role: ga.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
          active: ga.active !== false,
          contactEmail: gasEmail,
          authEmail: gasEmail,
          uid: ga.firebaseUid || null,
          sessionEpoch: Number(ga.sessionEpoch) || 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: null,
          createdBy: 'gas_reconcile',
        },
        { merge: true },
      ).catch(() => {});
      if (gasEmail) {
        await writeEmailLinkRecord({
          email: gasEmail,
          ownerType: 'ADMIN',
          ownerId: adminId,
          username: un,
          role: ga.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN',
          displayName: ga.displayName || un,
          verified: true,
          addedBy: actor?.id || 'gas_reconcile',
        }).catch(() => {});
      }
      updatedAny = true;
      continue;
    }

    const staleSynthetic = Boolean(fsMatch.authEmail && fsMatch.authEmail.endsWith('.vvm-lms.local'));
    const nextEmail = gasEmail || fsMatch.contactEmail || '';
    const needsUpdate = (gasEmail && fsMatch.contactEmail !== gasEmail) || staleSynthetic;
    if (needsUpdate) {
      await updateDoc(doc(db, COLLECTIONS.ADMINS, fsMatch.adminId), {
        contactEmail: nextEmail,
        authEmail: nextEmail,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      if (nextEmail) {
        await writeEmailLinkRecord({
          email: nextEmail,
          ownerType: 'ADMIN',
          ownerId: fsMatch.adminId,
          username: un,
          role: fsMatch.role,
          displayName: fsMatch.displayName || un,
          verified: true,
          addedBy: actor?.id || 'gas_reconcile',
        }).catch(() => {});
      }
      updatedAny = true;
    }
  }
  return updatedAny;
}
