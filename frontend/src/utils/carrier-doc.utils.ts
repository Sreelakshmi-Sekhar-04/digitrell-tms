import { API_URL, ApiError, tokenStore } from '@/lib/api';
import { ALL_PAPERS, DOC_FILE_MAX, DOC_FILE_TYPES, PAPERS } from '@/constants/carrier.constants';
import type { DocPick } from '@/types/carrier.types';

/** Client-side check; the API enforces the same rules. Returns an error message or ''. */
export function checkDocFile(f: File): string {
  if (!DOC_FILE_TYPES.includes(f.type)) return 'Upload a JPG, PNG, WebP or PDF file.';
  if (f.size > DOC_FILE_MAX) return 'That file is over 5 MB. Upload a smaller photo or PDF.';
  return '';
}

export const authHeader = (): Record<string, string> => {
  const token = tokenStore.get();
  return token ? { Authorization: `Bearer ${token}` } : {};
};

/** Uploads one paper for a saved truck. Throws ApiError with the server's message. */
export async function uploadTruckDoc(
  truckId: string,
  docKey: string,
  file: File,
): Promise<{ fileName: string; uploadedAt: string }> {
  const body = new FormData();
  body.append('file', file);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/carrier/trucks/${truckId}/documents/${docKey}`, {
      method: 'POST',
      body,
      headers: authHeader(),
    });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: "Can't reach the server. Check your connection and try again." });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok)
    throw new ApiError(
      res.status,
      data?.error ?? { code: 'HTTP_' + res.status, message: 'The upload failed. Please try again.' },
    );
  return data.document;
}

export async function removeTruckDoc(truckId: string, docKey: string) {
  const res = await fetch(`${API_URL}/carrier/trucks/${truckId}/documents/${docKey}`, {
    method: 'DELETE',
    headers: authHeader(),
  });
  if (!res.ok)
    throw new ApiError(res.status, {
      code: 'HTTP_' + res.status,
      message: 'The file could not be removed. Please try again.',
    });
}

/** Opens the stored paper in a new tab (the API needs the session token, so a plain link will not do). */
export async function viewTruckDoc(truckId: string, docKey: string) {
  const win = window.open('', '_blank');
  try {
    const res = await fetch(`${API_URL}/carrier/trucks/${truckId}/documents/${docKey}/file`, { headers: authHeader() });
    if (!res.ok) throw new Error('not available');
    const url = URL.createObjectURL(await res.blob());
    if (win) win.location.href = url;
    else window.open(url, '_blank');
  } catch {
    win?.close();
    alert('The file could not be opened. Please try again.');
  }
}

/**
 * Guesses which paper a file is from its name. This mapping step is what the AI reader will later
 * automate (classify the paper, read the date).
 */
export function guessPaper(name: string): string {
  const n = name.toLowerCase();
  if (/insur|policy/.test(n)) return 'insuranceExpiry';
  if (/permit/.test(n)) return 'permitExpiry';
  if (/puc|pollution/.test(n)) return 'pucExpiry';
  if (/fitness|(^|[^a-z])fc([^a-z]|$)/.test(n)) return 'fitnessExpiry';
  if (/registration|(^|[^a-z])rc([^a-z]|$)/.test(n)) return 'rcExpiry';
  return '';
}

/** The doc keys a pick stands for. */
export const pickKeys = (p: DocPick): string[] =>
  p.paper === ALL_PAPERS ? PAPERS.map((x) => x.key as string) : p.paper ? [p.paper] : [];

/** '' when the picks can be uploaded; otherwise what the carrier must fix. */
export function validatePicks(picks: DocPick[]): string {
  if (picks.some((p) => !p.paper)) return 'Choose which paper each file is.';
  const seen = new Set<string>();
  for (const p of picks) {
    for (const k of pickKeys(p)) {
      if (seen.has(k))
        return `More than one file is marked as ${PAPERS.find((x) => x.key === k)!.label}. Each paper can have one file.`;
      seen.add(k);
    }
  }
  return '';
}

/** Uploads every pick for a saved truck ("all papers" is stored against all five). Returns labels that failed. */
export async function uploadPicks(truckId: string, picks: DocPick[]) {
  const done: Record<string, { fileName: string; uploadedAt: string }> = {};
  const failed: string[] = [];
  for (const p of picks) {
    for (const k of pickKeys(p)) {
      try {
        done[k] = await uploadTruckDoc(truckId, k, p.file);
      } catch {
        failed.push(PAPERS.find((x) => x.key === k)!.label);
      }
    }
  }
  return { done, failed };
}
