let activeUserRole = 'Central Administrator';
let activeCentreScope = 'All Centres';
let activeSessionToken: string | null = null;

export function setAuthSessionToken(token: string | null) {
  activeSessionToken = token;
}

export function getAuthSessionToken(): string | null {
  return activeSessionToken;
}

export function setApiAccessContext(role: string, scope: string) {
  activeUserRole = role || 'Central Administrator';
  activeCentreScope = scope || 'All Centres';
}

export function getApiAccessContext() {
  return { userRole: activeUserRole, centreScope: activeCentreScope };
}

const inFlightGets = new Map<string, Promise<unknown>>();
const shortCache = new Map<string, { expiresAt: number; value: unknown }>();

const CACHE_TTL_BY_PATH: Record<string, number> = {
  '/api/masters': 30_000,
  '/api/health': 15_000,
  '/api/deliverables': 30_000,
  '/api/ocr/engines': 5_000,
};

export function invalidateApiCache(prefix?: string) {
  if (!prefix) {
    shortCache.clear();
    return;
  }
  for (const key of shortCache.keys()) {
    if (key.includes(prefix)) shortCache.delete(key);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getCacheTtl(url: string): number {
  const pathOnly = url.split('?')[0];
  return CACHE_TTL_BY_PATH[pathOnly] || 0;
}

async function executeWithRetry<T>(url: string, init?: RequestInit): Promise<T> {
  const maxRetries = 4;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const headers = new Headers(init?.headers || {});
    if (activeSessionToken) {
      if (!headers.has('authorization')) headers.set('authorization', `Bearer ${activeSessionToken}`);
      if (!headers.has('x-session-token')) headers.set('x-session-token', activeSessionToken);
    }
    if (!headers.has('x-user-role')) headers.set('x-user-role', activeUserRole);
    if (!headers.has('x-centre-scope')) headers.set('x-centre-scope', activeCentreScope);

    try {
      const res = await fetch(url, { ...init, headers });
      const contentType = res.headers.get('content-type') || '';
      const text = await res.text();

      if (res.status === 429 || res.status === 502 || res.status === 503) {
        if (attempt < maxRetries) {
          const retryAfterSec = Number(res.headers.get('retry-after') || '0');
          const backoffMs =
            retryAfterSec > 0
              ? Math.min(8000, retryAfterSec * 1000)
              : Math.min(6500, 900 * Math.pow(1.85, attempt) + Math.round(Math.random() * 350));
          await sleep(backoffMs);
          continue;
        }
        throw new Error(
          res.status === 429
            ? 'RATE_LIMITED: Server proxy rate limit reached after retries. Please wait a few seconds.'
            : `Upstream proxy unavailable (HTTP ${res.status}).`
        );
      }

      if (!contentType.includes('application/json')) {
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 140) || 'Unexpected non-JSON response'}`);
      }

      const parsed = JSON.parse(text) as T & { error?: string };
      if (!res.ok) {
        throw new Error(parsed.error || `Request failed (${res.status})`);
      }
      return parsed;
    } catch (err) {
      lastError = err as Error;
      const msg = lastError.message || '';
      const isNetworkTransient =
        msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed');
      if (isNetworkTransient && attempt < maxRetries) {
        await sleep(800 * Math.pow(1.7, attempt));
        continue;
      }
      throw lastError;
    }
  }

  throw lastError || new Error('Request failed');
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  if (method !== 'GET') {
    const result = await executeWithRetry<T>(url, init);
    invalidateApiCache();
    return result;
  }

  const cacheKey = `${activeUserRole}|${activeCentreScope}|${url}`;
  const ttl = getCacheTtl(url);
  if (ttl > 0) {
    const cached = shortCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as T;
    }
  }

  const pending = inFlightGets.get(cacheKey);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = executeWithRetry<T>(url, init)
    .then((res) => {
      if (ttl > 0) {
        shortCache.set(cacheKey, { expiresAt: Date.now() + ttl, value: res });
      }
      return res;
    })
    .finally(() => {
      inFlightGets.delete(cacheKey);
    });

  inFlightGets.set(cacheKey, promise);
  return promise;
}
