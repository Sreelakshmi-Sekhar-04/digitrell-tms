import { Validator } from '../../validation/validator';
import { ADDRESS_KINDS, INDIAN_STATES } from '../../constants/master.constants';
import { GSTIN } from './carrier.constants';

const STATE_NAMES = INDIAN_STATES.map((s) => s.name);
const PINCODE = /^[1-9]\d{5}$/;

/**
 * Location form (Master data > Locations); with `partial`, only the fields present are read. A location is
 * a pickup or delivery point with the consignee (or consignor) there: company name, optional GSTIN, state
 * and PIN code. The GSTIN must belong to the location's state.
 */
export function parseAddress(body: Record<string, unknown>, partial: boolean) {
  const v = new Validator(body);
  const req = !partial;
  const out: Record<string, unknown> = {};
  if (req || v.has('name')) out.name = v.text('name', 'a location name, like "Ambattur DC"', { required: true, max: 60 });
  if (req || v.has('kind')) out.kind = v.oneOf('kind', 'whether it is a pickup, delivery or both', ADDRESS_KINDS);
  if (req || v.has('consigneeName'))
    out.consigneeName = v.text('consigneeName', 'the company or consignee name', { required: true, max: 100 });
  if (req || v.has('gstin')) {
    const g = v.text('gstin', 'the GSTIN', { max: 20 })?.toUpperCase().replace(/[\s-]/g, '') ?? null;
    if (g && !GSTIN.test(g)) v.fail('gstin', 'Enter a 15-character GSTIN, e.g. 33AABCS1234F1Z5.');
    out.gstin = g;
  }
  if (req || v.has('contactName')) out.contactName = v.text('contactName', 'the contact person', { max: 60 });
  if (req || v.has('contactPhone')) out.contactPhone = v.phone('contactPhone', 'the mobile number');
  if (req || v.has('line1')) out.line1 = v.text('line1', 'the street address', { required: true, max: 200 });
  if (req || v.has('city')) out.city = v.text('city', 'the city', { required: true, max: 60 });
  if (req || v.has('state')) {
    const s = v.text('state', 'the state', { required: true, max: 60 });
    const match = s ? STATE_NAMES.find((n) => n.toLowerCase() === s.toLowerCase()) : undefined;
    if (s && !match) v.fail('state', 'Choose a state or union territory from the list.');
    out.state = match ?? s;
  }
  if (req || v.has('pincode')) {
    const p = v.text('pincode', 'the PIN code', { required: true, max: 10 })?.replace(/\s/g, '') ?? null;
    if (p && !PINCODE.test(p)) v.fail('pincode', 'Enter the 6-digit PIN code, e.g. 600058.');
    out.pincode = p;
  }
  if (v.has('hours')) out.hours = v.text('hours', 'the working hours', { max: 40 });
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}

/**
 * A GSTIN starts with the GST code of the state it is registered in. Checked against the location's state
 * once both are known (the stored state when the request changes only one of them).
 */
export function gstinStateError(gstin: unknown, state: unknown): string | null {
  if (typeof gstin !== 'string' || !gstin || typeof state !== 'string' || !state) return null;
  const st = INDIAN_STATES.find((s) => s.name === state);
  if (!st || st.gst.includes(gstin.slice(0, 2))) return null;
  const owner = INDIAN_STATES.find((s) => s.gst.includes(gstin.slice(0, 2)));
  return `This GSTIN is registered in ${owner?.name ?? 'another state'} (code ${gstin.slice(0, 2)}), not ${state}.`;
}
