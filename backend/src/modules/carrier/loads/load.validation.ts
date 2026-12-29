import { ADVANCE_PURPOSES } from '../../../constants/carrier.constants';
import { DELIVERY_PHOTO_MAX, REFUSAL_CATEGORIES } from '../../../constants/delivery.constants';
import { TRACKING_EVENTS } from '../../../constants/trip.constants';
import { HttpError, badRequest } from '../../../errors/http-error';
import { POD_FILE_TYPES } from '../../documents/pod-photo.service';
import { Validator } from '../../../validation/validator';
import { readEwayBill, type LrEntry } from '../../documents/lr.service';
import { istToday } from '../../../utils/date.utils';
import { EXCEPTION_KINDS, FIX_KINDS } from '../../trips/exception.service';
import type { GiveInput } from '../execution/advance.service';
import type { ProposalInput } from '../execution/on-road.service';

const isoDateTime = (v: Validator, key: string, label: string, required = false) => {
  const s = v.text(key, label, { required, max: 40 });
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    v.fail(key, `Enter ${label} as a date and time.`);
    return null;
  }
  return d;
};

/** An optional override: `{ reason }` is required whenever one is sent. Failures are reported under `override`. */
function readOverride(v: Validator, raw: unknown) {
  if (raw == null || raw === false) return null;
  const ov = new Validator((raw as Record<string, unknown>) ?? {});
  const reason = ov.text('reason', 'the reason for the override', { required: true, max: 200 });
  if (ov.fields.reason) {
    v.fail('override', ov.fields.reason);
    return null;
  }
  return { reason: reason! };
}

/** A broadcast quote: amount required, the rest optional. Dates must be real and not wildly off. */
export function parseQuote(body: Record<string, unknown>) {
  const v = new Validator(body);
  const amount = v.money('amount', 'your rate', { required: true });
  const includes = v.text('includes', 'what is included', { max: 120 });
  const truckTypeOffered = v.text('truckTypeOffered', 'the truck type', { max: 40 });
  const canPickupAt = isoDateTime(v, 'canPickupAt', 'when you can pick up');
  const validUntil = isoDateTime(v, 'validUntil', 'how long the quote is valid');
  const note = v.text('note', 'the note', { max: 300 });
  let transitDays: number | null = null;
  if (body.transitDays != null && body.transitDays !== '') transitDays = v.int('transitDays', 'transit days', 1, 30);
  const now = Date.now();
  const YEAR = 366 * 24 * 3600 * 1000;
  if (canPickupAt && (canPickupAt.getTime() < now - 24 * 3600 * 1000 || canPickupAt.getTime() > now + YEAR))
    v.fail('canPickupAt', 'Pick up time looks wrong. Choose a date from today to the next 12 months.');
  if (validUntil && (validUntil.getTime() <= now || validUntil.getTime() > now + YEAR))
    v.fail('validUntil', 'Quote valid until must be in the future, within 12 months.');
  v.done();
  return { amount: amount!, includes, truckTypeOffered, canPickupAt, validUntil, transitDays, note };
}

/** A counter offer to the contract rate: proposed freight and reason required, extra charges and remarks optional. */
export function parseCounter(body: Record<string, unknown>) {
  const v = new Validator(body);
  const freight = v.money('freight', 'the proposed freight amount', { required: true });
  const reason = v.text('reason', 'the reason for the counter offer', { required: true, max: 200 });
  const additionalCharges = v.money('additionalCharges', 'the additional charges');
  const remarks = v.text('remarks', 'remarks', { max: 300 });
  v.done();
  return { freight: freight!, reason: reason!, additionalCharges, remarks };
}

/** Pass on the offer: optional reason. */
export function parseDecline(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'why you are passing', { max: 200 });
  v.done();
  return reason ?? undefined;
}

export function parseAssign(body: Record<string, unknown>) {
  const v = new Validator(body);
  const truckId = v.text('truckId', 'a truck', { required: true, max: 60 });
  const driverId = v.text('driverId', 'a driver', { required: true, max: 60 });
  const pickupEta = v.date('pickupEta', 'the ETA at pickup');
  const override = readOverride(v, body.override);
  v.done();
  return { truckId: truckId!, driverId: driverId!, pickupEta, override };
}

