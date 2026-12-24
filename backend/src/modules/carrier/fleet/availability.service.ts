import { LEAVE_APPROVED } from '../../../constants/carrier.constants';
import { prisma } from '../../../lib/prisma';
import { docState } from '../../../utils/carrier.utils';
import { formatTruckNumber } from '../../../utils/carrier.utils';
import { dayNum, dayText, occupiedSlots, type Slot } from './occupancy';
import { truckStatus } from './fleet.mapper';

type State = 'FREE' | 'BUSY' | 'BLOCKED' | 'INACTIVE' | 'LEAVE';
interface Cell {
  date: string;
  status: State;
  note: string;
  tripId: string | null;
  tripNumber: string | null;
}

const DAY = 86_400_000;
const dayIso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

const busyNote = (s: Slot) =>
  `On ${s.number}, ${s.route}, ${s.end == null ? 'until delivered' : `until ${dayText(s.end)}`}`;

/**
 * Trucks and drivers of one carrier by day: the status at the chosen moment, and one cell per day for `days` days.
 * Busy uses the shared occupancy rule (fleet/occupancy.ts); papers and licences are judged on each day. Only this
 * carrier's own trucks, drivers and trips are read. A trip is not busy on its pickup day before its reporting time.
 */
export async function fleetAvailability(carrierId: string, at: Date, days: number, truckType: string | null) {
  const d0 = dayNum(at);
  const n = Math.min(Math.max(Math.round(days) || 7, 1), 14);
  const [allTrucks, drivers, slots, leaves] = await Promise.all([
    prisma.truck.findMany({ where: { carrierId }, orderBy: { number: 'asc' } }),
    prisma.driver.findMany({ where: { carrierId }, orderBy: { name: 'asc' } }),
    occupiedSlots({ carrierId }),
    prisma.driverLeave.findMany({ where: { carrierId, cancelledAt: null, status: LEAVE_APPROVED, toDate: { gte: new Date(d0 * DAY) } }, orderBy: { fromDate: 'asc' } }),
  ]);
  const trucks = truckType ? allTrucks.filter((t) => t.truckType === truckType) : allTrucks;
  const driverName = new Map(drivers.map((d) => [d.id, d.name]));

  const cells = (list: Slot[], blocked: (d: number) => string | null, active: boolean, away?: (d: number) => string | null): Cell[] =>
    Array.from({ length: n }, (_, i) => {
      const d = d0 + i;
      const date = dayIso(d);
      if (!active) return { date, status: 'INACTIVE', note: 'Deactivated', tripId: null, tripNumber: null };
      const gone = away?.(d);
      if (gone) return { date, status: 'LEAVE', note: gone, tripId: null, tripNumber: null };
      const s = list.find((x) => x.start <= d && (x.end == null || x.end >= d));
      if (s) return { date, status: 'BUSY', note: busyNote(s), tripId: s.tripId, tripNumber: s.number };
      const b = blocked(d);
      if (b) return { date, status: 'BLOCKED', note: b, tripId: null, tripNumber: null };
      return { date, status: 'FREE', note: 'Free', tripId: null, tripNumber: null };
    });

  const truckRows = trucks.map((t) => {
    const mine = slots.filter((s) => s.truckId === t.id);
    const row = cells(
      mine,
      (d) => {
        const st = truckStatus(t, null, new Date(d * DAY));
        return st.status === 'BLOCKED' ? st.note : null;
      },
      t.isActive,
    );
    return {
      id: t.id,
      number: formatTruckNumber(t.number),
      truckType: t.truckType,
      capacityKg: t.capacityKg == null ? null : Number(t.capacityKg),
      usualDriver: t.usualDriverId ? (driverName.get(t.usualDriverId) ?? null) : null,
      ...pick(row[0], mine, at, d0),
      cells: row,
    };
  });
  const driverRows = drivers.map((dr) => {
    const mine = slots.filter((s) => s.driverId === dr.id);
    const row = cells(
      mine,
      (d) => {
        if (!dr.licenceNumber || !dr.licenceClass) return 'Licence details missing';
        const ls = docState(dr.licenceExpiry, new Date(d * DAY));
        return ls === 'EXPIRED' ? 'Licence expired' : ls === 'MISSING' ? 'Licence details missing' : null;
      },
      dr.isActive,
      (d) => {
        const l = leaves.find((x) => x.driverId === dr.id && dayNum(x.fromDate) <= d && dayNum(x.toDate) >= d);
        return l ? `On leave until ${dayText(dayNum(l.toDate))}` : null;
      },
    );
    return { id: dr.id, name: dr.name, phone: dr.phone, licenceClass: dr.licenceClass, licenceExpiry: dr.licenceExpiry ? dr.licenceExpiry.toISOString().slice(0, 10) : null, ...pick(row[0], mine, at, d0), cells: row };
  });
  const free = (rows: { status: State }[]) => rows.filter((r) => r.status === 'FREE').length;
  const live = (rows: { status: State }[]) => rows.filter((r) => r.status !== 'INACTIVE').length;
  return {
    at: at.toISOString(),
    days: Array.from({ length: n }, (_, i) => dayIso(d0 + i)),
    truckTypes: [...new Set(allTrucks.map((t) => t.truckType))].sort(),
    counts: {
      trucksFree: free(truckRows),
      trucks: live(truckRows),
      driversFree: free(driverRows),
      drivers: live(driverRows),
    },
    trucks: truckRows,
    drivers: driverRows,
  };
}

/** Status at the chosen moment: today's cell, except that a trip whose reporting time is still ahead has not taken the truck yet. */
function pick(first: Cell, mine: Slot[], at: Date, d0: number) {
  let c = first;
  if (c.status === 'BUSY') {
    const s = mine.find((x) => x.tripId === c.tripId)!;
    if (s.start === d0 && s.reportingAt && s.reportingAt.getTime() > at.getTime()) {
      c = { ...c, status: 'FREE', note: `Free until ${s.number} reports at ${s.reportingAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })}` };
    }
  }
  return { status: c.status, note: c.note, tripId: c.tripId, tripNumber: c.tripNumber };
}
