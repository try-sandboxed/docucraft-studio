/**
 * Privacy-first, zero-backend global visitor counter.
 * Uses the free, stateless, CORS-enabled Abacus counting API (no cookies, no personal data).
 * Deduplicates refreshes within the same browser tab session using sessionStorage,
 * and falls back gracefully to localStorage if offline or blocked.
 */

const COUNTER_NAMESPACE = 'docucraft-studio-gaurav';
const COUNTER_KEY = 'visits';
const SESSION_FLAG = 'docucraft_visit_counted_v1';
const CACHE_KEY = 'docucraft_visit_count_cache_v1';

let inFlightPromise = null;

export function getCachedVisitorCount() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export async function trackAndGetVisitorCount() {
  if (inFlightPromise) return inFlightPromise;

  inFlightPromise = (async () => {
    let alreadyCounted = false;
    try {
      alreadyCounted = sessionStorage.getItem(SESSION_FLAG) === '1';
    } catch {
      alreadyCounted = false;
    }

    const endpoint = alreadyCounted ? 'get' : 'hit';
    const url = `https://abacus.jasoncameron.dev/${endpoint}/${COUNTER_NAMESPACE}/${COUNTER_KEY}`;

    try {
      const res = await fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const value = Number(data?.value);
      if (Number.isFinite(value) && value >= 0) {
        try {
          sessionStorage.setItem(SESSION_FLAG, '1');
          localStorage.setItem(CACHE_KEY, String(value));
        } catch {
          // Ignore storage quota / private mode restrictions
        }
        return { count: value, isGlobal: true };
      }
    } catch {
      // Fallback to local cached count if offline or blocked by ad-blocker
    }

    const cached = getCachedVisitorCount();
    if (cached !== null) {
      return { count: cached, isGlobal: false };
    }

    const fallbackVal = 1;
    try {
      localStorage.setItem(CACHE_KEY, String(fallbackVal));
    } catch {
      // Ignore
    }
    return { count: fallbackVal, isGlobal: false };
  })();

  try {
    return await inFlightPromise;
  } finally {
    inFlightPromise = null;
  }
}
