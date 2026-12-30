import type { Driver, Truck } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { HttpError, badRequest, forbidden } from '../../../errors/http-error';
import { toNumber } from '../../../utils/number.utils';
import { isoDate } from '../../../utils/format.utils';
import { docState, formatTruckNumber } from '../../../utils/carrier.utils';
import type { Actor } from '../../../types/auth.types';
import { loadTrip } from '../../tender/tender.service';
import { auditWith, inTx, type After, type Db } from '../../trips/trip.tx';
import { ewbVehicleUpdateNeeded } from '../../eway/eway.query';
import { tellDriverAssigned, tellDriverOff, tellDriverRescheduled } from '../../notifications/driver-notice';
import { inBackground, notifyAssignedWhatsApp } from '../../whatsapp/outbound.service';
import { notifyTruckAssigned } from '../../notifications/shipper-trip.notices';
import { truckStatus } from '../fleet/fleet.mapper';
import { BUSY } from '../fleet/fleet.constants';
import { busyDuring, loadWindow, today, type Window } from '../fleet/occupancy';
import { explainNoSuggestion } from './no-suggestion';

/**
 * Carrier phase 4: assign a truck and driver. The LR is issued by the carrier (trips/lr.service.ts).
 * Status changes match the shared flow: AWARDED → TRUCK_CONFIRMED (truck assigned) → READY_FOR_PICKUP (LR issued).
 * The shipper sees the same fields and the same audit events (TRUCK_CONFIRMED, DOCUMENTS_ISSUED) as before.
 */

const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);

/** Statuses where the carrier can still assign or change the truck (before the LR is issued). */
export const ASSIGNABLE = ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED'] as const;

const LIGHT_TYPES = ['14ft', '17ft', '19ft'];
/** Licence classes in order of what they may drive. */
const CLASS_RANK: Record<string, number> = { LGV: 1, MGV: 2, HGV: 3, EHV: 4 };
/**
 * Lowest licence class a truck needs: up to 7.5 t (and a light body) → LGV; up to 12 t → MGV; heavier → HGV.
 * With no capacity on record, light bodies (14–19 ft) need LGV and everything else HGV.
 */
export function requiredLicenceClass(truckType: string | null, capacityKg: number | null): 'LGV' | 'MGV' | 'HGV' {
  if (capacityKg != null && capacityKg > 0) {
    if (capacityKg <= 7500 && (!truckType || LIGHT_TYPES.includes(truckType))) return 'LGV';
    if (capacityKg <= 12000) return 'MGV';
    return 'HGV';
  }
  return !truckType || LIGHT_TYPES.includes(truckType) ? 'LGV' : 'HGV';
}
const LICENCE_NAMES: Record<string, string> = { LGV: 'light', MGV: 'medium', HGV: 'heavy', EHV: 'extra heavy' };
/** True when the driver's class does not cover the truck. */
export const licenceTooLow = (licenceClass: string, truckType: string | null, capacityKg: number | null) =>
  (CLASS_RANK[licenceClass] ?? 0) < CLASS_RANK[requiredLicenceClass(truckType, capacityKg)];

/** Problems with a truck/driver pair that only the owner can override. */
export function complianceIssues(truck: Truck, driver: Driver, tripTruckType: string | null, on?: Date) {
  const issues: string[] = [];
  const ts = truckStatus(truck, null, on);
  for (const d of ts.docs)
    if (d.state === 'EXPIRED' || d.state === 'MISSING')
      issues.push(`${formatTruckNumber(truck.number)}: ${d.label} ${d.state === 'EXPIRED' ? 'expired' : 'missing'}`);
  const ls = docState(driver.licenceExpiry, on);
  if (!driver.licenceNumber || !driver.licenceClass || ls === 'MISSING')
    issues.push(`${driver.name}: licence details missing`);
  else if (ls === 'EXPIRED') issues.push(`${driver.name}: licence expired`);
  if (driver.licenceClass && licenceTooLow(driver.licenceClass, truck.truckType, toNumber(truck.capacityKg))) {
    const need = requiredLicenceClass(truck.truckType, toNumber(truck.capacityKg));
    issues.push(
      `${driver.name}: ${driver.licenceClass} licence does not cover a ${truck.truckType} truck (needs ${need}, ${LICENCE_NAMES[need]} goods vehicle, or higher)`,
    );
  }
  if (tripTruckType && truck.truckType !== tripTruckType)
    issues.push(`${formatTruckNumber(truck.number)} is ${truck.truckType}; the shipment needs ${tripTruckType}`);
  return issues;
}

