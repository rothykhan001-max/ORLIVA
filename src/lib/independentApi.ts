export type RuntimeDataProvider = 'mysql' | 'firebase';

export interface RuntimeConfig {
  dataProvider: RuntimeDataProvider;
  authProvider: 'mysql_session' | 'firebase';
  mysqlConfigured: boolean;
  geminiConfigured: boolean;
  aiFeaturesEnabled: boolean;
  externalMediaStorage: boolean;
}

export interface MysqlSessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  userType: 'customer' | 'staff';
  emailVerified: boolean;
  adminRole: string | null;
  twoFactorEnabled: boolean;
  twoFactorVerified: boolean;
  sessionId: string;
}

let inMemoryCsrfToken = '';

export function setInMemoryCsrfToken(token: string) {
  inMemoryCsrfToken = token || '';
}

export function readCsrfCookie(): string {
  if (typeof document === 'undefined') return inMemoryCsrfToken;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === 'orliva_csrf') {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return inMemoryCsrfToken;
}

export async function independentFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrf = readCsrfCookie();
    if (csrf && !headers.has('X-CSRF-Token')) {
      headers.set('X-CSRF-Token', csrf);
    }
  }
  return fetch(input, {
    ...init,
    credentials: 'include',
    headers,
  });
}

export async function fetchRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await independentFetch('/api/runtime/config');
    if (!res.ok) throw new Error('Runtime config unavailable');
    const data = await res.json();
    return {
      dataProvider: data.dataProvider === 'mysql' ? 'mysql' : 'firebase',
      authProvider: data.authProvider === 'mysql_session' ? 'mysql_session' : 'firebase',
      mysqlConfigured: Boolean(data.mysqlConfigured),
      geminiConfigured: Boolean(data.geminiConfigured),
      aiFeaturesEnabled: data.aiFeaturesEnabled !== false,
      externalMediaStorage: data.externalMediaStorage !== false,
    };
  } catch {
    return {
      dataProvider: 'firebase',
      authProvider: 'firebase',
      mysqlConfigured: false,
      geminiConfigured: false,
      aiFeaturesEnabled: true,
      externalMediaStorage: true,
    };
  }
}

export async function fetchMysqlCurrentSession(): Promise<{
  authenticated: boolean;
  user: MysqlSessionUser | null;
  csrfToken?: string;
}> {
  const res = await independentFetch('/api/auth/me');
  if (!res.ok) return { authenticated: false, user: null };
  const data = await res.json();
  if (data.csrfToken) setInMemoryCsrfToken(String(data.csrfToken));
  return {
    authenticated: Boolean(data.authenticated && data.user),
    user: data.user || null,
    csrfToken: data.csrfToken,
  };
}
