import { API_URL, tokenStore } from '@/lib/api';
import type { ChatDoc } from '@/types/assistant.types';

const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf', 'text/html': '.html' };

/** A safe file name: no path or odd characters, and the type from what the server sent. */
export const fileNameFor = (base: string, mime: string) => `${base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'document'}${EXT[mime.split(';')[0]!.trim()] ?? ''}`;

/**
 * Fetches an API document with the session token. 'view' opens it from a blob URL in a new tab (the tab is opened
 * first, in the tap itself, so a phone does not block it); 'download' saves it under `filename` instead.
 */
async function openDocument(path: string, asHtml: boolean, failure: string, mode: 'view' | 'download' = 'view', filename = 'document') {
  const win = mode === 'view' ? window.open('', '_blank') : null;
  try {
    const token = tokenStore.get();
    const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('not available');
    const blob = asHtml ? new Blob([await res.text()], { type: 'text/html' }) : await res.blob();
    const url = URL.createObjectURL(blob);
    if (mode === 'download') {
      const a = document.createElement('a');
      a.href = url;
      a.download = fileNameFor(filename, blob.type);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } else if (win) win.location.href = url;
    else window.open(url, '_blank');
  } catch {
    win?.close();
    alert(failure);
  }
}

/** A document of the chat: opened in a tab, or saved as a file. */
export const openChatDoc = (doc: Pick<ChatDoc, 'path' | 'html' | 'filename' | 'label'>, mode: 'view' | 'download') =>
  doc.path ? openDocument(doc.path, !!doc.html, `${doc.label} could not be ${mode === 'view' ? 'opened' : 'downloaded'}. Please try again.`, mode, doc.filename) : Promise.resolve();

/** Opens the printable LR in a new tab (the API needs the session token, so a plain link will not do). */
export const openCarrierLr = (loadId: string) =>
  openDocument(`/carrier/loads/${loadId}/lr`, true, 'The LR could not be opened. Please try again.');

/** Opens the uploaded POD photo in a new tab (fetched with the session token, shown from a blob URL). */
export const openCarrierPodPhoto = (loadId: string) =>
  openDocument(`/carrier/loads/${loadId}/pod/photo`, false, 'The POD photo could not be opened. Please try again.');

/** Opens the printable LR the carrier issued for a trip, in a new tab. */
export const openShipperLr = (tripId: string) =>
  openDocument(`/trips/${tripId}/lr`, true, 'The LR could not be opened. Please try again.');

/** Opens the POD photo the carrier uploaded for a trip, in a new tab. */
export const openShipperPodPhoto = (tripId: string) =>
  openDocument(`/trips/${tripId}/pod/photo`, false, 'The POD photo could not be opened. Please try again.');

/** Opens a photo taken at the drop (refusal, damage or the consignee's), for the carrier or the shipper. */
export const openDeliveryPhoto = (side: 'carrier' | 'shipper', tripId: string, photoId: string) =>
  openDocument(
    side === 'carrier'
      ? `/carrier/loads/${tripId}/delivery-photos/${photoId}`
      : `/trips/${tripId}/delivery-photos/${photoId}`,
    false,
    'The photo could not be opened. Please try again.',
  );

/** Opens the printable e-way bill of a trip, in a new tab. */
export const openShipperEwb = (tripId: string, ewbId: string) =>
  openDocument(`/trips/${tripId}/eway/${ewbId}/print`, true, 'The e-way bill could not be opened. Please try again.');

/** Opens the printable e-way bill of a load, for the carrier that owns it, in a new tab. */
export const openCarrierEwb = (loadId: string, ewbId: string) =>
  openDocument(`/carrier/loads/${loadId}/eway/${ewbId}/print`, true, 'The e-way bill could not be opened. Please try again.');

/** Opens the printable consolidated e-way bill of a load, in a new tab. */
export const openCarrierConsolidatedEwb = (loadId: string, cid: string) =>
  openDocument(
    `/carrier/loads/${loadId}/eway/consolidated/${cid}/print`,
    true,
    'The consolidated e-way bill could not be opened. Please try again.',
  );
