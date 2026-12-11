import type { Address, AuditLog, Consignee, Document, Trip, Truck } from '@prisma/client';
import { formatTruckNumber } from '../../utils/carrier.utils';
import { toNumber } from '../../utils/number.utils';
import { DRIVER_EXCEPTION_REASONS, LEGACY_EXCEPTION_REASONS } from '../../constants/portal.constants';
import type { TripFull } from '../tender/tender.service';

/**
 * What a driver may see. Built field by field from the trip: no freight, budget, quotes, invoices, claims,
 * advances, contract or shipper-only notes ever reach the driver portal.
 */

export type StepFlags = Partial<
  Record<
    'acknowledged' | 'arrivedPickup' | 'loadingStarted' | 'loadingCompleted' | 'departed' | 'arrivedDrop' | 'delivered',
    Date
  >
>;

type TripRow = Trip & { pickupAddress: Address | null; dropAddress: Address | null; documents: Document[] };

/** The next thing the driver should do, as a step id the app turns into a big button (or a WAIT_* note). */
export function nextStep(t: Pick<Trip, 'status'> & { documents: Document[] }, f: StepFlags) {
  switch (t.status) {
    case 'TRUCK_CONFIRMED':
    case 'CLEARED':
      return f.acknowledged ? 'WAIT_LR' : 'ACKNOWLEDGE';
    case 'READY_FOR_PICKUP':
      if (!f.arrivedPickup) return 'ARRIVED_PICKUP';
      if (!f.loadingStarted) return 'LOADING_STARTED';
      if (!f.loadingCompleted) return 'LOADING_COMPLETED';
      return 'DEPARTED';
    case 'IN_TRANSIT':
      return f.arrivedDrop ? 'DELIVERED' : 'ARRIVED_DROP';
    case 'ON_HOLD':
      return 'WAIT_HOLD';
    case 'DELIVERED':
      return t.documents.some((d) => d.kind === 'POD' && !d.isVoid && d.podStatus !== 'REJECTED') ? 'DONE' : 'POD';
    default:
      return 'DONE';
  }
}

/** Status in the driver's words. */
export const DRIVER_STATUS_LABEL: Record<string, string> = {
  TRUCK_CONFIRMED: 'Assigned',
  CLEARED: 'Assigned',
  READY_FOR_PICKUP: 'Ready for pickup',
  IN_TRANSIT: 'On the road',
  ON_HOLD: 'On hold',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'Completed',
  INVOICED: 'Completed',
  CLOSED: 'Completed',
  CANCELLED: 'Cancelled',
};

const place = (a: Address | null) =>
  a
    ? {
        name: a.name,
        line1: a.line1,
        city: a.city,
        contactName: a.contactName,
        contactPhone: a.contactPhone,
        hours: a.hours,
      }
    : null;

export function driverTripRow(t: TripRow, f: StepFlags, mine: boolean) {
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    statusLabel: DRIVER_STATUS_LABEL[t.status] ?? t.status,
    from: t.pickupAddress ? { name: t.pickupAddress.name, city: t.pickupAddress.city } : null,
    to: t.dropAddress ? { name: t.dropAddress.name, city: t.dropAddress.city } : null,
    pickupDate: t.pickupDate,
    reportingAt: t.reportingAt,
    eta: t.eta,
    deliveredAt: t.deliveredAt,
    truckNumber: t.truckNumber,
    nextStep: mine ? nextStep(t, f) : 'DONE',
    canOpen: mine,
  };
}

export function driverHomeView(name: string, trips: TripRow[], flags: Map<string, StepFlags>) {
  const rows = trips.map((t) => driverTripRow(t, flags.get(t.id) ?? {}, true));
  const isActive = (r: (typeof rows)[number]) =>
    ['IN_TRANSIT', 'ON_HOLD'].includes(r.status) ||
    (r.status === 'READY_FOR_PICKUP' && !!flags.get(r.id)?.arrivedPickup) ||
    r.nextStep === 'POD';
  const active = rows.find(isActive) ?? null;
  const upcoming = rows.filter(
    (r) => r !== active && ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP'].includes(r.status),
  );
  const pending = rows
    .filter((r) => !['DONE', 'WAIT_LR', 'WAIT_HOLD'].includes(r.nextStep))
    .map((r) => ({ tripId: r.id, number: r.number, step: r.nextStep }));
  return { name, active, upcoming, pending, counts: { assigned: rows.length, upcoming: upcoming.length } };
}

/** Label of a stored problem reason: the 9 categories, or an older code. */
export const reasonLabel = (r: string) =>
  (DRIVER_EXCEPTION_REASONS as Record<string, { label: string }>)[r]?.label ?? LEGACY_EXCEPTION_REASONS[r] ?? r;

