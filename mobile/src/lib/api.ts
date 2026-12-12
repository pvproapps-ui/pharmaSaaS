import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

/** Same backend as pharmasmart.online */
export const API_URL: string = (Constants.expoConfig?.extra?.apiUrl as string) ?? 'https://pharmasmart.online/api';
export const WEB_URL = API_URL.replace(/\/api\/?$/, '');

const ACCESS = 'ps.access';
const REFRESH = 'ps.refresh';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let accessToken: string | null = null;
let onSignedOut: (() => void) | null = null;

export async function loadTokens() {
  accessToken = await SecureStore.getItemAsync(ACCESS);
  return { accessToken, refreshToken: await SecureStore.getItemAsync(REFRESH) };
}

export async function saveTokens(access: string, refresh: string) {
  accessToken = access;
  await SecureStore.setItemAsync(ACCESS, access);
  await SecureStore.setItemAsync(REFRESH, refresh);
}

export async function clearTokens() {
  accessToken = null;
  await SecureStore.deleteItemAsync(ACCESS);
  await SecureStore.deleteItemAsync(REFRESH);
}

export const setSignedOutHandler = (fn: () => void) => { onSignedOut = fn; };
export const getAccessToken = () => accessToken;

// The server rotates refresh tokens: share one refresh between concurrent 401s and store the new pair
let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const refreshToken = await SecureStore.getItemAsync(REFRESH);
      if (!refreshToken) return false;
      const r = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) });
      if (!r.ok) return false;
      const j = await r.json();
      await saveTokens(j.data.accessToken, j.data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** JSON API call with auth, one transparent token refresh, and readable errors */
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData; retry?: boolean; idempotencyKey?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  // Lets the server recognise a retry of the same request instead of creating a duplicate
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError(0, 'No internet connection');
  }

  if (res.status === 401 && opts.retry !== false && !path.startsWith('/auth/login')) {
    if (await refresh()) return api<T>(path, { ...opts, retry: false });
    await clearTokens();
    onSignedOut?.();
    throw new ApiError(401, 'Session expired — please sign in again');
  }

  let json: { success?: boolean; data?: T; message?: string } | null = null;
  try { json = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(res.status, json?.message || `Request failed (${res.status})`);
  return (json?.data ?? json) as T;
}
