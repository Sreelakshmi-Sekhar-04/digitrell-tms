import { Validator } from '../../validation/validator';

export interface ConsigneeInput {
  name?: string;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  altPhone?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string;
  postalCode?: string | null;
  deliveryNotes?: string | null;
  defaultAddressId?: string | null;
  isActive?: boolean;
}

/**
 * Consignee master form. Only the name is required, plus one way to reach them (mobile or email);
 * everything else is optional so a record can be saved from the booking form in a few seconds.
 */
export function parseConsignee(body: Record<string, unknown>, partial: boolean): ConsigneeInput {
  const v = new Validator(body);
  const out: ConsigneeInput = {};
  const want = (k: string) => !partial || v.has(k);
  if (want('name')) out.name = v.text('name', 'the consignee or company name', { required: true, max: 120 })!;
  if (want('contactName')) out.contactName = v.text('contactName', 'the contact person', { max: 80 });
  if (want('email')) out.email = v.email('email', 'the email');
  if (want('phone')) out.phone = v.phone('phone', 'the mobile number');
  if (want('altPhone')) out.altPhone = v.phone('altPhone', 'the alternate number');
  if (want('line1')) out.line1 = v.text('line1', 'address line 1', { max: 160 });
  if (want('line2')) out.line2 = v.text('line2', 'address line 2', { max: 160 });
  if (want('city')) out.city = v.text('city', 'the city', { max: 60 });
  if (want('state')) out.state = v.text('state', 'the state', { max: 60 });
  if (v.has('country')) out.country = v.text('country', 'the country', { max: 60 }) ?? 'India';
  if (want('postalCode')) {
    const pc = v.text('postalCode', 'the PIN code', { max: 10 });
    if (pc && !/^\d{6}$/.test(pc)) v.fail('postalCode', 'Enter the 6-digit PIN code.');
    out.postalCode = pc;
  }
  if (want('deliveryNotes')) out.deliveryNotes = v.text('deliveryNotes', 'the delivery location details', { max: 400 });
  if (v.has('defaultAddressId')) out.defaultAddressId = body.defaultAddressId ? String(body.defaultAddressId) : null;
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  if (!partial && !out.phone && !out.email && !v.fields.phone && !v.fields.email)
    v.fail('phone', 'Enter a mobile number or an email so the consignee can be reached.');
  v.done();
  return out;
}

/** The consignee chosen for a shipment (null clears it), with an optional reason for a change. */
export function parseConsigneeChoice(body: Record<string, unknown>) {
  const v = new Validator(body);
  const consigneeId = body.consigneeId ? String(body.consigneeId) : null;
  const reason = v.text('reason', 'the reason for the change', { max: 200 });
  v.done();
  return { consigneeId, reason };
}
