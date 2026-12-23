import { FIRESTORE_DATABASE_ID, recordFirestoreCacheHit } from './firebase';

interface CacheEnvelope<T> {
  expiresAt: number;
  cachedAt: string;
  data: T;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

const STORAGE_PREFIX = `orliva_fs_cache_v1:${FIRESTORE_DATABASE_ID}:`;

export const CACHE_TTL_MS = {
  STORE_SETTINGS: 5 * 60 * 1000,
  CAMPAIGNS: 5 * 60 * 1000,
  PRODUCTS_PAGE: 3 * 60 * 1000,
  COUPONS: 3 * 60 * 1000,
  PAYMENT_SETTINGS: 5 * 60 * 1000,
  DASHBOARD_SUMMARY: 2 * 60 * 1000,
  PRODUCT_REVIEWS: 3 * 60 * 1000,
} as const;

export function getCachedFirestoreSlice<T>(key: string): T | null {
  const now = Date.now();
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem) {
    if (mem.expiresAt > now) {
      recordFirestoreCacheHit();
      return mem.data;
    }
    memoryCache.delete(key);
  }

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(`${STORAGE_PREFIX}${key}`);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEnvelope<T>;
        if (parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > now) {
          memoryCache.set(key, parsed);
          recordFirestoreCacheHit();
          return parsed.data;
        }
        window.sessionStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      }
    }
  } catch {
    // Ignore storage read errors
  }

  return null;
}

export function setCachedFirestoreSlice<T>(key: string, data: T, ttlMs: number): void {
  const entry: CacheEnvelope<T> = {
    expiresAt: Date.now() + Math.max(1000, ttlMs),
    cachedAt: new Date().toISOString(),
    data,
  };
  memoryCache.set(key, entry);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // Ignore sessionStorage quota overflow (in-memory cache remains active)
  }
}

export function invalidateFirestoreCache(prefixOrKey?: string): void {
  if (!prefixOrKey) {
    memoryCache.clear();
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        const keysToDelete: string[] = [];
        for (let i = 0; i < window.sessionStorage.length; i += 1) {
          const k = window.sessionStorage.key(i);
          if (k && k.startsWith(STORAGE_PREFIX)) {
            keysToDelete.push(k);
          }
        }
        for (const k of keysToDelete) window.sessionStorage.removeItem(k);
      }
    } catch {
      // Ignore storage errors
    }
    return;
  }

  for (const k of Array.from(memoryCache.keys())) {
    if (k === prefixOrKey || k.startsWith(prefixOrKey)) {
      memoryCache.delete(k);
    }
  }

  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const keysToDelete: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          const shortKey = k.slice(STORAGE_PREFIX.length);
          if (shortKey === prefixOrKey || shortKey.startsWith(prefixOrKey)) {
            keysToDelete.push(k);
          }
        }
      }
      for (const k of keysToDelete) window.sessionStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Deduplicates concurrent identical async Firestore requests (prevents StrictMode & multi-component duplicate reads).
 */
export async function deduplicateFirestoreRequest<T>(
  requestKey: string,
  fetcher: () => Promise<T>
): Promise<T> {
  const existing = inFlightRequests.get(requestKey) as Promise<T> | undefined;
  if (existing) {
    return existing;
  }
  const promise = fetcher().finally(() => {
    inFlightRequests.delete(requestKey);
  });
  inFlightRequests.set(requestKey, promise);
  return promise;
}
