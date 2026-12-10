import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import type { Actor } from '../../types/auth.types';
import { markDelivered, recordEvent, uploadPod, type DeliveredInput } from '../carrier/execution/on-road.service';
import { notifyCarrier } from '../notifications/notification.service';
import {
  createFieldReport,
  listFieldReports,
  type FieldReportInput,
  type UploadedFile,
} from '../field-reports/field-report.service';
import { DRIVER_ACTIVE, DRIVER_HISTORY, STEP_ACTIONS, type DriverStep } from './driver-app.constants';
import { toDriverTripCard, toDriverTripDetail, type StepTimes } from './driver-app.mapper';

/**
 * The driver app. Every query is scoped to the signed-in driver's own trips (Trip.driverId and the carrier), so a
 * driver can never open another driver's or another carrier's trip, even with a guessed id. Every write goes through
 * the carrier's on-road services, so the order rules, statuses and audit rows match what the dispatcher records.
 */

export interface DriverScope {
  driverId: string;
  carrierId: string;
}

const wrongState = (code: string, m: string) => new HttpError(409, code, m);
const scopeWhere = (s: DriverScope) => ({ driverId: s.driverId, carrierId: s.carrierId });

const tripInclude = {
  pickupAddress: true,
  dropAddress: true,
  consignee: true,
  shipper: { select: { name: true } },
  materials: { orderBy: { position: 'asc' as const } },
  documents: { where: { isVoid: false }, orderBy: { createdAt: 'asc' as const } },
};

async function ownTrip(tripId: string, s: DriverScope) {
  const t = await prisma.trip.findFirst({ where: { id: tripId, ...scopeWhere(s) }, include: tripInclude });
  if (!t) throw notFound('That trip is not assigned to you.');
  return t;
}

/** When each driver step was recorded, per trip (from the audit log, as the carrier's own timeline does). */
async function stepTimes(tripIds: string[]): Promise<Map<string, StepTimes>> {
  const actions = Object.values(STEP_ACTIONS) as string[];
  const rows = tripIds.length
    ? await prisma.auditLog.findMany({
        where: { tripId: { in: tripIds }, action: { in: actions } },
        orderBy: { createdAt: 'asc' },
        select: { tripId: true, action: true, createdAt: true },
      })
    : [];
  const out = new Map<string, StepTimes>();
  for (const r of rows) {
    const t = out.get(r.tripId!) ?? {};
    const key = (Object.keys(STEP_ACTIONS) as (keyof typeof STEP_ACTIONS)[]).find((k) => STEP_ACTIONS[k] === r.action);
    if (key && !t[key]) t[key] = r.createdAt;
    out.set(r.tripId!, t);
  }
  return out;
}

export async function me(userId: string, s: DriverScope) {
  const [d, user, carrier] = await Promise.all([
    prisma.driver.findUniqueOrThrow({ where: { id: s.driverId } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId } }),
    prisma.company.findUniqueOrThrow({ where: { id: s.carrierId }, select: { name: true } }),
  ]);
  return {
    driver: {
      name: d.name,
      phone: d.phone,
      email: user.email,
      licenceNumber: d.licenceNumber,
      licenceClass: d.licenceClass,
      licenceExpiry: d.licenceExpiry,
      carrier: carrier.name,
      language: d.language,
    },
  };
}

/** Home and My trips (scope active) or Trip history (scope history). */
export async function listTrips(s: DriverScope, scope: 'active' | 'history') {
  // A delivered trip whose POD the driver has sent needs nothing more from the driver: it moves to history while
  // the shipper reviews the POD (the status stays DELIVERED until then).
  const podSent = { status: 'DELIVERED' as const, documents: { some: { kind: 'POD' } } };
  const where =
    scope === 'history'
      ? { OR: [{ status: { in: [...DRIVER_HISTORY] } }, podSent] }
      : { status: { in: [...DRIVER_ACTIVE] }, NOT: podSent };
  const trips = await prisma.trip.findMany({
    where: { ...scopeWhere(s), ...where },
    include: tripInclude,
    orderBy: scope === 'history' ? { updatedAt: 'desc' } : [{ reportingAt: 'asc' }, { pickupDate: 'asc' }],
    take: scope === 'history' ? 50 : undefined,
  });
  const steps = await stepTimes(trips.map((t) => t.id));
  return { trips: trips.map((t) => toDriverTripCard(t, steps.get(t.id) ?? {})) };
}

