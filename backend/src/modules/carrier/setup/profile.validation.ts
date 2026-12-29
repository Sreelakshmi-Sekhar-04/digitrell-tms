import type { Prisma } from '@prisma/client';
import { MAX_LR_TERMS } from '../../../constants/lr.constants';
import { GST_OPTIONS } from '../../../constants/carrier.constants';
import { Validator } from '../../../validation/validator';

/** `currentPan` reads the PAN already on the company (needed when only the TDS declaration is sent). */
export async function parseProfile(body: Record<string, unknown>, currentPan: () => Promise<string | null>) {
  const v = new Validator(body);
  const data: Prisma.CompanyUpdateInput = {};
  if (v.has('address')) data.address = v.text('address', 'the registered address', { max: 200 });
  if (v.has('gstin')) {
    const g = v.text('gstin', 'the GSTIN', { max: 15 });
    const gstin = g ? g.toUpperCase().replace(/\s/g, '') : null;
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin))
      v.fail('gstin', 'Enter the 15-character GSTIN, e.g. 33ABCDE1234F1Z5.');
    data.gstin = gstin;
  }
  if (v.has('transporterId')) {
    const t = v.text('transporterId', 'the transporter ID', { max: 15 });
    const tid = t ? t.toUpperCase().replace(/\s/g, '') : null;
    if (tid && !/^[0-9A-Z]{15}$/.test(tid)) v.fail('transporterId', 'Enter the 15-character transporter ID (TRANS ID).');
    data.transporterId = tid;
  }
  if (v.has('pan')) {
    const p = v.text('pan', 'the PAN', { max: 10 });
    const pan = p ? p.toUpperCase().replace(/\s/g, '') : null;
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) v.fail('pan', 'Enter the 10-character PAN, e.g. ABCDE1234F.');
    data.pan = pan;
  }
  // The PAN is part of the GSTIN (characters 3–12), so the two must agree.
  if (
    typeof data.gstin === 'string' &&
    typeof data.pan === 'string' &&
    !v.fields.gstin &&
    !v.fields.pan &&
    data.gstin.slice(2, 12) !== data.pan
  ) {
    v.fail('pan', 'This PAN does not match the GSTIN (characters 3 to 12).');
  }
  if (v.has('gstOption')) data.gstOption = v.oneOf('gstOption', 'GST option', GST_OPTIONS, { required: false });
  if (v.has('tdsDeclared')) {
    data.tdsDeclared = Boolean(body.tdsDeclared);
    data.tdsDeclaredAt = data.tdsDeclared ? new Date() : null;
  }
  if (v.has('bankAccountName')) data.bankAccountName = v.text('bankAccountName', 'the account name', { max: 100 });
  if (v.has('bankAccountNo')) {
    const a = v.text('bankAccountNo', 'the account number', { max: 18 });
    const acc = a ? a.replace(/\s/g, '') : null;
    if (acc && !/^\d{9,18}$/.test(acc)) v.fail('bankAccountNo', 'Enter the account number: 9 to 18 digits.');
    data.bankAccountNo = acc;
  }
  if (v.has('bankIfsc')) {
    const i = v.text('bankIfsc', 'the IFSC', { max: 11 });
    const ifsc = i ? i.toUpperCase().replace(/\s/g, '') : null;
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc))
      v.fail('bankIfsc', 'Enter the 11-character IFSC, e.g. HDFC0001234.');
    data.bankIfsc = ifsc;
  }
  if (data.bankAccountNo && !(data.bankIfsc ?? null) && !v.fields.bankIfsc)
    v.fail('bankIfsc', 'Enter the IFSC for this account.');
  if (data.tdsDeclared && !(data.pan ?? (await currentPan()))) {
    v.fail('tdsDeclared', 'The TDS declaration needs your PAN.');
  }

  v.done();
  return data;
}

/** The LR series: `cur` is the series as it stands now (locked once an LR has been issued). */
export function parseLrSeries(
  body: Record<string, unknown>,
  cur: { prefix: string; nextNumber: number; inUse: boolean } | null,
) {
  const v = new Validator(body);
  const prefix = String(body.prefix ?? '')
    .trim()
    .toUpperCase();
  if (!/^[A-Z0-9]{2,6}$/.test(prefix)) v.fail('prefix', 'Use 2 to 6 letters or digits, for example KR.');
  const rawNext = body.nextNumber;
  const nextNumber = rawNext == null || rawNext === '' ? null : Number(rawNext);
  if (nextNumber != null && (!Number.isInteger(nextNumber) || nextNumber < 1 || nextNumber > 999999)) {
    v.fail('nextNumber', 'Enter a whole number from 1 to 999999.');
  }
  if (cur?.inUse && (cur.prefix !== prefix || (nextNumber != null && nextNumber !== cur.nextNumber))) {
    v.fail('prefix', 'LRs have been issued, so the series is locked. Numbers are never reused.');
  }
  // Terms of carriage can change at any time, even once the series is locked; empty = the standard text.
  let terms: string | null | undefined;
  if (v.has('terms')) {
    const t = String(body.terms ?? '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
    if (t.length > MAX_LR_TERMS) v.fail('terms', `Keep the terms under ${MAX_LR_TERMS} characters.`);
    terms = t || null;
  }
  v.done();
  return { prefix, nextNumber, terms };
}
