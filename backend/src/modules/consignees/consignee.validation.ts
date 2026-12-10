import { Validator } from '../../validation/validator';

export interface ConsigneeInput {
  name?: string;
  contactName?: string | null;
  email?: string | null;
  mobile?: string;
  altPhone?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string;
  postalCode?: string | null;
  deliveryNotes?: string | null;
  isActive?: boolean;
}

/**
 * Consignee master form. Only the essentials are required: the name and a mobile number. On an edit (`partial`)
 * only the fields sent are read and changed.
 */
export function parseConsignee(body: Record<string, unknown>, partial: boolean): ConsigneeInput {
  const v = new Validator(body);
  const out: ConsigneeInput = {};
  const want = (k: string) => !partial || v.has(k);
  if (want('name')) out.name = v.text('name', 'the consignee or company name', { required: true, max: 120 })!;
  if (want('contactName')) out.contactName = v.text('contactName', 'the contact person', { max: 80 });
  if (want('email')) out.email = v.email('email', 'the email');
  if (want('mobile')) out.mobile = v.phone('mobile', 'the mobile number', { required: true })!;
  if (want('altPhone')) out.altPhone = v.phone('altPhone', 'the alternate phone');
  if (want('line1')) out.line1 = v.text('line1', 'address line 1', { max: 160 });
  if (want('line2')) out.line2 = v.text('line2', 'address line 2', { max: 160 });
  if (want('city')) out.city = v.text('city', 'the city', { max: 80 });
  if (want('state')) out.state = v.text('state', 'the state', { max: 80 });
  if (want('country')) out.country = v.text('country', 'the country', { max: 60 }) ?? 'India';
  if (want('postalCode')) {
    out.postalCode = v.text('postalCode', 'the postal code', { max: 12 });
    if (out.postalCode && !/^[A-Za-z0-9 -]{3,12}$/.test(out.postalCode)) v.fail('postalCode', 'Enter a valid postal code, e.g. 560001.');
  }
  if (want('deliveryNotes')) out.deliveryNotes = v.text('deliveryNotes', 'the delivery location details', { max: 500 });
  if (v.has('isActive')) {
    if (typeof body.isActive !== 'boolean') v.fail('isActive', 'Send isActive as true or false.');
    else out.isActive = body.isActive;
  }
  if (out.mobile && out.altPhone && out.mobile === out.altPhone) v.fail('altPhone', 'The alternate phone is the same as the mobile.');
  v.done();
  return out;
}

export function parseLoginEmail(body: Record<string, unknown>) {
  const v = new Validator(body);
  const email = v.email('email', 'the sign-in email', { required: true });
  v.done();
  return email!;
}
