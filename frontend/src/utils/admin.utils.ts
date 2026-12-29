import { API_URL, ApiError } from '@/lib/api';

/** Calls /api/platform/<path>. The staff session is an httpOnly cookie the browser sends itself (script never sees it); the tenant token is never sent. */
export async function adminApi<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}/platform${path}`, { ...init, headers, body, credentials: 'include' });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: 'HTTP_' + res.status, message: 'Something went wrong. Please try again.' });
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Field errors from an ApiError (the form shows each next to its field). */
export function fieldErrors(e: unknown): Record<string, string> {
  return (e instanceof ApiError && (e.body as { fields?: Record<string, string> }).fields) || {};
}

/** A message a person can act on: an unknown API route (server older than the page, or restarting) is not shown raw. */
export const errorText = (e: unknown) => {
  if (e instanceof ApiError && e.status === 404 && /No such API route/i.test(e.message)) return 'The admin service is not ready for this page yet (it may be restarting). Wait a minute and reload.';
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
};

/** "3 days ago" style for the last-activity column; empty becomes a dash. */
export function ago(iso: string | null): string {
  if (!iso) return '—';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  const d = Math.round(mins / 1440);
  return d < 60 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
