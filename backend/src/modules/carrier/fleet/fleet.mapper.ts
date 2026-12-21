import type { Driver, Truck } from '@prisma/client';
import { TRUCK_DOCUMENTS } from '../../../constants/carrier.constants';
import type { DocState } from '../../../types/carrier.types';
import { docState, formatTruckNumber } from '../../../utils/carrier.utils';
import { isoDate } from '../../../utils/format.utils';
import { toNumber } from '../../../utils/number.utils';

/** `on` is the day the truck is needed (papers are judged on that day); today by default. */
export function truckStatus(t: Truck, onTrip: string | null, on?: Date) {
  const docs = TRUCK_DOCUMENTS.map((d) => ({
    key: d.key,
    label: d.label,
    expiry: isoDate(t[d.key]),
    state: docState(t[d.key], on),
  }));
  const bad = docs.filter((d) => d.state === 'EXPIRED' || d.state === 'MISSING');
  const soon = docs.filter((d) => d.state === 'EXPIRING');
  const dated = docs.filter((d) => d.expiry).sort((a, b) => a.expiry!.localeCompare(b.expiry!));
  let status: 'INACTIVE' | 'BLOCKED' | 'ON_TRIP' | 'EXPIRING' | 'READY';
  let note: string;
  if (!t.isActive) [status, note] = ['INACTIVE', 'Deactivated'];
  else if (bad.length)
    [status, note] = [
      'BLOCKED',
      bad.map((d) => `${d.label} ${d.state === 'EXPIRED' ? 'expired' : 'missing'}`).join(', '),
    ];
  else if (onTrip) [status, note] = ['ON_TRIP', `On ${onTrip}`];
  else if (soon.length) [status, note] = ['EXPIRING', soon.map((d) => `${d.label} expires ${d.expiry}`).join(', ')];
  else [status, note] = ['READY', 'All documents valid'];
  return { docs, status, note, nextExpiry: dated[0] ? { label: dated[0].label, date: dated[0].expiry } : null };
}

export type TruckFiles = Map<string, { fileName: string; uploadedAt: string }> | undefined;

export const truckView = (t: Truck, onTrip: string | null, drivers: Map<string, string>, files?: TruckFiles) => {
  const st = truckStatus(t, onTrip);
  return {
    id: t.id,
    number: formatTruckNumber(t.number),
    truckType: t.truckType,
    ownership: t.ownership,
    make: t.make,
    capacityKg: toNumber(t.capacityKg),
    ownerName: t.ownerName,
    ownerPhone: t.ownerPhone,
    usualDriver: t.usualDriverId ? { id: t.usualDriverId, name: drivers.get(t.usualDriverId) ?? '—' } : null,
    currentTrip: onTrip,
    isActive: t.isActive,
    ...st,
    docs: st.docs.map((d) => ({ ...d, file: files?.get(d.key) ?? null })),
  };
};

export function driverView(d: Driver, onTrip: string | null, names: Map<string, string>, me: string, onLeave: string | null = null) {
  const licenceState: DocState = docState(d.licenceExpiry);
  const blocked = !d.licenceNumber || !d.licenceClass || licenceState === 'EXPIRED' || licenceState === 'MISSING';
  let status: 'INACTIVE' | 'BLOCKED' | 'ON_TRIP' | 'FREE';
  let note: string;
  if (!d.isActive) [status, note] = ['INACTIVE', 'Deactivated'];
  else if (blocked)
    [status, note] = ['BLOCKED', licenceState === 'EXPIRED' ? 'Licence expired' : 'Licence details missing'];
  else if (onTrip) [status, note] = ['ON_TRIP', `On ${onTrip}`];
  else
    [status, note] = [
      'FREE',
      licenceState === 'EXPIRING' ? `Licence expires ${isoDate(d.licenceExpiry)}` : 'Licence valid',
    ];
  return {
    id: d.id,
    name: d.name,
    /** Leave covering today, e.g. "20–24 Dec". */
    onLeave,
    phone: d.phone,
    language: d.language,
    licenceNumber: d.licenceNumber,
    licenceClass: d.licenceClass,
    licenceExpiry: isoDate(d.licenceExpiry),
    licenceState,
    /** Pay per delivered trip (carrier only; the driver sees it in the driver app). */
    tripAllowance: toNumber(d.tripAllowance),
    upi: {
      id: d.upiId,
      verified: !!d.upiVerifiedAt,
      verifiedAt: d.upiVerifiedAt,
      pending: d.pendingUpiId
        ? {
            upiId: d.pendingUpiId,
            byName: names.get(d.pendingUpiById ?? '') ?? 'Someone',
            byMe: d.pendingUpiById === me,
          }
        : null,
    },
    currentTrip: onTrip,
    isActive: d.isActive,
    status,
    note,
  };
}
