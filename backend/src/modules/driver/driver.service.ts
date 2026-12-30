import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { formatTruckNumber } from '../../utils/carrier.utils';
import type { Actor } from '../../types/auth.types';
import { notifyCarrier, notifyShipper, shortTitle } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { etaNotice, tellDriverAssigned } from '../notifications/driver-notice';
import { trackFlags, recordEvent, markDelivered, reportProblem, uploadPod } from '../carrier/execution/on-road.service';
import { deliveryCodeForCarrier, resendDeliveryCode } from '../trips/delivery-code.service';
import { whatsappActor } from './driver-actor';
import type { DeliveredInput, EventInput, PodInput, ProblemInput } from '../carrier/execution/on-road.service';

/**
 * The driver's own view and updates. A driver reaches only trips assigned to their Driver record in their own
 * carrier; any other id is a 404 (the same answer as for a trip that does not exist). Nothing here returns money
 * (rates, invoices, advances), the shipper's budget or notes, other drivers or other carriers.
 */
export interface DriverCtx {
  /** The user id in the app; `whatsapp:driver:<driverId>` on WhatsApp (a driver there has no login). Audit actor only. */
  actorId: string;
  name: string;
  carrierId: string;
  driverId: string;
  channel: 'APP' | 'WHATSAPP';
}

/** The context for a driver who acts on WhatsApp: no User row, the phone match already identified them. */
export function whatsappCtx(driver: { id: string; name: string; carrierId: string }): DriverCtx {
  return { actorId: whatsappActor(driver.id), name: driver.name, carrierId: driver.carrierId, driverId: driver.id, channel: 'WHATSAPP' };
}

const LABEL: Record<string, string> = {
  TRUCK_CONFIRMED: 'Assigned',
  CLEARED: 'Assigned',
  READY_FOR_PICKUP: 'Ready for pickup',
  IN_TRANSIT: 'On the road',
  ON_HOLD: 'On hold',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'Done',
  INVOICED: 'Done',
  CLOSED: 'Done',
};
/** A trip shows from assignment until a week after delivery; cancelled and unassigned trips disappear. */
const ACTIVE = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'ON_HOLD'] as const;
const DONE = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'] as const;
const RECENT_DAYS = 7;

const include = {
  pickupAddress: true,
  dropAddress: true,
  materials: { orderBy: { position: 'asc' as const } },
  documents: { where: { isVoid: false }, orderBy: { createdAt: 'asc' as const } },
  ewayBills: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' as const } },
};

const place = (a: { name: string; city: string; line1: string; contactName: string | null; contactPhone: string | null; hours: string | null } | null) =>
  a
    ? { name: a.name, city: a.city, address: a.line1, contactName: a.contactName, contactPhone: a.contactPhone, hours: a.hours }
    : null;

const first = (n: string) => n.trim().split(/\s+/)[0] ?? n;

/**
 * A driver may hold trips assigned while they had no login (or before notices were sent): an "assigned" notice for each
 * open trip that has none for its current assignment. Run on the first join and when the driver lists their trips.
 * Idempotent and safe in parallel (tellDriverAssigned). Never throws.
 */
export async function tellOpenTrips(userId: string) {
  try {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { driverId: true, companyId: true } });
    if (!u?.driverId) return;
    const trips = await prisma.trip.findMany({
      where: { carrierId: u.companyId, driverId: u.driverId, status: { in: [...ACTIVE] }, deliveredAt: null },
      include: { pickupAddress: true, dropAddress: true },
      orderBy: { pickupDate: 'asc' },
    });
    for (const t of trips) await tellDriverAssigned(u.driverId, t, t.truckNumber ?? '', true);
  } catch (e) {
    console.error('Could not tell the driver about their trips', e);
  }
}

export async function ownTrip(d: DriverCtx, id: string) {
  const t = await prisma.trip.findFirst({
    where: {
      id,
      carrierId: d.carrierId,
      driverId: d.driverId,
      // Same cut-off as the list: finished trips stay openable only for RECENT_DAYS after delivery.
      OR: [{ status: { in: [...ACTIVE] } }, { status: { in: [...DONE] }, deliveredAt: { gte: new Date(Date.now() - RECENT_DAYS * 86400_000) } }],
    },
    include,
  });
  if (!t) throw notFound('That shipment is not assigned to you.');
  return t;
}

/** When the assignment last happened and whether this driver has acknowledged it since. */
async function ackState(tripId: string, driverId: string) {
  // Only this driver's own acknowledgement counts: after a swap the new driver starts unacknowledged.
  // New rows carry data.driverId; old rows only have the driver's user id as actor.
  const user = await prisma.user.findFirst({ where: { driverId }, select: { id: true } });
  const rows = await prisma.auditLog.findMany({
    where: { tripId, action: { in: ['TRUCK_CONFIRMED', 'DRIVER_ACKNOWLEDGED'] } },
    orderBy: { createdAt: 'desc' },
    select: { action: true, createdAt: true, actor: true, data: true },
  });
  const mine = (r: (typeof rows)[number]) =>
    (r.data as { driverId?: string } | null)?.driverId === driverId || (!!user && r.actor === user.id);
  const ack = rows.find((r) => r.action === 'DRIVER_ACKNOWLEDGED' && mine(r));
  const assigned = rows.find((r) => r.action === 'TRUCK_CONFIRMED');
  return ack && (!assigned || ack.createdAt >= assigned.createdAt) ? ack.createdAt : null;
}

