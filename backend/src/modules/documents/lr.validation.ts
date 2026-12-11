import { Prisma } from '@prisma/client';
import {
  FREIGHT_PAYMENT_STATUSES,
  FREIGHT_TYPES,
  GST_PAYERS,
  LR_COPY_LABELS,
  PACKAGE_TYPES,
  RISK_TYPES,
  WEIGHT_UNITS,
} from '../../constants/lr.constants';
import { badRequest } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { readEwayBill } from './lr.service';

/** Non-negative decimal: blank = null. */
function amount(v: Validator, body: Record<string, unknown>, key: string, label: string, max = 1e9) {
  const raw = body[key];
  if (raw == null || raw === '') return null;
  const n = Number(String(raw).replace(/[,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > max) {
    v.fail(key, `Enter ${label} as a number, zero or more.`);
    return null;
  }
  return new Prisma.Decimal(Math.round(n * 100) / 100);
}

const dateTime = (v: Validator, key: string, label: string) => {
  const s = v.text(key, label, { max: 40 });
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) {
    v.fail(key, `Enter ${label} as a date and time.`);
    return null;
  }
  return d;
};

/** The LR working copy as saved from the form. Only the fields sent are changed (items, when sent, replace the list). */
export function parseLrDraft(body: Record<string, unknown>) {
  const v = new Validator(body);
  const out: Prisma.LrDetailUncheckedUpdateInput = {};
  const txt = (key: string, label: string, max = 200) => {
    if (v.has(key)) (out as Record<string, unknown>)[key] = v.text(key, label, { max });
  };
  txt('bookingBranch', 'the booking branch', 80);
  txt('deliveryBranch', 'the delivery branch', 80);
  txt('freightRemarks', 'the freight remark', 200);
  txt('insurer', 'the insurer', 80);
  txt('policyNo', 'the policy number', 60);
  txt('specialHandling', 'special handling', 200);
  txt('remarks', 'remarks', 300);
  txt('consignorAckName', 'the consignor name', 80);
  txt('carrierRepName', 'the carrier representative', 80);
  if (v.has('terms')) out.terms = v.text('terms', 'the conditions of carriage', { max: 4000 });
  if (v.has('distanceKm')) {
    const raw = body.distanceKm;
    out.distanceKm = raw == null || raw === '' ? null : v.int('distanceKm', 'the distance in km', 0, 20000);
  }
  if (v.has('freightAmount')) out.freightAmount = amount(v, body, 'freightAmount', 'the freight');
  if (v.has('gstAmount')) out.gstAmount = amount(v, body, 'gstAmount', 'the GST amount');
  if (v.has('insuredValue')) out.insuredValue = amount(v, body, 'insuredValue', 'the insured value', 1e11);
  if (v.has('gstRatePct')) {
    const raw = body.gstRatePct;
    out.gstRatePct =
      raw == null || raw === '' ? null : new Prisma.Decimal(v.decimal('gstRatePct', 'the GST rate %', 0, 100) ?? 0);
  }
  if (v.has('freightType')) out.freightType = v.oneOf('freightType', 'the freight payment type', FREIGHT_TYPES)!;
  if (v.has('paymentStatus'))
    out.paymentStatus = v.oneOf('paymentStatus', 'the payment status', FREIGHT_PAYMENT_STATUSES)!;
  if (v.has('gstPayer'))
    out.gstPayer = body.gstPayer ? v.oneOf('gstPayer', 'who pays the GST', GST_PAYERS) : null;
  if (v.has('riskType'))
    out.riskType = body.riskType ? v.oneOf('riskType', 'the risk type', RISK_TYPES) : null;
  if (v.has('consignorAckAt')) out.consignorAckAt = dateTime(v, 'consignorAckAt', 'the acknowledgement time');
  if (v.has('copyLabels')) {
    const list = Array.isArray(body.copyLabels) ? body.copyLabels.map(String) : [];
    if (!list.length || list.some((l) => !(LR_COPY_LABELS as readonly string[]).includes(l)))
      v.fail('copyLabels', 'Choose at least one copy to print.');
    out.copyLabels = list;
  }
  // E-way bill: the number is kept as a document, the validity on the LR copy.
  let eway: { value: string | null } | null = null;
  if (v.has('ewayBill')) {
    const r = readEwayBill(body.ewayBill);
    if (r.error) v.fail('ewayBill', r.error);
    eway = { value: r.value };
  }
  if (v.has('ewayValidUntil')) out.ewayValidUntil = dateTime(v, 'ewayValidUntil', 'the e-way bill validity');

  let items: Prisma.LrItemCreateManyLrDetailInput[] | null = null;
  if (v.has('items')) {
    if (!Array.isArray(body.items)) throw badRequest('Send the goods lines as a list.', { items: 'Add goods lines.' });
    if (body.items.length > 30) v.fail('items', 'An LR can carry at most 30 goods lines.');
    items = body.items.slice(0, 30).map((raw, n) => {
      const o = (raw ?? {}) as Record<string, unknown>;
      const iv = new Validator(o);
      const pk = Number(o.packages);
      if (!Number.isInteger(pk) || pk < 0 || pk > 10_000_000) iv.fail('packages', 'Enter the number of packages, zero or more.');
      const sub = (k: string, label: string, max = 12) => {
        const n2 = Number(String(o[k] ?? '').replace(/[,\s]/g, ''));
        if (o[k] == null || o[k] === '') return null;
        if (!Number.isFinite(n2) || n2 < 0 || n2 > 1e9) {
          iv.fail(k, `Enter ${label}, zero or more.`);
          return null;
        }
        return new Prisma.Decimal(Math.round(n2 * 100) / 100);
      };
      const actual = sub('actualWeight', 'the actual weight');
      const charged = sub('chargedWeight', 'the charged weight');
      const value = sub('invoiceValue', 'the invoice value');
      const description = iv.text('description', 'the goods description', { max: 200 });
      const packageType = iv.oneOf('packageType', 'the package type', PACKAGE_TYPES)!;
      const weightUnit = o.weightUnit ? iv.oneOf('weightUnit', 'the weight unit', WEIGHT_UNITS)! : 'KG';
      const packingType = iv.text('packingType', 'the packing type', { max: 60 });
      const invoiceNo = iv.text('invoiceNo', 'the invoice number', { max: 40 });
      const remarks = iv.text('remarks', 'remarks', { max: 200 });
      for (const [k, msg] of Object.entries(iv.fields)) v.fail(`items.${n}.${k}`, msg);
      return {
        position: n + 1,
        packages: Number.isInteger(pk) ? pk : 0,
        packageType,
        packingType,
        description: description ?? '',
        actualWeight: actual ?? new Prisma.Decimal(0),
        chargedWeight: charged,
        weightUnit,
        invoiceNo,
        invoiceValue: value,
        remarks,
      };
    });
  }
  v.done();
  return { data: out, items, eway };
}