/** Busy trucks and drivers during the window (default: today), as id → "SH-x until 21 Dec". */
export async function busyIds(carrierId: string, exceptTripId: string, db: Db = prisma, w: Window = today()) {
  return busyDuring(carrierId, w, exceptTripId, db, { strict: true });
}

const ON_ROAD_TAIL = / \((late, )?on the road\)$/;
/** "TN 09 YY 0042 is still on SH-24408 (not delivered yet)." for an on-road trip, else "... is already on SH-x until 21 Dec." */
export const busyMessage = (who: string, on: string) =>
  ON_ROAD_TAIL.test(on) ? `${who} is still on ${on.replace(ON_ROAD_TAIL, '')} (not delivered yet).` : `${who} is already on ${on}.`;

/** Choices for the assign form: trucks of the load's type first, free and compliant ones first. */
export async function assignmentOptions(
  carrierId: string,
  trip: { id: string; truckType: string | null; weightKg?: unknown; pickupDate?: Date | null; reportingAt?: Date | null; quotes?: { carrierId: string; transitDays: number | null }[] },
) {
  const win = loadWindow(trip, carrierId);
  const pickupOn = trip.pickupDate ?? trip.reportingAt ?? undefined; // papers and licences are judged on the pickup day
  const [trucks, drivers, busy] = await Promise.all([
    prisma.truck.findMany({ where: { carrierId, isActive: true } }),
    prisma.driver.findMany({ where: { carrierId, isActive: true }, orderBy: { name: 'asc' } }),
    busyIds(carrierId, trip.id, prisma, win),
  ]);
  const rank = { READY: 0, EXPIRING: 1, ON_TRIP: 2, BLOCKED: 3, INACTIVE: 4 } as const;
  const truckRows = trucks
    .map((t) => {
      const s = truckStatus(t, busy.truck.get(t.id) ?? null, pickupOn);
      return {
        id: t.id,
        number: formatTruckNumber(t.number),
        truckType: t.truckType,
        matchesType: t.truckType === trip.truckType,
        status: s.status,
        note: s.note,
        usualDriverId: t.usualDriverId,
        capacityKg: toNumber(t.capacityKg),
      };
    })
    .sort(
      (a, b) =>
        Number(b.matchesType) - Number(a.matchesType) ||
        rank[a.status] - rank[b.status] ||
        a.number.localeCompare(b.number),
    );
  const driverRows = drivers
    .map((d) => {
      const ls = docState(d.licenceExpiry, pickupOn);
      const blocked = !d.licenceNumber || !d.licenceClass || ls === 'EXPIRED' || ls === 'MISSING';
      const leave = busy.leave.get(d.id);
      const on = busy.driver.get(d.id);
      return {
        id: d.id,
        name: d.name,
        phone: d.phone,
        licenceClass: d.licenceClass,
        licenceExpiry: isoDate(d.licenceExpiry),
        status: blocked ? 'BLOCKED' : leave ? 'LEAVE' : on ? 'ON_TRIP' : 'FREE',
        note: blocked
          ? ls === 'EXPIRED'
            ? 'Licence expired'
            : 'Licence details missing'
          : leave
            ? `On leave ${leave.text}`
            : on
            ? `On ${on}`
            : ls === 'EXPIRING'
              ? `Licence expires ${isoDate(d.licenceExpiry)}`
              : 'Licence valid',
      };
    })
    .sort(
      (a, b) =>
        (({ FREE: 0, ON_TRIP: 1, LEAVE: 2, BLOCKED: 3 })[a.status] ?? 4) - ({ FREE: 0, ON_TRIP: 1, LEAVE: 2, BLOCKED: 3 }[b.status] ?? 4),
    );
  const idle = await lastTripEnd(trucks.map((t) => t.id));
  const suggested = suggestAssignment(truckRows, driverRows, trip, idle);
  const noSuggestion = suggested.pick ? null : await explainNoSuggestion(carrierId, trip, truckRows, driverRows, suggested.why);
  return {
    trucks: truckRows,
    drivers: driverRows,
    suggested: suggested.pick,
    /** Why there is no suggestion (null when there is one). */
    noSuggestionReason: noSuggestion?.message ?? null,
    noSuggestion,
  };
}

