import { API_URL, tokenStore } from '@/lib/api';

/** Fetches an API document with the session token and opens it from a blob URL in a new tab. */
async function openDocument(path: string, asHtml: boolean, failure: string) {
  const win = window.open('', '_blank');
  try {
    const token = tokenStore.get();
    const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) throw new Error('not available');
    const blob = asHtml ? new Blob([await res.text()], { type: 'text/html' }) : await res.blob();
    const url = URL.createObjectURL(blob);
    if (win) win.location.href = url;
    else window.open(url, '_blank');
  } catch {
    win?.close();
    alert(failure);
  }
}

/** Opens the printable LR in a new tab (the API needs the session token, so a plain link will not do). */
export const openCarrierLr = (loadId: string) =>
  openDocument(`/carrier/loads/${loadId}/lr`, true, 'The LR could not be opened. Please try again.');

/** Opens the uploaded POD photo in a new tab (fetched with the session token, shown from a blob URL). */
export const openCarrierPodPhoto = (loadId: string) =>
  openDocument(`/carrier/loads/${loadId}/pod/photo`, false, 'The POD photo could not be opened. Please try again.');

/** Opens the printable LR the carrier issued for a trip, in a new tab. */
export const openShipperLr = (tripId: string) =>
  openDocument(`/trips/${tripId}/lr/print`, true, 'The LR could not be opened. Please try again.');

/** Opens the POD photo the carrier uploaded for a trip, in a new tab. */
export const openShipperPodPhoto = (tripId: string) =>
  openDocument(`/trips/${tripId}/pod/photo`, false, 'The POD photo could not be opened. Please try again.');

/** Opens a shipment file (receipt photo, POD page) from its API path, e.g. `/trips/<id>/files/<fileId>`. */
export const openShipperFile = (path: string) =>
  openDocument(path, false, 'The file could not be opened. Please try again.');