export async function listTrips(d: DriverCtx) {
  await tellOpenTrips(d.actorId);
  const since = new Date(Date.now() - RECENT_DAYS * 86400_000);
  const trips = await prisma.trip.findMany({
    where: {
      carrierId: d.carrierId,
      driverId: d.driverId,
      OR: [{ status: { in: [...ACTIVE] } }, { status: { in: [...DONE] }, deliveredAt: { gte: since } }],
    },
    include: { pickupAddress: true, dropAddress: true },
    orderBy: [{ pickupDate: 'asc' }, { createdAt: 'asc' }],
  });
  return trips.map((t) => ({
    id: t.id,
    number: t.number,
    status: t.status,
    label: LABEL[t.status] ?? t.status,
    group: (DONE as readonly string[]).includes(t.status) ? 'recent' : t.status === 'TRUCK_CONFIRMED' || t.status === 'CLEARED' ? 'upcoming' : 'current',
    pickupCity: t.pickupAddress?.city ?? null,
    dropCity: t.dropAddress?.city ?? null,
    pickupDate: isoDate(t.pickupDate),
    reportingAt: t.reportingAt,
    truckNumber: t.truckNumber,
  }));
}

export async function tripDetail(d: DriverCtx, id: string) {
  const t = await ownTrip(d, id);
  const flags = (await trackFlags([t.id])).get(t.id) ?? { pickup: false, drop: false };
  const lr = t.documents.find((x) => x.kind === 'LR');
  // E-way bills live in EwayBill (one per goods invoice); the driver sees the active numbers.
  const ewbNumbers = t.ewayBills.map((e) => e.number).filter((n): n is string => !!n);
  const hasPod = t.documents.some((x) => x.kind === 'POD');
  const allowed = {
    reachedPickup: t.status === 'READY_FOR_PICKUP' && !flags.pickup,
    loaded: t.status === 'READY_FOR_PICKUP' && flags.pickup,
    reachedDrop: t.status === 'IN_TRANSIT' && !flags.drop,
    delivered: t.status === 'IN_TRANSIT' && flags.drop,
    problem: t.status === 'IN_TRANSIT',
    pod: t.status === 'DELIVERED' && !hasPod,
  };
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    label: LABEL[t.status] ?? t.status,
    pickup: place(t.pickupAddress),
    drop: place(t.dropAddress),
    pickupDate: isoDate(t.pickupDate),
    reportingAt: t.reportingAt,
    pickupEta: t.pickupEta,
    expectedDeliveryAt: t.promisedEta,
    eta: t.eta,
    material: t.material,
    materials: t.materials.map((m) => ({ name: m.name, quantity: m.packageQty, unit: m.packageUnit })),
    weightKg: toNumber(t.weightKg),
    oversized: t.oversized,
    receiverContact: t.receiverContact,
    truckNumber: t.truckNumber,
    lrNumber: lr?.number ?? null,
    podUploaded: hasPod,
    ewayBillNumber: ewbNumbers.length ? ewbNumbers.join(', ') : null,
    steps: { reachedPickup: flags.pickup, reachedDrop: flags.drop },
    /** The consignee's delivery code: status only, never the code. */
    deliveryCode: allowed.delivered ? deliveryCodeForCarrier(t) : null,
    allowed,
    acknowledgedAt: await ackState(t.id, d.driverId),
  };
}

const actorOf = (d: DriverCtx): Actor => ({ id: d.actorId, name: d.name, roles: ['DRIVER'] });

/** The carrier's own people hear what their driver did (the shipper is told by the shared services). */
async function tellCarrier(d: DriverCtx, trip: { id: string; number: string }, what: string, body?: string) {
  await notifyCarrier(d.carrierId, {
    kind: NOTICE.DRIVER_UPDATE,
    tripId: trip.id,
    title: shortTitle(`${trip.number} ${first(d.name)}: ${what}`),
    body,
  });
}

const STEP_TEXT: Record<string, string> = {
  REACHED_PICKUP: 'reached pickup',
  LOADED: 'loaded, on the road',
  REACHED_DROP: 'reached drop',
  LOCATION: 'location update',
};

export async function recordStep(d: DriverCtx, id: string, input: EventInput) {
  const t = await ownTrip(d, id);
  await recordEvent(t.id, d.carrierId, actorOf(d), input, d.driverId);
  if (input.type !== 'LOCATION') return tellCarrier(d, t, STEP_TEXT[input.type]);
  // A location on its own is not news; a moved arrival time is, to both sides.
  if (!input.eta || input.eta.getTime() === t.eta?.getTime()) return;
  await tellCarrier(d, t, etaNotice(input.eta));
  await notifyShipper(t.shipperId, { kind: NOTICE.ETA_UPDATED, tripId: t.id, title: shortTitle(`${t.number} ${etaNotice(input.eta)}`) });
}

