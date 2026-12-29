import { badRequest } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { GSTIN, PAN } from '../masters/carrier.constants';
import { CARRIER_ROLES } from '../../constants/carrier.constants';
import { ROLES_WITH_LIMIT, SHIPPER_ROLES } from '../../constants/master.constants';

/** The top role of a new company's first admin: a shipper's logistics head, a carrier's owner. */
export const FIRST_ADMIN_ROLE = { SHIPPER: SHIPPER_ROLES[0], CARRIER: CARRIER_ROLES[0] } as const;

export interface CompanyProfileInput {
  name: string;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  phone: string | null;
}

/** Profile fields. With `partial`, only the keys present are checked (edit form). */
function profileFields(v: Validator, partial: boolean) {
  const out: Partial<CompanyProfileInput> = {};
  if (!partial || v.has('name')) out.name = v.text('name', 'the company name', { required: true, max: 120 }) ?? undefined;
  if (!partial || v.has('gstin')) {
    const s = v.text('gstin', 'the GSTIN', { required: true, max: 15 })?.toUpperCase().replace(/\s/g, '') ?? null;
    if (s && !GSTIN.test(s)) v.fail('gstin', 'Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.');
    out.gstin = s;
  }
  if (!partial || v.has('pan')) {
    const s = v.text('pan', 'the PAN', { max: 10 })?.toUpperCase().replace(/\s/g, '') ?? null;
    if (s && !PAN.test(s)) v.fail('pan', 'Enter a 10-character PAN, e.g. AABCK1234F.');
    out.pan = s;
  }
  if (!partial || v.has('address')) out.address = v.text('address', 'the address', { max: 300 });
  if (!partial || v.has('phone')) out.phone = v.phone('phone', 'the contact mobile');
  // A GSTIN holds the PAN in characters 3 to 12, so the two must agree when both are given.
  const gstin = out.gstin ?? null;
  if (gstin && out.pan && !v.fields.gstin && !v.fields.pan && gstin.slice(2, 12) !== out.pan) v.fail('pan', 'This PAN does not match the GSTIN.');
  return out;
}

/** Create form: the company and its first admin (invited, never given a password by staff). */
export function parseNewCompany(body: Record<string, unknown>) {
  const v = new Validator(body);
  const type = v.oneOf('type', 'a company type', ['SHIPPER', 'CARRIER'] as const);
  const profile = profileFields(v, false);
  const adminName = v.text('adminName', 'the admin name', { required: true, max: 80 });
  const adminEmail = v.email('adminEmail', 'the admin email', { required: true });
  const adminPhone = v.phone('adminPhone', 'the admin mobile');
  // Shipper approver roles carry an approval limit; the first admin must be given one.
  const limit = type === 'SHIPPER' && ROLES_WITH_LIMIT.includes(FIRST_ADMIN_ROLE.SHIPPER) ? v.money('approvalLimit', 'the approval limit', { required: true }) : null;
  v.done();
  return { type: type!, profile: profile as CompanyProfileInput, adminName: adminName!, adminEmail: adminEmail!, adminPhone, approvalLimit: limit, confirmDuplicateName: body.confirmDuplicateName === true };
}

/**
 * Approving a carrier a shipper added: its profile and first owner. Name and phone must be sent (phone may be blank), so
 * the verification note never vouches for a value staff did not see; any other field that is not sent keeps the value the
 * company already has. The result is checked like a new company, so a GSTIN is required. Staff never send a password, and
 * must say how they verified the carrier (kept as the audit reason).
 */
export function parseApproval(body: Record<string, unknown>, current: CompanyProfileInput) {
  const v = new Validator({ ...current, ...body });
  if (body.name === undefined) v.fail('name', 'Send the company name you verified.');
  if (body.phone === undefined) v.fail('phone', 'Send the contact mobile you verified, or leave it blank.');
  const profile = profileFields(v, false);
  const adminName = v.text('adminName', 'the owner name', { required: true, max: 80 });
  const adminEmail = v.email('adminEmail', 'the owner email', { required: true });
  const adminPhone = v.phone('adminPhone', 'the owner mobile');
  const verificationNote = v.text('verificationNote', 'how you verified this carrier', { required: true, max: 300 });
  v.done();
  return {
    profile: profile as CompanyProfileInput,
    adminName: adminName!,
    adminEmail: adminEmail!,
    adminPhone,
    verificationNote: verificationNote!,
    confirmDuplicateName: body.confirmDuplicateName === true,
  };
}

/** Edit form: profile fields only. Status changes only through suspend/reactivate. */
export function parseCompanyEdit(body: Record<string, unknown>) {
  if ('status' in body) throw badRequest('Status changes only by suspending or reactivating the account.', { status: 'Use suspend or reactivate.' });
  const v = new Validator(body);
  const data = profileFields(v, true);
  v.done();
  if (!Object.keys(data).length) throw badRequest('Nothing to change.');
  return data;
}

/** An LR or invoice series: a 2 to 6 character prefix and the next number (whole, 1 to 999999). */
export function parseSeriesBody(body: Record<string, unknown>) {
  const v = new Validator(body);
  const prefix = String(body.prefix ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(prefix)) v.fail('prefix', 'Use 2 to 6 letters or digits, for example KR.');
  const raw = body.nextNumber;
  const nextNumber = raw == null || raw === '' ? null : Number(raw);
  if (nextNumber != null && (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999)) v.fail('nextNumber', 'Enter a whole number from 1 to 999999.');
  v.done();
  return { prefix, nextNumber };
}
