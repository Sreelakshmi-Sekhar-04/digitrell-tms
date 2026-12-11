import type { Driver, Truck } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { HttpError, badRequest, forbidden } from '../../../errors/http-error';
import { toNumber } from '../../../utils/number.utils';
import { isoDate } from '../../../utils/format.utils';
import { docState, formatTruckNumber } from '../../../utils/carrier.utils';
import type { Actor } from '../../../types/auth.types';
import { loadTrip } from '../../tender/tender.service';
import { auditWith, inTx, type After, type Db } from '../../trips/trip.tx';
import { truckStatus } from '../fleet/fleet.mapper';
import { BUSY } from '../fleet/fleet.constants';
import { notifyDriver } from '../../notifications/notification.service';
import { recordDriverAssignment } from './driver-history.service';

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
export function complianceIssues(truck: Truck, driver: Driver, tripTruckType: string | null) {
  const issues: string[] = [];
  const ts = truckStatus(truck, null);
  for (const d of ts.docs)
    if (d.state === 'EXPIRED' || d.state === 'MISSING')
      issues.push(`${formatTruckNumber(truck.number)}: ${d.label} ${d.state === 'EXPIRED' ? 'expired' : 'missing'}`);
  const ls = docState(driver.licenceExpiry);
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

export async function busyIds(carrierId: string, exceptTripId: string, db: Db = prisma) {
  const trips = await db.trip.findMany({
    where: { carrierId, id: { not: exceptTripId }, status: { in: [...BUSY] } },
    select: { number: true, truckId: true, driverId: true },
  });
  return {
    truck: new Map(trips.filter((t) => t.truckId).map((t) => [t.truckId!, t.number])),
    driver: new Map(trips.filter((t) => t.driverId).map((t) => [t.driverId!, t.number])),
  };
}

/** Choices for the assign form: trucks of the load's type first, free and compliant ones first. */
export async function assignmentOptions(carrierId: string, trip: { id: string; truckType: string | null }) {
  const [trucks, drivers, busy, carrier] = await Promise.all([
    prisma.truck.findMany({ where: { carrierId, isActive: true } }),
    prisma.driver.findMany({ where: { carrierId, isActive: true }, orderBy: { name: 'asc' } }),
    busyIds(carrierId, trip.id),
    prisma.company.findUnique({ where: { id: carrierId }, select: { name: true } }),
  ]);
  const rank = { READY: 0, EXPIRING: 1, ON_TRIP: 2, BLOCKED: 3, INACTIVE: 4 } as const;
  const truckRows = trucks
    .map((t) => {
      const s = truckStatus(t, busy.truck.get(t.id) ?? null);
      return {
        id: t.id,
        number: formatTruckNumber(t.number),
        truckType: t.truckType,
        matchesType: t.truckType === trip.truckType,
        status: s.status,
        note: s.note,
        usualDriverId: t.usualDriverId,
        capacityKg: toNumber(t.capacityKg),
        papers: s.docs.map((d) => ({ label: d.label, expiry: d.expiry, state: d.state })),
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
      const ls = docState(d.licenceExpiry);
      const blocked = !d.licenceNumber || !d.licenceClass || ls === 'EXPIRED' || ls === 'MISSING';
      const on = busy.driver.get(d.id);
      return {
        id: d.id,
        code: d.code,
        name: d.name,
        phone: d.phone,
        countryCode: d.countryCode,
        carrierName: carrier?.name ?? null,
        licenceClass: d.licenceClass,
        licenceExpiry: isoDate(d.licenceExpiry),
        status: blocked ? 'BLOCKED' : on ? 'ON_TRIP' : 'FREE',
        note: blocked
          ? ls === 'EXPIRED'
            ? 'Licence expired'
            : 'Licence details missing'
          : on
            ? `On ${on}`
            : ls === 'EXPIRING'
              ? `Licence expires ${isoDate(d.licenceExpiry)}`
              : 'Licence valid',
      };
    })
    .sort(
      (a, b) =>
        (({ FREE: 0, ON_TRIP: 1, BLOCKED: 2 })[a.status] ?? 3) - ({ FREE: 0, ON_TRIP: 1, BLOCKED: 2 }[b.status] ?? 3),
    );
  return { trucks: truckRows, drivers: driverRows };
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
  if (!truck.isActive)
    throw new HttpError(
      409,
      'TRUCK_INACTIVE',
      `${formatTruckNumber(truck.number)} is inactive. Reactivate the truck in Fleet or choose another truck.`,
      { truckId: 'That truck is inactive.' },
    );
  if (!driver.isActive)
    throw new HttpError(
      409,
      'DRIVER_INACTIVE',
      `${driver.name} (${driver.code}) is inactive. Reactivate the driver in Fleet or choose another driver.`,
      { driverId: 'That driver is inactive.' },
    );
  const busy = await busyIds(carrierId, trip.id, db);
  if (busy.truck.has(truck.id))
    throw new HttpError(
      409,
      'TRUCK_BUSY',
      `${formatTruckNumber(truck.number)} is already on ${busy.truck.get(truck.id)}.`,
    );
  if (busy.driver.has(driver.id))
    throw new HttpError(409, 'DRIVER_BUSY', `${driver.name} is already on ${busy.driver.get(driver.id)}.`);

  const issues = complianceIssues(truck, driver, trip.truckType);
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
  const history = await recordDriverAssignment(db, trip.id, driver.id, formatTruckNumber(truck.number), by.id);
  return async (meta) => {
    const audit = auditWith(meta);
    if (history.changed) {
      const lane = `${trip.pickupAddress?.city ?? ''} → ${trip.dropAddress?.city ?? ''}`;
      await notifyDriver(driver.id, {
        kind: 'TRIP_ASSIGNED',
        tripId: trip.id,
        title: `New trip ${trip.number}: ${lane}`,
        body: `Truck ${formatTruckNumber(truck.number)}. Open the trip for pickup details.`,
      });
      if (history.previousDriverId)
        await notifyDriver(history.previousDriverId, {
          kind: 'TRIP_REASSIGNED',
          tripId: trip.id,
          title: `${trip.number} has been given to another driver`,
          body: 'You no longer need to run this trip.',
        });
    }
    await audit(
      `carrier:${carrierId}`,
      'TRUCK_CONFIRMED',
      { truck: formatTruckNumber(truck.number), driver: driver.name, by: by.name, reassigned },
      { tripId: trip.id },
    );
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

export const assignTruck = (tripId: string, carrierId: string, by: Actor, d: AssignInput) =>
  inTx((db) => assignTruckTx(db, tripId, carrierId, by, d));
