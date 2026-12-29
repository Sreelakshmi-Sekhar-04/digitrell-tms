import { Validator } from '../../validation/validator';
import { CARRIER_PRIORITIES, GSTIN, PAN } from './carrier.constants';
import { toCarrierView, type CarrierRow } from './carrier.mapper';

/** Reads the shipper's own details for a carrier; every field optional. */
export function readDetails(v: Validator, body: Record<string, unknown>, partial: boolean) {
  const out: Record<string, string | number | null | boolean> = {};
  const take = (key: string, value: () => string | null) => {
    if (!partial || v.has(key)) out[key] = value();
  };
  take('contactName', () => v.text('contactName', 'the contact person', { max: 80 }));
  take('contactPhone', () => v.phone('contactPhone', "the contact person's mobile"));
  take('email', () => v.email('email', 'the email'));
  take('city', () => v.text('city', 'the city', { max: 60 }));
  take('address', () => v.text('address', 'the address', { max: 200 }));
  take('gstin', () => {
    const s = v.text('gstin', 'the GSTIN', { max: 15 })?.toUpperCase().replace(/\s/g, '') ?? null;
    if (s && !GSTIN.test(s)) v.fail('gstin', 'Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.');
    return s;
  });
  take('pan', () => {
    const s = v.text('pan', 'the PAN', { max: 10 })?.toUpperCase().replace(/\s/g, '') ?? null;
    if (s && !PAN.test(s)) v.fail('pan', 'Enter a 10-character PAN, e.g. AABCK1234F.');
    return s;
  });
  take('notes', () => v.text('notes', 'notes', { max: 300 }));
  take('freightPoNumber', () => v.text('freightPoNumber', 'the freight PO number', { max: 40 }));
  take('internalNote', () => v.text('internalNote', 'the internal note', { max: 300 }));
  // Most shipments per calendar month across all routes; empty = no limit.
  if (!partial || v.has('monthlyShipmentLimit')) {
    const raw = body.monthlyShipmentLimit;
    out.monthlyShipmentLimit =
      raw == null || String(raw).trim() === ''
        ? null
        : v.int('monthlyShipmentLimit', 'whole shipments per month', 1, 100000);
  }
  if (!partial || v.has('priority')) {
    const p = String(body.priority ?? 'NORMAL');
    if (!(CARRIER_PRIORITIES as readonly string[]).includes(p))
      v.fail('priority', 'Choose Preferred, Normal or Backup.');
    else out.priority = p;
  }
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  return out;
}

/** Add-carrier form: the company name and owner's mobile, plus the shipper's own details. */
export function parseNewCarrier(body: Record<string, unknown>) {
  const v = new Validator(body);
  const name = v.text('name', 'the carrier company name', { required: true, max: 80 });
  const phone = v.phone('phone', "the owner's mobile", { required: true });
  const details = readDetails(v, body, false);
  v.done();
  return { name: name!, phone: phone!, details };
}

/** Edit form for a carrier already in the list: own details plus (when allowed) name and mobile. */
export function parseCarrierUpdate(body: Record<string, unknown>, current: CarrierRow) {
  const v = new Validator(body);
  const details = readDetails(v, body, true);
  const identity: { name?: string; phone?: string } = {};
  const view = toCarrierView(current);
  const canEditIdentity = view.canEditIdentity;
  if (v.has('name') && body.name !== current.carrier.name) {
    if (!canEditIdentity) v.fail('name', 'The name is set by the carrier company and cannot be changed here.');
    else identity.name = v.text('name', 'the carrier company name', { required: true, max: 80 }) ?? undefined;
  }
  if (v.has('phone')) {
    const p = v.phone('phone', "the owner's mobile", { required: true });
    if (p && p !== current.carrier.phone) {
      if (!canEditIdentity)
        v.fail('phone', "The owner's mobile is set by the carrier company and cannot be changed here.");
      else identity.phone = p;
    }
  }
  if (details.isActive === false && current.isActive) {
    const lanes = view.approvedLanes;
    if (lanes)
      v.fail(
        'isActive',
        `Remove ${current.carrier.name} from its ${lanes} active lane${lanes > 1 ? 's' : ''} first, so no new quote requests go to it.`,
      );
  }
  v.done();
  return { details, identity };
}