export async function deliver(d: DriverCtx, id: string, input: DeliveredInput) {
  const t = await ownTrip(d, id);
  await markDelivered(t.id, d.carrierId, actorOf(d), input, d.driverId);
  const short = input.shortQty ?? 0;
  const counts = [`${input.goodQty} good`, input.damagedQty > 0 && `${input.damagedQty} damaged`, short > 0 && `${short} missing`].filter(Boolean);
  await tellCarrier(d, t, 'delivered', counts.length > 1 ? `${counts.join(', ')}.` : undefined);
}

/** A new delivery code for the consignee (never shown to the driver); once a minute, only at the drop. */
export async function resendCode(d: DriverCtx, id: string) {
  const t = await ownTrip(d, id);
  await resendDeliveryCode(t.id, d.actorId, { carrierId: d.carrierId });
}

/** A delay or problem with a reason the shipper will read; the carrier decides the fix. */
export async function problem(d: DriverCtx, id: string, input: Omit<ProblemInput, 'proposal'>) {
  const t = await ownTrip(d, id);
  await reportProblem(t.id, d.carrierId, actorOf(d), { ...input, proposal: null }, d.driverId);
  const moved = input.arrival ? `, ${etaNotice(input.arrival.eta)}` : '';
  await tellCarrier(d, t, `${input.kind.toLowerCase().replace(/_/g, ' ')} reported${moved}`, input.description);
}

/** The signed LR photo. Nothing reads the photo, so a QR match is never claimed (qrMatched false) and a person reviews it. */
export async function uploadDriverPod(d: DriverCtx, id: string, photo: NonNullable<PodInput['photo']>, remarks: string | null) {
  const t = await ownTrip(d, id);
  const lr = t.documents.find((x) => x.kind === 'LR');
  await uploadPod(t.id, d.carrierId, actorOf(d), { lrNumber: lr?.number ?? '', photoUrl: null, remarks, photo, unverified: true }, d.driverId);
  await tellCarrier(d, t, 'POD uploaded');
}

/** "I have seen this trip": once per assignment; the carrier sees that the driver knows. */
export async function acknowledge(d: DriverCtx, id: string) {
  const t = await ownTrip(d, id);
  const already = await ackState(t.id, d.driverId);
  if (already) return { acknowledgedAt: already };
  await audit(d.actorId, 'DRIVER_ACKNOWLEDGED', { driver: d.name, driverId: d.driverId, channel: d.channel }, { tripId: t.id });
  await notifyCarrier(d.carrierId, {
    kind: NOTICE.DRIVER_ACKNOWLEDGED,
    tripId: t.id,
    title: shortTitle(`${t.number} ${first(d.name)} has seen the assignment`),
    body: t.truckNumber ? formatTruckNumber(t.truckNumber) : undefined,
  });
  return { acknowledgedAt: await ackState(t.id, d.driverId) };
}

const DECLINABLE = ['TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP'];

/** "I cannot take this trip": before loading only, once per assignment. An alert for the carrier, who reassigns; the trip itself does not change. */
export async function declineAssignment(d: DriverCtx, tripId: string): Promise<{ declinedAt: Date; already: boolean }> {
  const t = await ownTrip(d, tripId);
  if (!DECLINABLE.includes(t.status)) throw new HttpError(409, 'WRONG_STATE', 'You can only decline before loading.');
  const user = await prisma.user.findFirst({ where: { driverId: d.driverId }, select: { id: true } });
  const rows = await prisma.auditLog.findMany({
    where: { tripId: t.id, action: { in: ['TRUCK_CONFIRMED', 'DRIVER_DECLINED'] } },
    orderBy: { createdAt: 'desc' },
    select: { action: true, createdAt: true, actor: true, data: true },
  });
  const assigned = rows.find((r) => r.action === 'TRUCK_CONFIRMED');
  const prior = rows.find(
    (r) =>
      r.action === 'DRIVER_DECLINED' &&
      ((r.data as { driverId?: string } | null)?.driverId === d.driverId || (!!user && r.actor === user.id)) &&
      (!assigned || r.createdAt >= assigned.createdAt),
  );
  if (prior) return { declinedAt: prior.createdAt, already: true };
  await audit(d.actorId, 'DRIVER_DECLINED', { driver: d.name, driverId: d.driverId, channel: d.channel }, { tripId: t.id });
  await notifyCarrier(d.carrierId, {
    kind: NOTICE.DRIVER_DECLINED,
    tripId: t.id,
    title: shortTitle(`${t.number} ${first(d.name)} declined the trip`),
    body: 'Reassign a driver.',
  });
  return { declinedAt: new Date(), already: false };
}
