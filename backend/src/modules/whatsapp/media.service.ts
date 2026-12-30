import { storage } from '../../lib/storage';
import { watiGetFile } from '../../lib/wati';
import { POD_FILE_TYPES, POD_MAX_FILE } from '../documents/pod-photo.service';

/**
 * A photo or PDF a driver sends on WhatsApp. The type comes from the file's first bytes, never from what Wati says it is.
 * The bytes wait in storage (under the driver's own prefix) until the driver says what the file is; whoever does not claim
 * it in time, or says "Other", has it deleted. Wati's media link is never kept.
 */

export type Fetched = { ok: true; buffer: Buffer; mimeType: string; ext: string } | { ok: false; reason: 'FETCH_FAILED' | 'TOO_LARGE' | 'BAD_TYPE' };

/** What the file really is, among the types a POD or receipt may be (JPG, PNG, WebP, PDF); null for anything else. */
export function sniffMime(b: Buffer): string | null {
  const mime =
    b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? 'image/jpeg'
      : b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        ? 'image/png'
        : b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP'
          ? 'image/webp'
          : b.length > 5 && b.toString('ascii', 0, 5) === '%PDF-'
            ? 'application/pdf'
            : null;
  return mime && POD_FILE_TYPES[mime] ? mime : null;
}

/** Downloads the message's file and checks its size and real type. */
export async function fetchMedia(messageId: string): Promise<Fetched> {
  const r = await watiGetFile(messageId);
  if (!r.ok || !r.data) return { ok: false, reason: r.error === 'TOO_LARGE' ? 'TOO_LARGE' : 'FETCH_FAILED' };
  const { buffer } = r.data;
  if (buffer.length > POD_MAX_FILE) return { ok: false, reason: 'TOO_LARGE' };
  const mimeType = sniffMime(buffer);
  if (!mimeType) return { ok: false, reason: 'BAD_TYPE' };
  return { ok: true, buffer, mimeType, ext: POD_FILE_TYPES[mimeType]! };
}

/** Keeps the bytes while the driver answers. The key starts with `wa-<driver id>-`. */
export const storeTemp = (driverId: string, buffer: Buffer, ext: string) => storage.save(buffer, ext, `wa-${driverId}-`);
export const loadTemp = (key: string) => storage.read(key);
/** Removes a kept file; a file that is already gone is fine. */
export const dropTemp = (key: string) => storage.delete(key).catch(() => undefined);

/** The photo as uploadDriverPod takes it. */
export const podPhoto = (buffer: Buffer, mimeType: string, ext: string) => ({ data: buffer, ext, mimeType, fileName: `whatsapp-pod${ext}` });

/** The receipt as addExpense takes it: a multer-like file with the fields it and saveFile read. */
export const receiptFile = (buffer: Buffer, mimeType: string, ext: string) => ({
  file: { buffer, mimetype: mimeType, originalname: `whatsapp-receipt${ext}`, size: buffer.length } as Express.Multer.File,
  ext,
});

const AMOUNT = /^\s*(₹|rs\.?)?\s*\d{1,6}(\.\d{1,2})?\s*$/i;

/** A typed rupee amount ("850", "Rs. 850", "₹1200.50"), 1 to 100000; null for anything else. */
export function parseAmount(text: string): number | null {
  if (!AMOUNT.test(text)) return null;
  const n = Number(text.replace(/^\s*(₹|rs\.?)?\s*/i, '').trim());
  return n >= 1 && n <= 100000 ? n : null;
}
