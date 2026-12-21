import { Prisma } from '@prisma/client';
import { LANGUAGES } from '../../../constants/master.constants';
import { allTruckTypeNames, truckTypeNames } from '../../masters/vehicle-type.service';
import { LICENCE_CLASSES, TRUCK_DOCUMENTS, TRUCK_OWNERSHIP } from '../../../constants/carrier.constants';
import { normaliseTruckNumber } from '../../../utils/carrier.utils';
import { Validator } from '../../../validation/validator';
import { UPI_RE } from './fleet.constants';

/** `isActiveDriver` says whether an id is one of this carrier's active drivers (the only database check). */
export async function readTruck(
  body: Record<string, unknown>,
  partial: boolean,
  isActiveDriver: (id: string) => Promise<boolean>,
) {
  const v = new Validator(body);
  const req = !partial;
  const out: Prisma.TruckUncheckedUpdateInput = {};
  if (req || v.has('number')) {
    const raw = v.text('number', 'the truck number', { required: true, max: 20 });
    if (raw) {
      const n = normaliseTruckNumber(raw);
      if (!n) v.fail('number', 'Enter the number as on the RC, e.g. TN 09 BX 4471.');
      else out.number = n;
    }
  }
  if (req || v.has('truckType')) out.truckType = v.oneOf('truckType', 'truck type', partial ? allTruckTypeNames() : truckTypeNames())!;
  if (req || v.has('ownership')) out.ownership = v.oneOf('ownership', 'ownership (own or attached)', TRUCK_OWNERSHIP)!;
  if (v.has('make')) out.make = v.text('make', 'the make and model', { max: 60 });
  if (v.has('capacityKg')) {
    const c =
      body.capacityKg === '' || body.capacityKg == null
        ? null
        : v.decimal('capacityKg', 'the capacity in kg', 500, 60000);
    out.capacityKg = c != null ? new Prisma.Decimal(c) : null;
  }
  for (const d of TRUCK_DOCUMENTS) {
    if (req || v.has(d.key)) out[d.key] = v.date(d.key, `the ${d.label} expiry date`, { required: true });
  }
  if (v.has('ownerName')) out.ownerName = v.text('ownerName', "the owner's name", { max: 80 });
  if (v.has('ownerPhone')) out.ownerPhone = v.phone('ownerPhone', "the owner's mobile");
  if (v.has('usualDriverId')) {
    const id = body.usualDriverId ? String(body.usualDriverId) : null;
    if (id && !(await isActiveDriver(id))) v.fail('usualDriverId', 'Choose one of your active drivers.');
    out.usualDriverId = id;
  }
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  // Attached trucks belong to an outside owner who must be named whenever ownership is set.
  if (out.ownership === 'ATTACHED' && !out.ownerName)
    v.fail('ownerName', "Enter the owner's name for an attached truck.");
  if (out.ownership === 'OWN') {
    out.ownerName = null;
    out.ownerPhone = null;
  }
  v.done();
  return out;
}

export function readDriver(body: Record<string, unknown>, partial: boolean) {
  const v = new Validator(body);
  const req = !partial;
  const out: Prisma.DriverUncheckedUpdateInput & { upiId?: string | null } = {};
  if (req || v.has('name')) out.name = v.text('name', "the driver's name", { required: true, max: 80 })!;
  if (req || v.has('phone')) out.phone = v.phone('phone', "the driver's mobile", { required: true })!;
  if (req || v.has('licenceNumber')) {
    const l = v.text('licenceNumber', 'the licence number', { required: true, max: 20 });
    if (l) {
      const n = l.toUpperCase().replace(/[\s-]/g, '');
      // State code + RTO (2) + year (4) + serial (7), e.g. TN0920190012345.
      if (!/^[A-Z]{2}\d{13}$/.test(n))
        v.fail('licenceNumber', 'Enter the 15-character licence number, e.g. TN09 2019 0012345.');
      out.licenceNumber = n;
    }
  }
  if (req || v.has('licenceClass'))
    out.licenceClass = v.oneOf('licenceClass', 'licence vehicle class', LICENCE_CLASSES)!;
  if (req || v.has('licenceExpiry'))
    out.licenceExpiry = v.date('licenceExpiry', 'the licence expiry date', { required: true });
  if (v.has('language')) out.language = v.oneOf('language', 'a language', LANGUAGES)!;
  if (v.has('upiId')) {
    const u = v.text('upiId', 'the UPI ID', { max: 120 });
    if (u && !UPI_RE.test(u)) v.fail('upiId', 'Enter a UPI ID like ramesh@okaxis.');
    out.upiId = u ? u.toLowerCase() : null;
  }
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  v.done();
  return out;
}

/** The bank reference (UTR) of the ₹1 test payment. */
export function parseUpiReference(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reference = v.text('reference', 'the UPI reference of the ₹1 test payment', { required: true, max: 40 });
  if (reference && !/^[A-Za-z0-9]{6,40}$/.test(reference)) {
    v.fail('reference', 'Enter the UPI reference (UTR) from your bank app, letters and digits only.');
  }
  v.done();
  return reference;
}

/** The trip allowance: a rupee amount, or empty to clear it. */
export function parseAllowance(body: Record<string, unknown>) {
  const v = new Validator(body);
  const raw = body.tripAllowance;
  const amount = raw == null || raw === '' ? null : v.money('tripAllowance', 'the trip allowance');
  v.done();
  return amount;
}

/** { approve: boolean, reason?, force? } for a decision. */
export function parseDecision(body: Record<string, unknown>) {
  const v = new Validator(body);
  const reason = v.text('reason', 'a reason', { max: 200 });
  v.done();
  return { approve: body.approve === true, reason, force: body.force === true };
}