/** When each truck last finished (or was last updated on) a trip; trucks never used are missing from the map. */
async function lastTripEnd(truckIds: string[]) {
  if (!truckIds.length) return new Map<string, number>();
  const rows = await prisma.trip.groupBy({
    by: ['truckId'],
    where: { truckId: { in: truckIds }, status: { notIn: [...BUSY] } },
    _max: { lastUpdateAt: true },
  });
  return new Map(rows.filter((r) => r.truckId && r._max.lastUpdateAt).map((r) => [r.truckId!, +r._max.lastUpdateAt!]));
}

type TruckRow = { id: string; number: string; truckType: string; matchesType: boolean; status: string; usualDriverId: string | null; capacityKg: number | null };
type DriverRow = { id: string; name: string; licenceClass: string | null; status: string; note: string };

/**
 * The truck and driver to preselect (fixed rule, not AI). Truck: the load's type, READY (EXPIRING only when
 * none is READY), big enough for the weight and the smallest that fits, then the one idle longest.
 * Driver: the truck's usual driver if FREE and licensed for it, else the first FREE driver whose licence covers it.
 */
export function suggestAssignment(
  trucks: TruckRow[],
  drivers: DriverRow[],
  trip: { truckType: string | null; weightKg?: unknown },
  idleSince: Map<string, number> = new Map(),
): { pick: { truckId: string; driverId: string; reason: string } | null; why: string } {
  const weight = toNumber(trip.weightKg as never);
  const ofType = trucks.filter((t) => t.matchesType);
  if (!ofType.length) return { pick: null, why: `You have no ${trip.truckType ?? 'matching'} truck.` };
  const free = ofType.filter((t) => t.status === 'READY');
  const pool = free.length ? free : ofType.filter((t) => t.status === 'EXPIRING');
  if (!pool.length) return { pick: null, why: `No ${trip.truckType ?? ''} truck is free with valid papers.`.replace('  ', ' ') };
  const fits = weight && weight > 0 ? pool.filter((t) => t.capacityKg == null || t.capacityKg >= weight) : pool;
  if (!fits.length) return { pick: null, why: `No free ${trip.truckType ?? ''} truck can carry ${Math.round(weight! / 100) / 10} t.`.replace('  ', ' ') };
  const sorted = [...fits].sort(
    (a, b) =>
      (a.capacityKg ?? Infinity) - (b.capacityKg ?? Infinity) ||
      (idleSince.get(a.id) ?? 0) - (idleSince.get(b.id) ?? 0) ||
      a.number.localeCompare(b.number),
  );
  const licensed = (d: DriverRow, t: TruckRow) =>
    d.status === 'FREE' && !!d.licenceClass && !licenceTooLow(d.licenceClass, t.truckType, t.capacityKg);
  // Try trucks in order; the first one that has a driver wins.
  for (const t of sorted) {
    const usual = t.usualDriverId ? drivers.find((d) => d.id === t.usualDriverId) : undefined;
    const others = drivers
      .filter((d) => licensed(d, t))
      .sort((a, b) => Number(/expires/.test(a.note)) - Number(/expires/.test(b.note)));
    const driver = usual && licensed(usual, t) ? usual : others[0];
    if (!driver) continue;
    const label = `${t.status === 'EXPIRING' ? 'Papers expiring soon: ' : 'Free '}${t.truckType}`;
    return {
      pick: {
        truckId: t.id,
        driverId: driver.id,
        reason: `${label} ${t.number}, ${driver === usual ? 'usual driver' : 'free driver'} ${driver.name}`,
      },
      why: '',
    };
  }
  return {
    pick: null,
    why: drivers.some((d) => d.status === 'FREE')
      ? `No driver with a licence for a ${trip.truckType ?? 'matching'} truck.`
      : 'No driver is free on that date.',
  };
}

