import { HttpError, badRequest } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { parseDelivered, parseException, parseTrackingEvent } from '../carrier/loads/load.validation';
import { POD_FILE_TYPES } from '../documents/pod-photo.service';

/**
 * What a driver may send. The carrier's own parsers are reused where they read the same fields; anything a
 * driver must not send (a fix, an extra cost, a photo link, an LR number) is never read.
 */

export const parseDriverEvent = parseTrackingEvent;
export const parseDriverDelivery = parseDelivered;

export const parseDriverProblem = ({ kind, description }: Record<string, unknown>) => ({
  ...parseException({ kind, description }),
  proposal: null,
});

/** The bytes a real file of each type starts with; WebP has its size between the two marks. */
const startsWith = (data: Buffer, bytes: number[], at = 0) => bytes.every((b, i) => data[at + i] === b);
function sniff(data: Buffer): string | null {
  if (startsWith(data, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(data, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (startsWith(data, [0x52, 0x49, 0x46, 0x46]) && startsWith(data, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** The signed-LR photo. Type and name come from the bytes, never from the phone's file name or content type. */
export function parseDriverPod(file: Express.Multer.File | undefined, body: Record<string, unknown>) {
  if (!file) throw badRequest('Add a photo of the signed LR.', { photo: 'Add a photo of the signed LR.' });
  const mimeType = sniff(file.buffer);
  if (!mimeType) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  const v = new Validator(body);
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  const ext = POD_FILE_TYPES[mimeType];
  return { photo: { data: file.buffer, ext, mimeType, fileName: `pod${ext}` }, remarks };
}
