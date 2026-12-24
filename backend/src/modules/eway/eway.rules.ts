import { EWB_DEFAULT_INTRASTATE_LIMIT, EWB_INTERSTATE_LIMIT } from '../../constants/eway.constants';
import { IST_OFFSET_MS } from '../../constants/time.constants';

/** Pure e-way bill rules (docs/carrier/eway-bill-design.md §4). No database, no clock unless passed in. */

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

export type StateLimits = Map<string, number>;

export interface RequirementInput {
  value: number | null;
  fromStateCode: string | null;
  toStateCode: string | null;
}
export interface Requirement {
  required: boolean | null;
  limit: number;
  reason: string;
}

/** Value above the limit needs an e-way bill. Unknown value is null (never blocks). Unknown state counts as interstate. */
export function requirementOf(i: RequirementInput, limits: StateLimits): Requirement {
  const intra = !!i.fromStateCode && i.fromStateCode === i.toStateCode;
  const limit = intra ? (limits.get(i.fromStateCode!) ?? EWB_DEFAULT_INTRASTATE_LIMIT) : EWB_INTERSTATE_LIMIT;
  if (i.value == null) return { required: null, limit, reason: 'The invoice value is not entered, so this cannot be checked.' };
  const required = i.value > limit;
  const rs = (n: number) => `Rs ${n.toLocaleString('en-IN')}`;
  return {
    required,
    limit,
    reason: required
      ? `Invoice value ${rs(i.value)} is above the ${intra ? 'same-state' : 'interstate'} limit of ${rs(limit)}.`
      : `Invoice value ${rs(i.value)} is within the ${intra ? 'same-state' : 'interstate'} limit of ${rs(limit)}.`,
  };
}

/** 23:59:59 India time on the India calendar day `days` after `from`. */
function endOfIstDay(from: Date, days: number) {
  const ist = new Date(from.getTime() + IST_OFFSET_MS);
  const midnightIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return new Date(midnightIst + (days + 1) * DAY - 1000 - IST_OFFSET_MS);
}

/** Mock validity: 1 day per 200 km (20 km for over-dimensional cargo), at least 1, ending 23:59:59 IST. */
export function validityEnd(from: Date, distanceKm: number, odc: boolean) {
  const days = Math.max(1, Math.ceil(distanceKm / (odc ? 20 : 200)));
  return endOfIstDay(from, days);
}

export const CANCEL_WINDOW_MS = 24 * HOUR;
export const EXTEND_WINDOW_MS = 8 * HOUR;
/** An ACTIVE EWB is marked EXPIRED only this long after its validity ends. */
export const EXPIRE_GRACE_MS = 8 * HOUR;
/** A PENDING row older than this is treated as a lost call and recovered. */
export const PENDING_STALE_MS = 2 * 60 * 1000;

export const cancelWindowOpen = (generatedAt: Date | null, now = new Date()) =>
  !generatedAt || now.getTime() - generatedAt.getTime() <= CANCEL_WINDOW_MS;

export const extendWindowOpen = (validUntil: Date | null, now = new Date()) =>
  !!validUntil &&
  now.getTime() >= validUntil.getTime() - EXTEND_WINDOW_MS &&
  now.getTime() <= validUntil.getTime() + EXTEND_WINDOW_MS;

export const isExpiredNow = (validUntil: Date | null, now = new Date()) => !!validUntil && validUntil.getTime() < now.getTime();

/** Vehicle numbers without spaces or dashes, upper case. */
export const normaliseVehicle = (raw: string | null | undefined) => (raw ?? '').replace(/[\s-]+/g, '').toUpperCase();

/** [confirm with GSP] */
export const VEHICLE_FORMAT = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/;
export const isVehicleNo = (v: string) => VEHICLE_FORMAT.test(v);

/** Trip stages in which Part-B can be changed. */
export const EWB_VEHICLE_STATES = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'] as const;
/** Trip stages in which an e-way bill can be generated (after the award; the truck may not be known yet). */
export const EWB_GENERATE_STATES = [
  'AWARDED',
  'SOURCING_TRUCK',
  'TRUCK_CONFIRMED',
  'CLEARED',
  'READY_FOR_PICKUP',
  'IN_TRANSIT',
] as const;

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const PINCODE = /^[1-9]\d{5}$/;