const activeLr = <T extends { kind: string; isVoid: boolean }>(docs: T[]) =>
  docs.find((d) => d.kind === 'LR' && !d.isVoid);

async function ownTrip(tripId: string, carrierId: string, db: Db = prisma) {
  const trip = await loadTrip(tripId, undefined, db);
  if (trip.carrierId !== carrierId) throw wrongState('This shipment is not assigned to your company.');
  return trip;
}

export interface AssignInput {
  truckId: string;
  driverId: string;
  pickupEta: Date | null;
  override: { reason: string } | null;
}

/**
 * Every check of an assignment, with nothing written: the state, the LR, the truck and driver, busy and compliance.
 * assignTruck writes after it; the assistant runs it first to prepare its card.
 */
export async function checkAssignment(tripId: string, carrierId: string, by: Actor, d: AssignInput, db: Db = prisma) {
  const trip = await ownTrip(tripId, carrierId, db);
  if (!(ASSIGNABLE as readonly string[]).includes(trip.status))
    throw wrongState(
      'A truck can be assigned only after the shipper approves, and changed only before the LR is issued.',
    );
  if (activeLr(trip.documents))
    throw wrongState('The shipper has already issued the LR, so the truck can no longer be changed.');
  const [truck, driver] = await Promise.all([
    db.truck.findFirst({ where: { id: d.truckId, carrierId } }),
    db.driver.findFirst({ where: { id: d.driverId, carrierId } }),
  ]);
  if (!truck) throw badRequest('Pick one of your trucks.', { truckId: 'Pick one of your trucks.' });
  if (!driver) throw badRequest('Pick one of your drivers.', { driverId: 'Pick one of your drivers.' });
  if (!truck.isActive) throw badRequest('That truck is deactivated.', { truckId: 'That truck is deactivated.' });
  if (!driver.isActive) throw badRequest('That driver is deactivated.', { driverId: 'That driver is deactivated.' });
  const busy = await busyIds(carrierId, trip.id, db, loadWindow(trip, carrierId));
  if (busy.truck.has(truck.id))
    throw new HttpError(
      409,
      'TRUCK_BUSY',
      busyMessage(formatTruckNumber(truck.number), busy.truck.get(truck.id)!),
    );
  if (busy.leave.has(driver.id))
    throw new HttpError(409, 'DRIVER_ON_LEAVE', `${driver.name} is on leave ${busy.leave.get(driver.id)!.text}.`);
  if (busy.driver.has(driver.id))
    throw new HttpError(409, 'DRIVER_BUSY', busyMessage(driver.name, busy.driver.get(driver.id)!));

  const issues = complianceIssues(truck, driver, trip.truckType, trip.pickupDate ?? trip.reportingAt ?? undefined);
  if (issues.length) {
    if (!d.override)
      throw new HttpError(
        409,
        'COMPLIANCE_BLOCKED',
        `Cannot assign: ${issues.join('; ')}. Only the owner can override with a reason.`,
        { issues: issues.join('; ') },
      );
    if (!by.roles.includes('OWNER')) throw forbidden('Only the owner can override a compliance block.');
  }
  // A pending advance belongs to the current driver; paid ones stay with that driver. Decide or cancel it first.
  if (trip.driverId && trip.driverId !== driver.id) {
    const waiting = await db.driverAdvance.count({
      where: { tripId: trip.id, driverId: trip.driverId, kind: 'ADVANCE', status: 'PENDING_APPROVAL' },
    });
    if (waiting)
      throw new HttpError(
        409,
        'ADVANCE_PENDING',
        `${trip.driverName ?? 'The current driver'} has an advance waiting for approval on this shipment. Approve, reject or cancel it before changing the driver.`,
      );
  }
  return { trip, truck, driver, issues };
}

