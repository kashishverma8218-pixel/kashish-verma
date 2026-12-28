/**
 * Lightweight TTL-based localStorage read-through cache for non-sensitive public feeds.
 * Complements Firestore persistentLocalCache for instant offline-first startup without
 * storing secrets, tokens, or private user payloads.
 */

export interface FeedCacheEntry<T> {
  v: 1;
  savedAt: number;
  ttlMs: number;
  data: T;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_BYTES = 250_000;

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function resolveStorage(custom?: StorageLike | null): StorageLike | null {
  if (custom !== undefined) return custom;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // storage may be unavailable in restricted WebViews
  }
  return null;
}

export function readFeedCache<T>(
  key: string,
  options?: { now?: number; storage?: StorageLike | null }
): T | null {
  const storage = resolveStorage(options?.storage);
  if (!storage || !key) return null;
  const now = options?.now ?? Date.now();
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FeedCacheEntry<T>;
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.ttlMs !== 'number' ||
      !('data' in parsed)
    ) {
      storage.removeItem(key);
      return null;
    }
    if (now - parsed.savedAt > parsed.ttlMs) {
      storage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

export function writeFeedCache<T>(
  key: string,
  data: T,
  options?: { ttlMs?: number; now?: number; storage?: StorageLike | null }
): boolean {
  const storage = resolveStorage(options?.storage);
  if (!storage || !key) return false;
  const entry: FeedCacheEntry<T> = {
    v: 1,
    savedAt: options?.now ?? Date.now(),
    ttlMs: Math.max(1_000, options?.ttlMs ?? DEFAULT_TTL_MS),
    data,
  };
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length > MAX_CACHE_BYTES) {
      return false;
    }
    storage.setItem(key, serialized);
    return true;
  } catch {
    return false;
  }
}

export function clearFeedCache(
  key: string,
  options?: { storage?: StorageLike | null }
): void {
  const storage = resolveStorage(options?.storage);
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}