const TIMELINE_LABEL: Record<string, string> = {
  DRIVER_ACKNOWLEDGED: 'Trip acknowledged',
  TRACK_REACHED_PICKUP: 'Arrived at pickup',
  DRIVER_LOADING_STARTED: 'Loading started',
  DRIVER_LOADING_COMPLETED: 'Loading completed',
  TRACK_LOADED: 'Departed: on the road',
  TRACK_LOCATION: 'Location update',
  TRACK_REACHED_DROP: 'Arrived at delivery',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'POD uploaded',
  DRIVER_ISSUE_REPORTED: 'Problem reported',
  EXCEPTION_RESOLVED: 'Back on the road',
};

export function driverTripView(
  t: TripFull,
  f: StepFlags,
  consignee: Consignee | null,
  truck: Truck | null,
  timeline: AuditLog[],
  files: { id: string; kind?: string; ref: string | null; fileName: string; createdAt: Date }[],
  me: string,
  pod: Awaited<ReturnType<typeof import('../documents/pod-page.service').podSummary>>,
  expenses: Awaited<ReturnType<typeof import('../carrier/execution/expense.service').listExpenses>>,
) {
  const lr = t.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  // The consignee's phone is shared once the trip is dispatched (the driver needs it at the gate).
  const showConsigneeContact = ['READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'].includes(t.status);
  const openIssue = t.exceptions.find((x) => !['RESOLVED', 'NOTICE'].includes(x.status)) ?? null;
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    statusLabel: DRIVER_STATUS_LABEL[t.status] ?? t.status,
    nextStep: nextStep(t, f),
    steps: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v])),
    pickup: place(t.pickupAddress),
    drop: place(t.dropAddress),
    pickupDate: t.pickupDate,
    reportingAt: t.reportingAt,
    pickupEta: t.pickupEta,
    eta: t.eta,
    lastLocation: t.lastLocation,
    lastUpdateAt: t.lastUpdateAt,
    deliveredAt: t.deliveredAt,
    consignee: consignee
      ? {
          name: consignee.name,
          contactName: showConsigneeContact ? consignee.contactName : null,
          phone: showConsigneeContact ? consignee.phone : null,
          deliveryNotes: consignee.deliveryNotes,
        }
      : null,
    vehicle: {
      number: t.truckNumber ?? (truck ? formatTruckNumber(truck.number) : null),
      truckType: truck?.truckType ?? t.truckType,
      bodyType: t.bodyType,
    },
    cargo: {
      summary: t.material,
      weightKg: toNumber(t.weightKg),
      oversized: t.oversized,
      lines: t.materials.map((m) => ({ name: m.name, qty: m.packageQty, unit: m.packageUnit })),
    },
    instructions: t.notes,
    deliveryOrderNo: t.deliveryOrderNo,
    lrNumber: lr?.number ?? null,
    pod: {
      uploaded: !!pod.current,
      accepted: pod.current?.status === 'APPROVED' || !!t.podAcceptedAt,
      status: pod.current?.status ?? null,
      rejectReason: pod.current?.status === 'REJECTED' ? pod.current.rejectReason : null,
      pages: pod.current?.pages ?? [],
      canUpload: pod.canUpload && t.status === 'DELIVERED',
      history: pod.history.map((h) => ({ id: h.id, status: h.status, uploadedAt: h.uploadedAt, rejectReason: h.rejectReason })),
    },
    expenses: expenses.expenses,
    expenseApprovedTotal: expenses.approvedTotal,
    openIssue: openIssue
      ? { kind: openIssue.kind, description: openIssue.description, status: openIssue.status }
      : null,
    issues: t.exceptions
      .filter((x) => x.source === 'DRIVER' && x.reportedById === me)
      .map((x) => ({
        id: x.id,
        reason: x.reason,
        label: x.reason ? reasonLabel(x.reason) : x.kind,
        description: x.description,
        status: x.status,
        location: x.location,
        at: x.createdAt,
        photos: files.filter((p) => p.ref === x.id).map((p) => ({ id: p.id, fileName: p.fileName })),
      })),
    timeline: timeline.map((r) => {
      const d = (r.data ?? {}) as Record<string, unknown>;
      return {
        action: r.action,
        label: TIMELINE_LABEL[r.action] ?? r.action,
        at: r.createdAt,
        location: (d.location as string | null) ?? null,
        remarks: (r.action === 'DELIVERED' ? null : (d.remarks as string | null)) ?? null,
        photo: d.photoFileId ? { id: d.photoFileId as string, fileName: (d.photoName as string | null) ?? 'photo' } : null,
        detail:
          r.action === 'DRIVER_ISSUE_REPORTED'
            ? `${d.label}: ${d.description}`
            : r.action === 'DELIVERED'
              ? `${d.goodQty ?? 0} good, ${d.damagedQty ?? 0} damaged`
              : null,
      };
    }),
  };
}
