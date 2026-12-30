import { env } from '../config/env';

/** Result of one Wati call. `status` is 0 for a timeout, a network error or when not configured. */
export type WatiResult<T> = { ok: boolean; status: number; error: string | null; data: T | null };

const API_PREFIX = '/api/ext/v3';
const TIMEOUT_MS = 8000;
const MAX_RETRIES = 2;
const BACKOFF_MS = [500, 1500];
const RETRY_AFTER_CAP_MS = 10_000;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export type WatiProblem = 'MISSING_KEY' | 'MISSING_URL' | 'BAD_URL';

/** Checks the settings when they are used. BAD_URL: not https in production, not http(s) elsewhere, or a path other than "/". */
export function watiConfig(): { ok: true } | { ok: false; problem: WatiProblem } {
  if (!env.wati.apiKey) return { ok: false, problem: 'MISSING_KEY' };
  if (!env.wati.baseUrl) return { ok: false, problem: 'MISSING_URL' };
  try {
    const u = new URL(env.wati.baseUrl);
    const schemeOk = env.isProduction ? u.protocol === 'https:' : u.protocol === 'https:' || u.protocol === 'http:';
    if (!schemeOk || (u.pathname !== '/' && u.pathname !== '')) return { ok: false, problem: 'BAD_URL' };
  } catch {
    return { ok: false, problem: 'BAD_URL' };
  }
  return { ok: true };
}

/** Masks a phone number to its last four digits: `******1234`. */
export function maskPhone(p: string): string {
  const digits = String(p ?? '').replace(/\D/g, '');
  return `******${digits.slice(-4)}`;
}

const fail = <T>(status: number, error: string): WatiResult<T> => ({ ok: false, status, error, data: null });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function buildUrl(path: string, query?: Record<string, string | number>): string {
  const u = new URL(env.wati.baseUrl);
  u.pathname = `${API_PREFIX}${path}`;
  for (const [k, v] of Object.entries(query ?? {})) u.searchParams.set(k, String(v));
  return u.toString();
}

/** Error code for a non-2xx status. */
const httpError = (status: number) => (status === 429 ? 'RATE_LIMITED' : `HTTP_${status}`);

/** Seconds in Retry-After, as milliseconds capped at 10 s; null when absent or not a number. */
function retryAfterMs(res: Response): number | null {
  const n = Number(res.headers.get('retry-after'));
  return Number.isFinite(n) && n >= 0 && res.headers.get('retry-after') !== null ? Math.min(n * 1000, RETRY_AFTER_CAP_MS) : null;
}

/** One request, one log line (method, path, status, time; never the query, body or key). Returns the response or an error result. */
async function once(method: 'GET' | 'POST', path: string, query: Record<string, string | number> | undefined, body: unknown): Promise<{ res: Response } | { err: WatiResult<never> }> {
  const started = Date.now();
  let status = 0;
  try {
    const res = await fetch(buildUrl(path, query), {
      method,
      headers: {
        Authorization: `Bearer ${env.wati.apiKey}`,
        Accept: 'application/json',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    return { res };
  } catch (e) {
    const name = (e as { name?: string })?.name;
    return { err: fail(0, name === 'TimeoutError' || name === 'AbortError' ? 'TIMEOUT' : 'NETWORK') };
  } finally {
    // Only the path (never the query string, which could carry a phone number or ids).
    console.log(`wati ${method} ${path.split('?')[0]} ${status} ${Date.now() - started}ms`);
  }
}

/** Runs `attempt` with the GET retry policy: up to 2 retries on 429, 5xx or timeout. */
async function withRetries<T>(attempt: () => Promise<{ result: WatiResult<T>; retryAfter: number | null }>): Promise<WatiResult<T>> {
  for (let i = 0; ; i++) {
    const { result, retryAfter } = await attempt();
    const retryable = result.error === 'TIMEOUT' || result.error === 'RATE_LIMITED' || (result.status >= 500 && result.status <= 599);
    if (result.ok || !retryable || i >= MAX_RETRIES) return result;
    await sleep(retryAfter ?? BACKOFF_MS[i]);
  }
}

/** Reads a JSON body; a 200 carrying `success:false` is WATI_REJECTED. */
async function readJson<T>(res: Response): Promise<WatiResult<T>> {
  if (!res.ok) return fail(res.status, httpError(res.status));
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (data && typeof data === 'object' && (data as { success?: unknown }).success === false) return { ok: false, status: res.status, error: 'WATI_REJECTED', data: data as T };
  return { ok: true, status: res.status, error: null, data: data as T };
}

/** GET with retries (2 at most). Never throws. */
export async function watiGet<T>(path: string, query?: Record<string, string | number>): Promise<WatiResult<T>> {
  if (!watiConfig().ok) return fail(0, 'NOT_CONFIGURED');
  return withRetries<T>(async () => {
    const r = await once('GET', path, query, undefined);
    if ('err' in r) return { result: r.err as WatiResult<T>, retryAfter: null };
    const retryAfter = retryAfterMs(r.res);
    if (!r.res.ok) await r.res.arrayBuffer().catch(() => undefined);
    return { result: await readJson<T>(r.res), retryAfter };
  });
}

/** POST, never retried (a retry could send a message twice). Never throws. */
export async function watiPost<T>(path: string, body: unknown): Promise<WatiResult<T>> {
  if (!watiConfig().ok) return fail(0, 'NOT_CONFIGURED');
  const r = await once('POST', path, undefined, body);
  if ('err' in r) return r.err as WatiResult<T>;
  return readJson<T>(r.res);
}

/** Downloads a media file by message id (with retries). Stops reading past 5 MB: `TOO_LARGE`. */
export async function watiGetFile(messageId: string): Promise<WatiResult<{ buffer: Buffer; mimeType: string }>> {
  if (!watiConfig().ok) return fail(0, 'NOT_CONFIGURED');
  const path = `/conversations/messages/file/${encodeURIComponent(messageId)}`;
  return withRetries(async () => {
    const r = await once('GET', path, undefined, undefined);
    if ('err' in r) return { result: r.err, retryAfter: null };
    const res = r.res;
    const retryAfter = retryAfterMs(res);
    if (!res.ok) {
      await res.arrayBuffer().catch(() => undefined);
      return { result: fail(res.status, httpError(res.status)), retryAfter };
    }
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_FILE_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return { result: fail(res.status, 'TOO_LARGE'), retryAfter: null };
    }
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      const reader = res.body?.getReader();
      while (reader) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_FILE_BYTES) {
          await reader.cancel().catch(() => undefined);
          return { result: fail(res.status, 'TOO_LARGE'), retryAfter: null };
        }
        chunks.push(Buffer.from(value));
      }
    } catch (e) {
      // The 8 s limit also covers the body: a stalled download is a timeout (retried), not a network fault.
      const name = (e as { name?: string })?.name;
      return { result: fail(0, name === 'TimeoutError' || name === 'AbortError' ? 'TIMEOUT' : 'NETWORK'), retryAfter: null };
    }
    const mimeType = (res.headers.get('content-type') ?? 'application/octet-stream').split(';')[0].trim();
    return { result: { ok: true, status: res.status, error: null, data: { buffer: Buffer.concat(chunks), mimeType } }, retryAfter: null };
  });
}