/** Assign (or change) the truck and driver. Compliance problems block unless the owner overrides with a reason. */
export async function assignTruckTx(
  db: Db,
  tripId: string,
  carrierId: string,
  by: Actor,
  d: AssignInput,
): Promise<After> {
  // Two trips may be assigned the same truck or driver at the same moment. "Busy" is read from the trips, so
  // lock the truck and driver rows (truck first, then driver, everywhere) before the busy check: the second
  // transaction waits here, then sees the first one's trip and fails with TRUCK_BUSY / DRIVER_BUSY.
  await db.$queryRaw`SELECT id FROM "Truck" WHERE id = ${d.truckId} AND "carrierId" = ${carrierId} FOR UPDATE`;
  await db.$queryRaw`SELECT id FROM "Driver" WHERE id = ${d.driverId} AND "carrierId" = ${carrierId} FOR UPDATE`;
  const { trip, truck, driver, issues } = await checkAssignment(tripId, carrierId, by, d, db);
  const reassigned = !!trip.truckId;
  await db.trip.update({
    where: { id: trip.id },
    data: {
      status: 'TRUCK_CONFIRMED',
      truckId: truck.id,
      driverId: driver.id,
      truckNumber: formatTruckNumber(truck.number),
      driverName: driver.name,
      driverPhone: driver.phone,
      pickupEta: d.pickupEta,
      lastUpdateAt: new Date(),
    },
  });
  return async (meta) => {
    const audit = auditWith(meta);
    await audit(
      `carrier:${carrierId}`,
      'TRUCK_CONFIRMED',
      { truck: formatTruckNumber(truck.number), driver: driver.name, by: by.name, reassigned },
      { tripId: trip.id },
    );
    // The driver (when they have a login): new on the trip, taken off it, or the same driver with a new time or truck.
    const next = { ...trip, pickupEta: d.pickupEta };
    const nextTruck = formatTruckNumber(truck.number);
    if (trip.driverId !== driver.id) {
      await tellDriverOff(trip.driverId, trip);
      await tellDriverAssigned(driver.id, next, nextTruck);
      inBackground(notifyAssignedWhatsApp(driver.id, next, nextTruck));
    } else if (trip.truckNumber !== nextTruck) {
      await tellDriverAssigned(driver.id, next, nextTruck);
      inBackground(notifyAssignedWhatsApp(driver.id, next, nextTruck));
    } else if (d.pickupEta && d.pickupEta.getTime() !== trip.pickupEta?.getTime()) await tellDriverRescheduled(driver.id, next);
    await notifyTruckAssigned(trip.shipperId, trip.id, trip.number, reassigned, {
      truckNumber: formatTruckNumber(truck.number),
      driverName: driver.name,
      pickupEta: d.pickupEta,
    });
    if (issues.length) {
      await audit(
        by.id,
        'ASSIGNMENT_OVERRIDE',
        { owner: by.name, truck: formatTruckNumber(truck.number), driver: driver.name, issues },
        { tripId: trip.id, reason: d.override!.reason },
      );
    }
  };
}

/** Assign or change the truck. Returns the e-way bills that now name another vehicle (no provider call is made). */
export async function assignTruck(tripId: string, carrierId: string, by: Actor, d: AssignInput) {
  await inTx((db) => assignTruckTx(db, tripId, carrierId, by, d));
  return { ewbVehicleUpdateNeeded: await ewbVehicleUpdateNeeded(tripId) };
}
