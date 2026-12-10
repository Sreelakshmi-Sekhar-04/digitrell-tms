import type { Address, Consignee, Document, Trip, TripMaterial } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';
import { FIELD_STATUS_LABEL } from './driver-app.constants';
import type { listFieldReports } from '../field-reports/field-report.service';

/**
 * Trip as the driver sees it. Built field by field (never by spreading the row), so rates, budgets, quotes,
 * invoices, advances, internal notes and the shipper's references can never leak into the driver app.
 */

export type StepTimes = Partial<
  Record<'acknowledged' | 'reachedPickup' | 'loadingStarted' | 'loadingDone' | 'departed' | 'reachedDrop' | 'delivered', Date>
>;

type DriverTrip = Trip & {
  pickupAddress: Address | null;
  dropAddress: Address | null;
  consignee: Consignee | null;
  shipper: { name: string };
  materials: TripMaterial[];
  documents: Document[];
};

const place = (a: Address | null) =>
  a && { name: a.name, city: a.city, line1: a.line1, contactName: a.contactName, contactPhone: a.contactPhone, hours: a.hours };

/** The one thing the driver should do next, or null when it is with the dispatcher. */
export function nextAction(t: DriverTrip, s: StepTimes): { key: string; label: string } | null {
  const podIn = t.documents.some((d) => d.kind === 'POD');
  if (['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT'].includes(t.status) && !s.acknowledged)
    return { key: 'ACKNOWLEDGE', label: 'Acknowledge the trip' };
  switch (t.status) {
    case 'TRUCK_CONFIRMED':
    case 'CLEARED':
      return null; // waiting for the LR
    case 'READY_FOR_PICKUP':
      if (!s.reachedPickup) return { key: 'REACHED_PICKUP', label: 'Arrived at pickup' };
      if (!s.loadingStarted) return { key: 'LOADING_STARTED', label: 'Loading started' };
      if (!s.loadingDone) return { key: 'LOADING_DONE', label: 'Loading completed' };
      return { key: 'DEPARTED', label: 'Departed: start the trip' };
    case 'IN_TRANSIT':
      return s.reachedDrop
        ? { key: 'DELIVERED', label: 'Mark delivered' }
        : { key: 'REACHED_DROP', label: 'Arrived at delivery' };
    case 'DELIVERED':
      return podIn ? null : { key: 'POD', label: 'Upload the signed POD' };
    default:
      return null;
  }
}

/** Plain reminders for the driver (the reporting time is its own field): gate hours, receiving notes, oversized cargo. */
function instructions(t: DriverTrip): string[] {
  const out: string[] = [];
  if (t.pickupAddress?.hours) out.push(`Pickup gate hours: ${t.pickupAddress.hours}`);
  if (t.dropAddress?.hours) out.push(`Delivery gate hours: ${t.dropAddress.hours}`);
  if (t.consignee?.deliveryNotes) out.push(`Receiving: ${t.consignee.deliveryNotes}`);
  if (t.oversized) out.push('Oversized cargo: drive and park accordingly.');
  if (t.deliveryOrderNo) out.push(`Delivery order ${t.deliveryOrderNo}`);
  return out;
}

export function toDriverTripCard(t: DriverTrip, s: StepTimes) {
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    statusLabel: FIELD_STATUS_LABEL[t.status] ?? t.status,
    pickup: place(t.pickupAddress),
    drop: place(t.dropAddress),
    pickupDate: t.pickupDate,
    reportingAt: t.reportingAt,
    pickupEta: t.pickupEta,
    eta: t.eta,
    deliveredAt: t.deliveredAt,
    truckNumber: t.truckNumber,
    truckType: t.truckType,
    nextAction: nextAction(t, s),
    acknowledged: !!s.acknowledged,
  };
}

export function toDriverTripDetail(
  t: DriverTrip,
  s: StepTimes,
  reports: Awaited<ReturnType<typeof listFieldReports>>,
) {
  const lr = t.documents.find((d) => d.kind === 'LR');
  const c = t.consignee;
  return {
    ...toDriverTripCard(t, s),
    shipper: t.shipper.name,
    bodyType: t.bodyType,
    lrNumber: lr?.number ?? null,
    podUploaded: t.documents.some((d) => d.kind === 'POD'),
    cargo: {
      summary: t.material,
      weightKg: toNumber(t.weightKg),
      oversized: t.oversized,
      lines: t.materials.map((m) => ({ name: m.name, packageQty: m.packageQty, packageUnit: m.packageUnit })),
    },
    consignee: c && {
      name: c.name,
      contactName: c.contactName,
      mobile: c.mobile,
      altPhone: c.altPhone,
      address: [c.line1, c.line2, c.city, c.state, c.postalCode].filter(Boolean).join(', ') || null,
      deliveryNotes: c.deliveryNotes,
    },
    receiverContact: t.receiverContact,
    instructions: instructions(t),
    lastLocation: t.lastLocation,
    delivery: t.deliveredAt ? { at: t.deliveredAt, goodQty: t.goodQty, damagedQty: t.damagedQty, remarks: t.deliveryRemarks } : null,
    steps: {
      acknowledgedAt: s.acknowledged ?? null,
      reachedPickupAt: s.reachedPickup ?? null,
      loadingStartedAt: s.loadingStarted ?? null,
      loadingDoneAt: s.loadingDone ?? null,
      departedAt: s.departed ?? null,
      reachedDropAt: s.reachedDrop ?? null,
      deliveredAt: s.delivered ?? t.deliveredAt ?? null,
    },
    reports,
  };
}
