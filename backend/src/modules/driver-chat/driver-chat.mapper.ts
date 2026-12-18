import type { Driver, Prisma } from '@prisma/client';

/** What the driver's chat offers next. WAIT: nothing to do for now (on hold, for example). DONE: the POD is in. */
export type DriverStep = 'REACHED_PICKUP' | 'LOADED' | 'REACHED_DROP' | 'DELIVERED' | 'POD' | 'WAIT' | 'DONE';

export interface DriverPlace {
  name: string;
  line1: string;
  city: string;
  contactName: string | null;
  contactPhone: string | null;
}

/** Everything the driver's phone gets. Names, addresses and steps only: never money, quotes or another trip. */
export interface DriverChatView {
  step: DriverStep;
  number: string;
  language: string;
  driverName: string | null;
  carrierName: string | null;
  truckNumber: string | null;
  pickup: DriverPlace | null;
  drop: DriverPlace | null;
  material: string | null;
  eta: string | null;
  needsEta: boolean;
  canShareLocation: boolean;
  canReportProblem: boolean;
  timeline: { type: string; at: string; location: string | null }[];
}

const place = { select: { name: true, line1: true, city: true, contactName: true, contactPhone: true } } as const;

/** The only trip fields read for the driver. */
export const driverTripSelect = {
  number: true,
  status: true,
  truckNumber: true,
  material: true,
  eta: true,
  promisedEta: true,
  carrier: { select: { name: true } },
  pickupAddress: place,
  dropAddress: place,
  documents: { where: { kind: 'POD', isVoid: false }, select: { id: true } },
} satisfies Prisma.TripSelect;
export type DriverTrip = Prisma.TripGetPayload<{ select: typeof driverTripSelect }>;

const AFTER_POD = ['POD_RECEIVED', 'INVOICED', 'CLOSED'];

/** The POD is in (from the driver or the carrier), so the driver has nothing left to do. */
export const isDone = (t: Pick<DriverTrip, 'status' | 'documents'>) =>
  AFTER_POD.includes(t.status) || (t.status === 'DELIVERED' && t.documents.length > 0);

export function driverStep(
  t: Pick<DriverTrip, 'status' | 'documents'>,
  flags: { pickup: boolean; drop: boolean } | undefined,
): DriverStep {
  if (isDone(t)) return 'DONE';
  if (t.status === 'READY_FOR_PICKUP') return flags?.pickup ? 'LOADED' : 'REACHED_PICKUP';
  if (t.status === 'IN_TRANSIT') return flags?.drop ? 'DELIVERED' : 'REACHED_DROP';
  return t.status === 'DELIVERED' ? 'POD' : 'WAIT';
}

export function toDriverChatView(
  t: DriverTrip,
  driver: Pick<Driver, 'name' | 'language'>,
  step: DriverStep,
  timeline: { type: string; at: Date; location: string | null }[],
): DriverChatView {
  const done = step === 'DONE';
  const onRoad = t.status === 'IN_TRANSIT';
  return {
    step,
    number: t.number,
    language: driver.language,
    driverName: done ? null : driver.name,
    carrierName: done ? null : (t.carrier?.name ?? null),
    truckNumber: done ? null : t.truckNumber,
    pickup: done ? null : t.pickupAddress,
    drop: done ? null : t.dropAddress,
    material: done ? null : t.material,
    eta: done ? null : (t.eta?.toISOString() ?? null),
    needsEta: step === 'LOADED' && !t.eta && !t.promisedEta,
    canShareLocation: onRoad,
    canReportProblem: onRoad,
    timeline: done ? [] : timeline.map((e) => ({ type: e.type, at: e.at.toISOString(), location: e.location })),
  };
}
