import { Prisma, type CarrierRate } from '@prisma/client';
import { truckOptions } from '../../../constants/master.constants';
import { toNumber } from '../../../utils/number.utils';
import { Validator } from '../../../validation/validator';

/** `worksWith` says whether the id is a shipper this carrier works for (the only database check). */
export async function readRate(
  body: Record<string, unknown>,
  partial: boolean,
  worksWith: (shipperId: string) => Promise<boolean>,
  existing?: CarrierRate,
) {
  const v = new Validator(body);
  const req = !partial;
  const out: Prisma.CarrierRateUncheckedUpdateInput = {};
  if (req || v.has('shipperId')) {
    const id = body.shipperId ? String(body.shipperId) : null;
    if (id && !(await worksWith(id))) v.fail('shipperId', 'Choose a shipper you work with, or "Any shipper".');
    out.shipperId = id;
  }
  if (req || v.has('origin')) out.origin = v.text('origin', 'the pickup city', { required: true, max: 60 })!;
  if (req || v.has('destination'))
    out.destination = v.text('destination', 'the drop city', { required: true, max: 60 })!;
  if (req || v.has('truckType')) out.truckType = v.oneOf('truckType', 'truck type', truckOptions(existing?.truckType))!;
  const rate =
    req || v.has('rate') ? v.money('rate', 'the rate per shipment', { required: true }) : toNumber(existing?.rate);
  if (req || v.has('rate')) out.rate = rate != null ? new Prisma.Decimal(rate) : undefined;
  if (req || v.has('bandPct')) out.bandPct = new Prisma.Decimal(v.decimal('bandPct', 'the band (%)', 0, 25) ?? 0);
  if (req || v.has('tripCost')) {
    const c = body.tripCost === '' || body.tripCost == null ? null : v.money('tripCost', 'the shipment cost');
    if (c != null && rate != null && c >= rate)
      v.fail('tripCost', 'The shipment cost should be below the rate, or the shipment makes a loss.');
    out.tripCost = c != null ? new Prisma.Decimal(c) : null;
  }
  const from =
    req || v.has('validFrom')
      ? v.date('validFrom', 'the start date', { required: true })
      : (existing?.validFrom ?? null);
  const to =
    req || v.has('validTo') ? v.date('validTo', 'the end date', { required: true }) : (existing?.validTo ?? null);
  if (req || v.has('validFrom')) out.validFrom = from ?? undefined;
  if (req || v.has('validTo')) out.validTo = to ?? undefined;
  if (from && to && to < from) v.fail('validTo', 'The end date must be on or after the start date.');
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  if (out.origin && out.destination && String(out.origin).toLowerCase() === String(out.destination).toLowerCase()) {
    v.fail('destination', 'Pickup and drop cities must be different.');
  }
  v.done();
  return out;
}