/** The e-way bill record sent with the LR (optional); a bad one is a 400 on its own. */
export function parseLrIssue(body: Record<string, unknown>) {
  const eway = readEwayBill(body.ewayBill);
  if (eway.error) throw badRequest(eway.error, { ewayBill: eway.error });
  const v = new Validator(body);
  const lr = readLrEntry(v, body, !!eway.value);
  v.done();
  return { ewayBill: eway.value, lr };
}

/**
 * What the carrier adds to the LR when issuing it: e-way bill validity, charged weight, booking branch
 * and remarks (seal number, handling). A field left out of the request stays as it was (reissue).
 */
export function readLrEntry(v: Validator, body: Record<string, unknown>, hasEway: boolean): LrEntry {
  const out: LrEntry = {};
  if (v.has('ewayValidUntil')) {
    const d = v.date('ewayValidUntil', 'the e-way bill validity');
    if (d && !hasEway) v.fail('ewayValidUntil', 'Enter the e-way bill number too.');
    else if (d && d.toISOString().slice(0, 10) < istToday())
      v.fail('ewayValidUntil', 'This e-way bill has expired. Check the date.');
    out.ewayValidUntil = d;
  }
  if (v.has('chargedWeightKg')) {
    const raw = body.chargedWeightKg;
    const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/,/g, ''));
    if (raw == null || raw === '') out.chargedWeightKg = null;
    else if (!Number.isFinite(n) || n <= 0 || n > 60000)
      v.fail('chargedWeightKg', 'Enter the charged weight in kg: more than 0 kg and at most 60,000 kg.');
    else out.chargedWeightKg = Math.round(n * 100) / 100;
  }
  if (v.has('branch')) out.branch = v.text('branch', 'the booking branch', { max: 40 });
  if (v.has('remarks')) out.remarks = v.text('remarks', 'the remarks', { max: 200 });
  return out;
}

export function parseLrReissue(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'why the LR is being voided', { required: true, max: 200 });
  const eway = readEwayBill(body.ewayBill);
  if (eway.error) v.fail('ewayBill', eway.error);
  const lr = readLrEntry(v, body, !!eway.value);
  v.done();
  return { reason: reason!, ewayBill: eway.value, lr };
}

/** The optional { category, note } that comes with a delayed ETA; the category list is checked by the reason service. */
export function readReason(v: Validator, raw: unknown): { category: string; note: string | null } | null {
  if (raw == null || raw === '') return null;
  const o = typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const category = typeof o.category === 'string' ? o.category.trim() : '';
  if (!category) {
    v.fail('category', 'Pick a reason from the list.');
    return null;
  }
  const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim() : null;
  return { category, note };
}

/** A driver step: REACHED_PICKUP, LOADED, LOCATION (needs location) or REACHED_DROP. */
export function parseTrackingEvent(body: Record<string, unknown>) {
  const v = new Validator(body);
  const type = v.oneOf('type', 'a step', TRACKING_EVENTS);
  const location = v.text('location', 'the location', { max: 80, required: body.type === 'LOCATION' });
  const eta = isoDateTime(v, 'eta', 'the ETA');
  const reason = readReason(v, body.reason);
  v.done();
  return { type: type!, location, eta, reason };
}

/** A driver's "running late": an optional new arrival time (ISO), its reason and where the truck is. */
export function parseArrival(body: Record<string, unknown>) {
  const v = new Validator(body);
  const eta = isoDateTime(v, 'eta', 'the new arrival time');
  const location = v.text('location', 'the location', { max: 80 });
  const reason = readReason(v, body.reason);
  v.done();
  return eta ? { eta, location, reason } : null;
}

export function parseDelivered(body: Record<string, unknown>) {
  const v = new Validator(body);
  const q = readQuantities(v, body);
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  const otp = v.text('otp', 'the delivery code', { max: 12 });
  v.done();
  return { ...q, remarks, otp };
}

