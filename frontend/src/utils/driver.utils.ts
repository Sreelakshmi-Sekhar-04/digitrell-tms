import { API_URL, ApiError, tokenStore } from '@/lib/api';

const NETWORK = { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." };

/** POSTs multipart form data (driver photo uploads use the field name `photo`) with the session token. */
export async function postForm<T>(path: string, form: FormData): Promise<T> {
  const token = tokenStore.get();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
  } catch {
    throw new ApiError(0, NETWORK);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      res.status,
      data?.error ?? { code: 'HTTP_' + res.status, message: 'Something went wrong. Please try again.' },
    );
  return data as T;
}

/** Opens a protected file (fetched with the token) in a new tab. */
export async function openProtectedFile(path: string): Promise<void> {
  const w = window.open('', '_blank');
  const token = tokenStore.get();
  try {
    const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('failed');
    const url = URL.createObjectURL(await res.blob());
    if (w) w.location.href = url;
  } catch {
    w?.close();
    throw new ApiError(0, { code: 'FILE', message: "The file couldn't be opened. Please try again." });
  }
}

/** Is a file within the 5 MB / type limits the server enforces? Returns an error message or ''. */
export function photoProblem(f: File | null | undefined): string {
  if (!f) return '';
  if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type)) return 'Use a JPG, PNG, WebP or PDF file.';
  if (f.size > 5 * 1024 * 1024) return 'The file is over 5 MB. Choose a smaller photo.';
  return '';
}
