import { API_URL, tokenStore } from '@/lib/api';

/** Fetches a protected file with the bearer token and opens it in a new tab. Returns an error message or null. */
export async function openProtectedFile(path: string): Promise<string | null> {
  // Open the tab first (inside the click) so pop-up blockers allow it.
  const tab = window.open('', '_blank');
  try {
    const token = tokenStore.get();
    const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('failed');
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return null;
  } catch {
    tab?.close();
    return 'The file could not be opened. Please try again.';
  }
}

export const qty = (n: number | null | undefined) => (n == null ? '—' : String(n));