export async function tripDetail(tripId: string, s: DriverScope) {
  const t = await ownTrip(tripId, s);
  const [steps, reports] = await Promise.all([stepTimes([t.id]), listFieldReports(t.id)]);
  return { trip: toDriverTripDetail(t, steps.get(t.id) ?? {}, reports) };
}

const ACK_STATUSES = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD'];

/** The driver has seen the trip and will report on time. */
export async function acknowledge(tripId: string, s: DriverScope, by: Actor) {
  const t = await ownTrip(tripId, s);
  if (!ACK_STATUSES.includes(t.status)) throw wrongState('WRONG_STATE', 'This trip can no longer be acknowledged.');
  const done = (await stepTimes([t.id])).get(t.id)?.acknowledged;
  if (done) throw wrongState('ALREADY_RECORDED', 'You have already acknowledged this trip.');
  await audit(by.id, STEP_ACTIONS.acknowledged, { driver: by.name }, { tripId: t.id });
  await notifyCarrier(t.carrierId, { kind: 'DRIVER_ACKNOWLEDGED', tripId: t.id, title: `${by.name} acknowledged ${t.number}` });
}

export type StepInput = { step: DriverStep; location: string | null; eta: Date | null };

/** One step of the trip, in order. Steps with a trip status go through the carrier's recordEvent. */
export async function recordStep(tripId: string, s: DriverScope, by: Actor, d: StepInput) {
  const t = await ownTrip(tripId, s);
  const done = (await stepTimes([t.id])).get(t.id) ?? {};
  if (!done.acknowledged) throw wrongState('OUT_OF_ORDER', 'Acknowledge the trip first.');
  if (d.step === 'LOADING_STARTED' || d.step === 'LOADING_DONE') {
    if (t.status !== 'READY_FOR_PICKUP') throw wrongState('WRONG_STATE', 'Loading can be recorded at pickup, before you leave.');
    if (!done.reachedPickup) throw wrongState('OUT_OF_ORDER', 'Record “Arrived at pickup” first.');
    if (d.step === 'LOADING_STARTED' && done.loadingStarted)
      throw wrongState('ALREADY_RECORDED', 'Loading started is already recorded.');
    if (d.step === 'LOADING_DONE') {
      if (!done.loadingStarted) throw wrongState('OUT_OF_ORDER', 'Record “Loading started” first.');
      if (done.loadingDone) throw wrongState('ALREADY_RECORDED', 'Loading completed is already recorded.');
    }
    await audit(by.id, d.step === 'LOADING_STARTED' ? 'TRACK_LOADING_STARTED' : 'TRACK_LOADING_DONE', { location: d.location }, { tripId: t.id });
    return;
  }
  if (d.step === 'DEPARTED' && !done.loadingDone)
    throw wrongState('OUT_OF_ORDER', 'Record “Loading completed” before you leave.');
  const type = d.step === 'DEPARTED' ? 'LOADED' : d.step;
  await recordEvent(t.id, s.carrierId, by, { type, location: d.location, eta: d.eta });
}

export async function delivered(tripId: string, s: DriverScope, by: Actor, d: DeliveredInput) {
  const t = await ownTrip(tripId, s);
  await markDelivered(t.id, s.carrierId, by, d);
}

/** The signed POD photo. The LR number defaults to the trip's LR (the driver carries that copy). */
export async function pod(
  tripId: string,
  s: DriverScope,
  by: Actor,
  d: { lrNumber: string | null; remarks: string | null; photo: UploadedFile | undefined },
) {
  const t = await ownTrip(tripId, s);
  if (!d.photo) throw badRequest('Take a photo of the signed POD.', { photo: 'Take a photo of the signed POD.' });
  const lr = t.documents.find((x) => x.kind === 'LR');
  const lrNumber = d.lrNumber ?? lr?.number ?? '';
  await uploadPod(t.id, s.carrierId, by, { lrNumber, photoUrl: null, remarks: d.remarks, photo: d.photo });
}

export async function report(tripId: string, s: DriverScope, by: Actor, d: FieldReportInput, file?: UploadedFile) {
  const t = await ownTrip(tripId, s);
  return createFieldReport(t, by, d, file);
}