/** Good, damaged and missing units at delivery (missing is optional: absent means none). */
export function readQuantities(v: Validator, body: Record<string, unknown>) {
  const goodQty = v.int('goodQty', 'units received in good order', 0, 1_000_000);
  const damagedQty = v.int('damagedQty', 'damaged units', 0, 1_000_000);
  const shortQty = body.shortQty == null || body.shortQty === '' ? 0 : v.int('shortQty', 'missing units', 0, 1_000_000);
  return { goodQty: goodQty!, damagedQty: damagedQty!, shortQty: shortQty! };
}

/** Delivery photos (refusal, damage, consignee): JPG, PNG or WebP, at most DELIVERY_PHOTO_MAX. */
export function readDeliveryPhotos(files: unknown) {
  const list = Array.isArray(files) ? (files as Express.Multer.File[]) : [];
  if (list.length > DELIVERY_PHOTO_MAX)
    throw new HttpError(400, 'TOO_MANY_FILES', `Attach at most ${DELIVERY_PHOTO_MAX} photos.`);
  return list.map((f) => {
    const ext = PHOTO_TYPES[f.mimetype];
    if (!ext) throw new HttpError(400, 'FILE_TYPE', 'Attach photos as JPG, PNG or WebP.');
    return { data: f.buffer, ext, mimeType: f.mimetype, fileName: f.originalname };
  });
}
const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

/** The consignee refused the delivery: { category, reason, remarks? } (photos come as files). */
export function parseRefusal(body: Record<string, unknown>) {
  const v = new Validator(body);
  const category = v.oneOf('category', 'why it was refused', REFUSAL_CATEGORIES);
  const reason = v.text('reason', 'what the consignee said', { required: true, max: 200 });
  const remarks = v.text('remarks', 'remarks', { max: 300 });
  v.done();
  return { category: category!, reason: reason!, remarks };
}

/** Reads a fix: { fix, label, newEta?, extraCost?, payer, swap?: { truckId, driverId, override?: { reason } } }. */
function readFix(v: Validator, raw: unknown, prefix = ''): ProposalInput | null {
  if (!raw || typeof raw !== 'object') {
    v.fail(prefix ? prefix.replace(/\.$/, '') : 'proposal', 'Describe the fix.');
    return null;
  }
  const o = raw as Record<string, unknown>;
  const p = new Validator(o);
  const fix = p.oneOf('fix', 'a fix', FIX_KINDS);
  const label = p.text('label', 'what the fix is', { required: true, max: 120 });
  const newEta = isoDateTime(p, 'newEta', 'the new ETA');
  const extraCost =
    o.extraCost != null && o.extraCost !== '' && Number(o.extraCost) !== 0 ? p.money('extraCost', 'the extra cost') : 0;
  const payer = p.oneOf('payer', 'who pays', ['CARRIER', 'SHIPPER'] as const);
  let swap: ProposalInput['swap'] = null;
  if (fix === 'SWAP') {
    const swRaw = (o.swap as Record<string, unknown> | undefined) ?? {};
    const sw = new Validator(swRaw);
    const truckId = sw.text('truckId', 'the truck to swap to', { required: true, max: 60 });
    const driverId = sw.text('driverId', 'the driver', { required: true, max: 60 });
    let override: { reason: string } | null = null;
    if (swRaw.override != null && swRaw.override !== false) {
      const ovv = new Validator((swRaw.override as Record<string, unknown>) ?? {});
      const reason = ovv.text('reason', 'the reason for the override', { required: true, max: 200 });
      if (ovv.fields.reason) sw.fields.override = ovv.fields.reason;
      else override = { reason: reason! };
    }
    for (const [k, m] of Object.entries(sw.fields)) p.fields[`swap.${k}`] = m;
    if (truckId && driverId) swap = { truckId, driverId, override };
  }
  for (const [k, m] of Object.entries(p.fields)) v.fail(prefix + k, m);
  return fix && label && payer ? { fix, label, newEta, extraCost: extraCost ?? 0, payer, swap } : null;
}

