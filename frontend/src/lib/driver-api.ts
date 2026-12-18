import { API_URL, ApiError } from '@/lib/api';

/** A weak connection can hang for ever: give up, so the driver can try again. A photo gets longer. */
const TIMEOUT_MS = 30_000;
const UPLOAD_TIMEOUT_MS = 5 * 60_000;

const offline = () => new ApiError(0, { code: 'NETWORK', message: 'No connection.' });

/** One call of the driver chat. The link token goes in a header; the signed-in user's token is never sent. */
async function call<T>(
  token: string,
  path: string,
  { json, ...init }: RequestInit & { json?: unknown },
  read: (res: Response) => Promise<T>,
): Promise<T> {
  // A mistyped link cannot always be put in a header; the server would answer the same.
  if (!/^[a-f0-9]{64}$/.test(token)) throw new ApiError(410, { code: 'LINK_ENDED', message: 'This link has ended.' });
  const headers = new Headers(init.headers);
  headers.set('X-Driver-Link', token);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), init.body ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/driver-chat${path}`, {
      ...init,
      headers,
      body: json === undefined ? init.body : JSON.stringify(json),
      cache: 'no-store',
      signal: abort.signal,
    });
    if (res.ok) return await read(res);
    const data = await res.json().catch(() => null);
    throw new ApiError(res.status, data?.error ?? { code: `HTTP_${res.status}`, message: 'Something went wrong.' });
  } catch (err) {
    // No answer, or one that was cut off on the way.
    throw err instanceof ApiError ? err : offline();
  } finally {
    clearTimeout(timer);
  }
}

export const driverApi = <T>(token: string, path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> =>
  call(token, path, init, (res) => res.json() as Promise<T>);

/** A page of the trip as HTML text, such as the LR. */
export const driverPage = (token: string, path: string): Promise<string> => call(token, path, {}, (res) => res.text());
