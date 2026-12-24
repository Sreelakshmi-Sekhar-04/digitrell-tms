import { TRACKING_EVENTS } from '../../constants/trip.constants';
import { Validator } from '../../validation/validator';
import { EXCEPTION_KINDS, FIX_KINDS, type Proposal } from '../trips/exception.service';

const isoDateTime = (v: Validator, key: string, label: string, required = false) => {
  const s = v.text(key, label, { required });
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    v.fail(key, `Enter ${label} as an ISO date.`);
    return null;
  }
  return d;
};

/** Carrier agent: accept (`accept: true`) or pass (`accept: false`, optional `reason`). */
export function parseQuote(body: Record<string, unknown>) {
  const v = new Validator(body);
  const number = v.text('tripNumber', 'the shipment number', { required: true });
  const carrierId = v.text('carrierId', 'the carrier id', { required: true });
  const reason = v.text('reason', 'the reason', { max: 200 });
  if (typeof body.accept !== 'boolean') v.fail('accept', 'Send accept: true or false.');
  v.done();
  return { number: number!, carrierId: carrierId!, reason, accept: body.accept as boolean };
}

export function parseTruck(body: Record<string, unknown>) {
  const v = new Validator(body);
  const truckNumber = v.text('truckNumber', 'the truck number', { required: true, max: 20 });
  const driverName = v.text('driverName', 'the driver name', { required: true, max: 60 });
  const driverPhone = v.phone('driverPhone', 'the driver mobile', { required: true });
  const lrNumber = v.text('lrNumber', 'the LR number', { required: true, max: 30 });
  // Optional: without a number the stand-in generates through the mock provider where the invoices have their data.
  const ewayBillNumber = v.text('ewayBillNumber', 'the e-way bill number', { max: 30 });
  const ewayValidUntil = isoDateTime(v, 'ewayValidUntil', 'the e-way bill expiry');
  v.done();
  return {
    truckNumber: truckNumber!,
    driverName: driverName!,
    driverPhone: driverPhone!,
    lrNumber: lrNumber!,
    ewayBillNumber,
    ewayValidUntil,
  };
}

export function parseEvent(body: Record<string, unknown>) {
  const v = new Validator(body);
  const type = v.oneOf('type', 'an event type', TRACKING_EVENTS);
  const location = v.text('location', 'the location', { max: 80 });
  const eta = isoDateTime(v, 'eta', 'the ETA');
  v.done();
  return { type: type!, location, eta };
}

export function parseDelivered(body: Record<string, unknown>) {
  const v = new Validator(body);
  const goodQty = v.int('goodQty', 'units received in good order', 0, 1_000_000);
  const damagedQty = v.int('damagedQty', 'damaged units', 0, 1_000_000);
  const shortQty = body.shortQty == null ? 0 : v.int('shortQty', 'missing units', 0, 1_000_000);
  const remarks = v.text('remarks', 'remarks', { max: 200 });
  v.done();
  return { goodQty: goodQty!, damagedQty: damagedQty!, shortQty: shortQty!, remarks };
}

export function parsePod(body: Record<string, unknown>) {
  const v = new Validator(body);
  const remarks = v.text('remarks', 'remarks read from the POD', { max: 200 });
  const photoUrl = v.text('photoUrl', 'the photo link', { max: 500 });
  v.done();
  return { qrMatched: body.qrMatched !== false, remarks, photoUrl };
}

export function parseClaimResponse(body: Record<string, unknown>) {
  const v = new Validator(body);
  const note = v.text('note', 'a note', { max: 200 });
  v.done();
  return { accept: body.accept === true, note };
}

export function parseInvoice(body: Record<string, unknown>) {
  const v = new Validator(body);
  const number = v.text('number', 'the invoice number', { required: true, max: 30 });
  const freight = v.money('freight', 'the freight amount', { required: true });
  const detention = body.detention ? v.money('detention', 'detention') : 0;
  const claimDeduction = body.claimDeduction ? v.money('claimDeduction', 'the claim deduction') : 0;
  const dueDate = isoDateTime(v, 'dueDate', 'the due date');
  v.done();
  return {
    number: number!,
    freight: freight!,
    detention: detention ?? 0,
    claimDeduction: claimDeduction ?? 0,
    dueDate,
  };
}

/** Reads an optional fix proposal: { fix, label, newEta?, extraCost, payer }. */
function readProposal(v: Validator, raw: unknown): Proposal | null {
  if (raw == null) return null;
  const p = new Validator(raw as Record<string, unknown>);
  const fix = p.oneOf('fix', 'a fix', FIX_KINDS);
  const label = p.text('label', 'what the fix is', { required: true, max: 120 });
  const newEta = p.text('newEta', 'the new ETA');
  const extraCost = (raw as Record<string, unknown>).extraCost ? p.money('extraCost', 'the extra cost') : 0;
  const payer = p.oneOf('payer', 'who pays', ['CARRIER', 'SHIPPER'] as const);
  for (const [k, m] of Object.entries(p.fields)) v.fail(`proposal.${k}`, m);
  return fix && label && payer
    ? {
        fix,
        label,
        newEta: newEta && !Number.isNaN(Date.parse(newEta)) ? new Date(newEta).toISOString() : null,
        extraCost: extraCost ?? 0,
        payer,
      }
    : null;
}

/** A problem on the road, optionally with the proposed fix. */
export function parseException(body: Record<string, unknown>) {
  const v = new Validator(body);
  const kind = v.oneOf('kind', 'a problem type', EXCEPTION_KINDS);
  const description = v.text('description', 'what happened', { required: true, max: 200 });
  const proposal = readProposal(v, body.proposal);
  v.done();
  return { kind: kind!, description: description!, proposal };
}

/** A (new) fix proposal: the whole body is the proposal. */
export function parseProposal(raw: unknown) {
  const v = new Validator({});
  const proposal = readProposal(v, raw);
  if (!proposal) v.fail('proposal', 'Send a complete proposal.');
  v.done();
  return proposal!;
}

export function parseResolve(body: Record<string, unknown>) {
  const v = new Validator(body);
  const truckNumber = v.text('truckNumber', 'the new truck number', { max: 20 });
  const eta = v.text('newEta', 'the new ETA');
  v.done();
  return { newEta: eta && !Number.isNaN(Date.parse(eta)) ? new Date(eta) : null, truckNumber };
}