/** Report a problem on the road; the fix may come with it. */
export function parseException(body: Record<string, unknown>) {
  const v = new Validator(body);
  const kind = v.oneOf('kind', 'a problem type', EXCEPTION_KINDS);
  const description = v.text('description', 'what happened', { required: true, max: 200 });
  const proposal = body.proposal != null ? readFix(v, body.proposal, 'proposal.') : null;
  v.done();
  return { kind: kind!, description: description!, proposal };
}

/** The fix for an open problem (the whole body is the fix). */
export function parseProposal(raw: unknown) {
  const v = new Validator({});
  const proposal = readFix(v, raw, '');
  v.done();
  return proposal!;
}

/** The fix is done: optional newEta (ISO). */
export function parseResolve(body: Record<string, unknown>) {
  const v = new Validator(body);
  const newEta = isoDateTime(v, 'newEta', 'the new ETA');
  v.done();
  return { newEta };
}

/** Signed POD: the LR number on the signed copy, optional photo link, optional remarks. */
export function parsePod(body: Record<string, unknown>) {
  const v = new Validator(body);
  const lrNumber = v.text('lrNumber', 'the LR number on the signed copy', { required: true, max: 30 });
  const photoUrl = v.text('photoUrl', 'the photo link', { max: 500 });
  if (photoUrl && !/^https?:\/\//i.test(photoUrl))
    v.fail('photoUrl', 'Enter a link that starts with http:// or https://.');
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  return { lrNumber: lrNumber!, photoUrl, remarks };
}

/** Answer a claim: { accept: true } or { accept: false, note } . */
export function parseClaimResponse(body: Record<string, unknown>) {
  const v = new Validator(body);
  const note = v.text('note', 'a note', { max: 200 });
  if (typeof body.accept !== 'boolean') v.fail('accept', 'Send accept: true or false.');
  v.done();
  return { accept: body.accept === true, note };
}

/** Invoice: optional detention charge (amounts themselves are computed). */
export function parseInvoice(body: Record<string, unknown>) {
  const v = new Validator(body);
  const raw = body.detention;
  const detention = raw != null && raw !== '' && Number(raw) !== 0 ? v.money('detention', 'the detention charge') : 0;
  v.done();
  return { detention: detention ?? 0 };
}

export function parseApprovalDecision(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'a reason', { max: 200 });
  v.done();
  return reason;
}

/** The optional photo or PDF sent with the POD; a type that is not allowed is a 400. */
export function readPodPhoto(file: Express.Multer.File | undefined) {
  const ext = file ? POD_FILE_TYPES[file.mimetype] : undefined;
  if (file && !ext) throw new HttpError(400, 'FILE_TYPE', 'Upload a JPG, PNG, WebP or PDF file.');
  return file && ext ? { data: file.buffer, ext, mimeType: file.mimetype, fileName: file.originalname } : undefined;
}

// ---------- Driver advances ----------

export function parseAdvance(body: Record<string, unknown>) {
  const v = new Validator(body);
  const amount = v.money('amount', 'the advance amount', { required: true });
  const purpose = v.oneOf('purpose', 'what the advance is for', ADVANCE_PURPOSES);
  // CARRY_FORWARD is reserved; only UPI and cash can be given today.
  const mode = v.oneOf('mode', 'how you are paying', ['UPI', 'CASH'] as const);
  const reference = v.text('reference', 'the reference', { max: 60 });
  if (mode === 'UPI' && !reference && !v.fields.reference)
    v.fail('reference', 'Enter the UPI reference (UTR) of the payment.');
  const note = v.text('note', 'the note', { max: 200 });
  v.done();
  return { amount: amount!, purpose: purpose!, mode: mode!, reference, note } as GiveInput;
}

export function parseAdvanceReason(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'a reason', { required: true, max: 200 });
  v.done();
  return reason!;
}

export function parseReversal(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'a reason', { required: true, max: 200 });
  const mode = v.oneOf('mode', 'how the money came back', ['UPI', 'CASH'] as const);
  const reference = v.text('reference', 'the reference', { max: 60 });
  v.done();
  return { reason: reason!, mode: mode!, reference };
}
