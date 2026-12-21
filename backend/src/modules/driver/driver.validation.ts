import { Validator } from '../../validation/validator';
import { badRequest, HttpError } from '../../errors/http-error';
import { EXPENSE_TYPES, LEAVE_MAX_DAYS_AHEAD, LEAVE_MAX_LENGTH_DAYS } from '../../constants/carrier.constants';
import { istToday } from '../../utils/date.utils';
import { UPI_RE } from '../carrier/fleet/fleet.constants';

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const asDay = (iso: string) => Math.floor(new Date(`${iso}T00:00:00.000Z`).getTime() / DAY);

/** An expense the driver adds (multipart text fields). Amount is a plain rupee figure. */
export function parseExpense(body: Record<string, unknown>) {
  const v = new Validator(body);
  const type = v.oneOf('type', 'what the expense was for', EXPENSE_TYPES);
  const amount = v.money('amount', 'the amount', { required: true });
  const note = v.text('note', 'the note', { max: 200 });
  v.done();
  return { type: type!, amount: amount!, note };
}

/** What the file really is, from its first bytes (JPG, PNG, WebP, PDF); null for anything else. */
function sniff(b: Buffer): { mime: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: '.png' };
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: '.webp' };
  if (b.length > 5 && b.toString('ascii', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: '.pdf' };
  return null;
}

/** The receipt or licence photo: required. The type is read from the bytes, not trusted from the upload's label. */
export function readReceipt(file: Express.Multer.File | undefined) {
  if (!file) throw badRequest('Take a photo of the receipt.', { receipt: 'Take a photo of the receipt.' });
  const kind = sniff(file.buffer);
  if (!kind) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  file.mimetype = kind.mime;
  return { file, ext: kind.ext };
}

export function parseUpi(body: Record<string, unknown>) {
  const v = new Validator(body);
  const u = v.text('upiId', 'your UPI ID', { required: true, max: 120 });
  if (u && !UPI_RE.test(u)) v.fail('upiId', 'Enter a UPI ID like ramesh@okaxis.');
  v.done();
  return u!.toLowerCase();
}

/** A leave request: whole days, today or later, up to 31 days long and 180 days ahead. */
export function parseLeaveRequest(body: Record<string, unknown>) {
  const from = typeof body.from === 'string' ? body.from : '';
  const to = typeof body.to === 'string' ? body.to : '';
  const fields: Record<string, string> = {};
  const today = asDay(istToday());
  if (!ISO.test(from) || Number.isNaN(asDay(from))) fields.from = 'Pick the first day of leave.';
  else if (asDay(from) < today) fields.from = 'Leave cannot start in the past.';
  else if (asDay(from) > today + LEAVE_MAX_DAYS_AHEAD) fields.from = 'Ask for leave within the next 6 months.';
  if (!ISO.test(to) || Number.isNaN(asDay(to))) fields.to = 'Pick the last day of leave.';
  if (!fields.from && !fields.to) {
    if (asDay(to) < asDay(from)) fields.to = 'The last day cannot be before the first day.';
    else if (asDay(to) - asDay(from) + 1 > LEAVE_MAX_LENGTH_DAYS)
      fields.to = `Ask for at most ${LEAVE_MAX_LENGTH_DAYS} days at a time.`;
  }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length > 200) fields.reason = 'Keep the reason under 200 characters.';
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);
  return { from, to, reason: reason || null };
}

/** `?month=YYYY-MM` (India calendar month); the current month when missing. */
export function parseMonth(q: unknown) {
  const s = typeof q === 'string' ? q : '';
  if (!s) return istToday().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) throw badRequest('Pick a month like 2026-12.', { month: 'Pick a month like 2026-12.' });
  return s;
}

/** `?from=&to=` day range for the history; the last 90 days when missing. */
export function parseRange(q: Record<string, unknown>) {
  const to = typeof q.to === 'string' && ISO.test(q.to) ? q.to : istToday();
  const from =
    typeof q.from === 'string' && ISO.test(q.from) ? q.from : new Date(asDay(to) * DAY - 89 * DAY).toISOString().slice(0, 10);
  if (asDay(from) > asDay(to)) throw badRequest('The start day is after the end day.', { from: 'Start must be before the end.' });
  if (asDay(to) - asDay(from) > 365) throw badRequest('Pick at most one year.', { from: 'Pick at most one year (366 days).' });
  return { from, to };
}

export function parseCancel(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'a reason', { max: 200 });
  v.done();
  return reason;
}
