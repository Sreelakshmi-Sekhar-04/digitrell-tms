import { Validator } from '../../validation/validator';
import { CONSIGNEE_CONTACT_ROLES, GST_REG_TYPES } from '../../constants/lr.constants';
import { CIN_RE, gstinProblem, normaliseId, panProblem } from '../../lib/tax-ids';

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
  legalName?: string | null;
  tradeName?: string | null;
  businessType?: string | null;
  gstRegType?: (typeof GST_REG_TYPES)[number];
  gstin?: string | null;
  pan?: string | null;
  cin?: string | null;
  otherRegistration?: string | null;
  designation?: string | null;
  area?: string | null;
  district?: string | null;
  paymentTerms?: string | null;
  deliveryWindow?: string | null;
  remarks?: string | null;
}

/**
 * Consignee master form. Only the name is required; everything else is optional so a record can be saved from the booking form in a few seconds.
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
  if (want('legalName')) out.legalName = v.text('legalName', 'the legal name', { max: 160 });
  if (want('tradeName')) out.tradeName = v.text('tradeName', 'the trade name', { max: 120 });
  if (want('businessType')) out.businessType = v.text('businessType', 'the business type', { max: 60 });
  if (v.has('gstRegType')) out.gstRegType = v.oneOf('gstRegType', 'GST registration type', GST_REG_TYPES) ?? 'REGULAR';
  if (want('gstin')) {
    const g = normaliseId(body.gstin);
    const problem = g ? gstinProblem(g) : null;
    if (problem) v.fail('gstin', problem);
    out.gstin = g;
  }
  if (want('pan')) {
    const p = normaliseId(body.pan);
    const problem = p ? panProblem(p, out.gstin) : null;
    if (problem) v.fail('pan', problem);
    out.pan = p;
  }
  if (want('cin')) {
    const c = normaliseId(body.cin);
    if (c && !CIN_RE.test(c)) v.fail('cin', 'Enter the 21-character CIN, e.g. U12345MH2010PTC123456.');
    out.cin = c;
  }
  if (want('otherRegistration')) out.otherRegistration = v.text('otherRegistration', 'the registration', { max: 80 });
  if (want('designation')) out.designation = v.text('designation', 'the designation', { max: 60 });
  if (want('area')) out.area = v.text('area', 'the area', { max: 80 });
  if (want('district')) out.district = v.text('district', 'the district', { max: 80 });
  if (want('paymentTerms')) out.paymentTerms = v.text('paymentTerms', 'the payment terms', { max: 120 });
  if (want('deliveryWindow')) out.deliveryWindow = v.text('deliveryWindow', 'the delivery window', { max: 120 });
  if (want('remarks')) out.remarks = v.text('remarks', 'the remarks', { max: 400 });
  if (v.has('defaultAddressId')) out.defaultAddressId = body.defaultAddressId ? String(body.defaultAddressId) : null;
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}

/** The consignee chosen for a shipment (null clears it), with an optional reason for a change. */
export function parseConsigneeChoice(body: Record<string, unknown>) {
  const v = new Validator(body);
  const consigneeId = body.consigneeId ? String(body.consigneeId) : null;
  const reason = v.text('reason', 'the reason for the change', { max: 200 });
  const locationId = body.locationId ? String(body.locationId) : null;
  const contactId = body.contactId ? String(body.contactId) : null;
  v.done();
  return { consigneeId, reason, locationId, contactId };
}

export interface LocationInput {
  name?: string;
  line1?: string;
  line2?: string | null;
  area?: string | null;
  city?: string;
  district?: string | null;
  state?: string | null;
  postalCode?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  instructions?: string | null;
  isActive?: boolean;
}

/** A delivery location of a consignee (an Address row of the shipper). Name, address line 1 and city are required. */
export function parseLocation(body: Record<string, unknown>, partial: boolean): LocationInput {
  const v = new Validator(body);
  const out: LocationInput = {};
  const want = (k: string) => !partial || v.has(k);
  if (want('name')) out.name = v.text('name', 'a name for this location', { required: true, max: 80 })!;
  if (want('line1')) out.line1 = v.text('line1', 'address line 1', { required: true, max: 160 })!;
  if (want('city')) out.city = v.text('city', 'the city', { required: true, max: 60 })!;
  if (want('line2')) out.line2 = v.text('line2', 'address line 2', { max: 160 });
  if (want('area')) out.area = v.text('area', 'the area', { max: 80 });
  if (want('district')) out.district = v.text('district', 'the district', { max: 80 });
  if (want('state')) out.state = v.text('state', 'the state', { max: 60 });
  if (want('postalCode')) {
    const pc = v.text('postalCode', 'the PIN code', { max: 10 });
    if (pc && !/^\d{6}$/.test(pc)) v.fail('postalCode', 'Enter the 6-digit PIN code.');
    out.postalCode = pc;
  }
  if (want('contactName')) out.contactName = v.text('contactName', 'the contact person', { max: 80 });
  if (want('contactPhone')) out.contactPhone = v.phone('contactPhone', 'the contact mobile number');
  if (want('instructions')) out.instructions = v.text('instructions', 'the instructions', { max: 400 });
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}

export interface ContactInput {
  role?: (typeof CONSIGNEE_CONTACT_ROLES)[number];
  name?: string;
  designation?: string | null;
  phone?: string | null;
  email?: string | null;
  isActive?: boolean;
}

/** A person at the consignee (receiving, accounts or other). Only the name is required. */
export function parseContact(body: Record<string, unknown>, partial: boolean): ContactInput {
  const v = new Validator(body);
  const out: ContactInput = {};
  const want = (k: string) => !partial || v.has(k);
  if (want('name')) out.name = v.text('name', 'the contact name', { required: true, max: 80 })!;
  if (want('role')) out.role = v.oneOf('role', 'role', CONSIGNEE_CONTACT_ROLES, { required: false }) ?? 'RECEIVING';
  if (want('designation')) out.designation = v.text('designation', 'the designation', { max: 60 });
  if (want('phone')) out.phone = v.phone('phone', 'the mobile number');
  if (want('email')) out.email = v.email('email', 'the email');
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}
