import { Validator } from '../../validation/validator';
import { ADDRESS_KINDS } from '../../constants/master.constants';

/** Address form; with `partial`, only the fields present are read. */
export function parseAddress(body: Record<string, unknown>, partial: boolean) {
  const v = new Validator(body);
  const req = !partial;
  const out: Record<string, unknown> = {};
  if (req || v.has('name')) out.name = v.text('name', 'a short name, like "Ambattur DC"', { required: true, max: 60 });
  if (req || v.has('city')) out.city = v.text('city', 'the city', { required: true, max: 60 });
  if (req || v.has('line1')) out.line1 = v.text('line1', 'the street address', { required: true, max: 200 });
  if (req || v.has('kind')) out.kind = v.oneOf('kind', 'whether it is a pickup, drop or both', ADDRESS_KINDS);
  if (req || v.has('contactName')) out.contactName = v.text('contactName', 'the contact name', { max: 60 });
  if (req || v.has('contactPhone')) out.contactPhone = v.phone('contactPhone', 'the contact mobile');
  if (req || v.has('hours')) out.hours = v.text('hours', 'the working hours', { max: 40 });
  // Trucks per 1-hour pickup slot (loading bays). Empty means no limit.
  if (v.has('slotCapacity'))
    out.slotCapacity = body.slotCapacity === '' || body.slotCapacity == null ? null : v.int('slotCapacity', 'the trucks per slot', 1, 50);
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}
