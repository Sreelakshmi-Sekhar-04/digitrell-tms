import { Validator } from '../../validation/validator';
import { bodyTypeNames, truckOptions } from './vehicle-type.service';
import { cityCase } from './master.utils';
import {
  CAPACITY_MAX_QTY,
  CAPACITY_PERIODS,
  CAPACITY_UNITS,
  type CapacityPeriod,
  type CapacityUnit,
} from './capacity.constants';

export interface CommitmentInput {
  carrierId: string;
  origin: string;
  destination: string;
  truckType: string;
  bodyType: string | null;
  unit: CapacityUnit;
  period: CapacityPeriod;
  minQty: number;
  maxQty: number;
  validFrom: Date;
  validTo: Date;
  allowExtra: boolean;
}

const yes = (v: unknown) => v === true || v === 'true' || v === 'YES' || v === 'yes';

/**
 * A capacity commitment from the form. `keep`: the truck and body type the saved record already
 * holds, so an older (now inactive) type may stay on a re-save.
 */
export function parseCommitment(
  body: Record<string, unknown>,
  keep: { truckType?: string | null; bodyType?: string | null } = {},
): CommitmentInput {
  const v = new Validator(body);
  const carrierId = v.text('carrierId', 'the carrier', { required: true, max: 60 });
  const origin = v.text('origin', 'the pickup city', { required: true, max: 60 });
  const destination = v.text('destination', 'the drop city', { required: true, max: 60 });
  if (origin && destination && origin.toLowerCase() === destination.toLowerCase())
    v.fail('destination', 'Drop city must differ from pickup city.');
  const truckType = v.oneOf('truckType', 'vehicle type', truckOptions(keep.truckType));
  const bodies = [...bodyTypeNames(), ...(keep.bodyType ? [keep.bodyType] : [])];
  const bodyType = v.oneOf('bodyType', 'body type', bodies, { required: false });
  const unit = v.oneOf('unit', 'capacity unit', CAPACITY_UNITS);
  const period = v.oneOf('period', 'period', CAPACITY_PERIODS);
  const minQty = v.int('minQty', 'the minimum commitment', 0, CAPACITY_MAX_QTY);
  const maxQty = v.int('maxQty', 'the maximum commitment', 1, CAPACITY_MAX_QTY);
  if (minQty != null && maxQty != null && minQty > maxQty)
    v.fail('maxQty', 'The maximum must be at least the minimum.');
  const validFrom = v.date('validFrom', 'the contract start date', { required: true });
  const validTo = v.date('validTo', 'the contract end date', { required: true });
  if (validFrom && validTo && validTo < validFrom)
    v.fail('validTo', 'The end date must be on or after the start date.');
  v.done();
  return {
    carrierId: carrierId!,
    origin: cityCase(origin!),
    destination: cityCase(destination!),
    truckType: truckType!,
    bodyType,
    unit: unit!,
    period: period!,
    minQty: minQty!,
    maxQty: maxQty!,
    validFrom: validFrom!,
    validTo: validTo!,
    allowExtra: yes(body.allowExtra),
  };
}
