import { changeFromPath, closeDataSync, currentSource, emitDataChange } from '@/lib/dataSync';
import { clearAssistantSnapshots, clearOfferStorage, clearSharedFeed } from '@/utils/assistant-persist.utils';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
export const TOKEN_KEY = 'dtms.token';

export interface ApiErrorBody {
  code: string;
  message: string;
  fields?: Record<string, string>;
}

/** Error thrown for any non-2xx response or network failure. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public body: ApiErrorBody,
  ) {
    super(body.message);
  }
}

export const tokenStore = {
  get: () => {
    try {
      return window.localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string) => {
    clearAssistantSnapshots();
    clearSharedFeed();
    try {
      window.localStorage.setItem(TOKEN_KEY, t);
    } catch {
      /* private mode: session lasts this tab */
    }
  },
  clear: () => {
    closeDataSync();
    clearAssistantSnapshots();
    clearOfferStorage();
    try {
      window.localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

/** One place that turns a non-2xx response into an ApiError (401 included), shared by `api` and `apiStream`. */
async function errorFrom(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => null);
  return new ApiError(
    res.status,
    data?.error ?? { code: 'HTTP_' + res.status, message: 'Something went wrong. Please try again.' },
  );
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = tokenStore.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(init.json);
  }
  const write = !!init.method && init.method.toUpperCase() !== 'GET';
  const source = path.startsWith('/assistant/') ? 'chat' : currentSource(); // decided when the request starts: a chat step stays a chat step
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers, body });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." });
  }
  if (!res.ok) throw await errorFrom(res);
  if (write) {
    // A successful write: tell the open pages and the chat to read again (reads never emit).
    const change = changeFromPath(path, source);
    if (change) emitDataChange(change);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json().catch(() => null)) as T;
}

/** Downloads a file from the API (e.g. a CSV export) with the session token. */
export async function download(path: string, filename: string) {
  const token = tokenStore.get();
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok)
    throw new ApiError(res.status, {
      code: 'HTTP_' + res.status,
      message: 'The export could not be prepared. Please try again.',
    });
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Sends a file's raw bytes (bulk upload check/import) with the session token; same errors as `api`. */
export async function upload<T>(path: string, file: File): Promise<T> {
  return api<T>(path, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
}

/** POSTs JSON and saves the file that comes back (e.g. a problems report). */
export async function downloadPost(path: string, json: unknown, filename: string) {
  const token = tokenStore.get();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(json) });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." });
  }
  if (!res.ok)
    throw new ApiError(res.status, {
      code: 'HTTP_' + res.status,
      message: 'The file could not be prepared. Please try again.',
    });
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * POSTs JSON and returns the raw response so the caller can read a text/event-stream body.
 * Errors before streaming starts are parsed exactly like `api`; pass an AbortSignal to cancel.
 */
export async function apiStream(path: string, json: unknown, signal?: AbortSignal): Promise<Response> {
  const headers = new Headers({ 'Content-Type': 'application/json', Accept: 'text/event-stream' });
  const token = tokenStore.get();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method: 'POST', headers, body: JSON.stringify(json), signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." });
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}

/** Uploads one file as multipart `file` with progress (fetch cannot report upload progress). */
export function uploadFile<T>(
  path: string,
  file: File,
  onProgress?: (pct: number) => void,
): { promise: Promise<T>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<T>((resolve, reject) => {
    xhr.open('POST', `${API_URL}${path}`);
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () =>
      reject(new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." }));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    xhr.onload = () => {
      let data: any = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else
        reject(
          new ApiError(
            xhr.status,
            data?.error ?? { code: 'HTTP_' + xhr.status, message: 'Something went wrong. Please try again.' },
          ),
        );
    };
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
