/**
 * Safe localStorage and sessionStorage wrappers with namespace prefixes
 * and automatic in-memory fallback.
 */

import { CONFIG } from './config.js';

const PREFIX = CONFIG.STORAGE_PREFIX;

const memoryFallback = {
  local: new Map(),
  session: new Map()
};

function getStorage(type) {
  try {
    const store = type === 'local' ? window.localStorage : window.sessionStorage;
    const testKey = `${PREFIX}__probe__`;
    store.setItem(testKey, '1');
    store.removeItem(testKey);
    return store;
  } catch {
    return null;
  }
}

export function setLocal(key, value) {
  const fullKey = `${PREFIX}${key}`;
  const serialized = JSON.stringify(value);
  const store = getStorage('local');
  if (store) {
    try {
      store.setItem(fullKey, serialized);
      return true;
    } catch {
      memoryFallback.local.set(fullKey, serialized);
      return false;
    }
  }
  memoryFallback.local.set(fullKey, serialized);
  return true;
}

export function getLocal(key, defaultValue = null) {
  const fullKey = `${PREFIX}${key}`;
  const store = getStorage('local');
  const raw = store ? store.getItem(fullKey) : (memoryFallback.local.get(fullKey) ?? null);
  if (raw === null) return defaultValue;
  try {
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

export function removeLocal(key) {
  const fullKey = `${PREFIX}${key}`;
  const store = getStorage('local');
  if (store) store.removeItem(fullKey);
  memoryFallback.local.delete(fullKey);
}

export function setSession(key, value) {
  const fullKey = `${PREFIX}${key}`;
  const serialized = JSON.stringify(value);
  const store = getStorage('session');
  if (store) {
    try {
      store.setItem(fullKey, serialized);
      return true;
    } catch {
      memoryFallback.session.set(fullKey, serialized);
      return false;
    }
  }
  memoryFallback.session.set(fullKey, serialized);
  return true;
}

export function getSession(key, defaultValue = null) {
  const fullKey = `${PREFIX}${key}`;
  const store = getStorage('session');
  const raw = store ? store.getItem(fullKey) : (memoryFallback.session.get(fullKey) ?? null);
  if (raw === null) return defaultValue;
  try {
    return JSON.parse(raw);
  } catch {
    return defaultValue;
  }
}

export function removeSession(key) {
  const fullKey = `${PREFIX}${key}`;
  const store = getStorage('session');
  if (store) store.removeItem(fullKey);
  memoryFallback.session.delete(fullKey);
}
