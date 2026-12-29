import { prisma } from '../../lib/prisma';
import { badRequest } from '../../errors/http-error';
import { normCity } from '../../constants/city.constants';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { istToday } from '../../utils/date.utils';
import { DAY_MS } from '../../constants/time.constants';
import { MAX_DAYS_AHEAD } from './booking.constants';
import { MAX_WEIGHT_TONNES } from './booking.validation';
import { dayNum, occupiedSlots, overlaps, type Slot } from '../carrier/fleet/occupancy';
import { DEFAULT_TRIP_DAYS } from '../carrier/fleet/fleet.constants';
import { deliveryAfter, type EndOn } from './delivery-time';
import { licenceTooLow } from '../carrier/execution/assignment.service';
import { LEAVE_APPROVED, TRUCK_DOCUMENTS } from '../../constants/carrier.constants';
import { matchContractLines, type ContractLine } from '../tender/sourcing.service';
import { expiringSoon, validity } from '../masters/rate-card.utils';
import { listVehicleTypes, truckTypeNames } from '../masters/vehicle-type.service';

/*
 * Who can carry a load on a route, and whether they have a free truck, for the booking form and the chat.
 * Read only. A shipper sees a state and a free count per truck type for carriers in its own active list; never
 * plates, drivers, fleet size or any trip. Free trucks are not reserved: the carrier assigns after accepting.
 * The state and count show only for a carrier that has accepted a load from this shipper. For any other carrier it is
 * UNKNOWN, the same as a fleet not recorded, so listing a carrier without its agreement tells nothing about its trucks.
 */

export type FleetState = 'FREE' | 'NONE_FREE' | 'NO_TRUCK' | 'UNKNOWN';
export const MODES = ['CONTRACT', 'BROADCAST'] as const;
export type SourcingMode = (typeof MODES)[number];

const ELIGIBLE_CARRIER = (shipperId: string) => ({
  status: { in: ['ACTIVE', 'INVITED'] },
  listedBy: { some: { shipperId, isActive: true } },
});

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;
/** A day a booking could have. Others are treated as not chosen, so stepping through dates does not read out paper expiries. */
const bookableDay = (d: string) => isRealDay(d) && d >= istToday() && Date.parse(d) - Date.parse(istToday()) <= MAX_DAYS_AHEAD * DAY_MS;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const niceDay = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;

// ---------- contracts ----------

/** The shipper's current and upcoming contracts (rate cards) with carriers still in its active list; expired ones are left out. */
export async function activeContracts(companyId: string) {
  const cards = await prisma.rateCard.findMany({
    where: { shipperId: companyId, carrier: ELIGIBLE_CARRIER(companyId) },
    include: { carrier: { select: { name: true } }, lines: true },
    orderBy: { carrier: { name: 'asc' } },
  });
  const contracts = cards
    .filter((c) => validity(c) !== 'EXPIRED')
    .map((c) => {
      const routes = new Map<string, { origin: string; destination: string; types: Set<string>; rateFrom: number }>();
      const lines = c.lines.filter((l) => truckTypeNames().includes(l.truckType));
      for (const l of lines) {
        const key = `${normCity(l.origin)}|${normCity(l.destination)}`;
        const r = routes.get(key) ?? { origin: l.origin, destination: l.destination, types: new Set<string>(), rateFrom: Infinity };
        r.types.add(l.truckType);
        r.rateFrom = Math.min(r.rateFrom, toNumber(l.rate)!);
        routes.set(key, r);
      }
      const list = [...routes.values()].map((r) => ({
        origin: r.origin,
        destination: r.destination,
        truckTypes: [...r.types].sort(),
        rateFrom: r.rateFrom,
      }));
      return {
        id: c.id,
        carrierId: c.carrierId,
        carrierName: c.carrier.name,
        validFrom: isoDate(c.validFrom),
        validTo: isoDate(c.validTo),
        startsLater: validity(c) === 'NOT_STARTED',
        expiringSoon: expiringSoon(c),
        routeCount: list.length,
        truckTypes: [...new Set(lines.map((l) => l.truckType))].sort(),
        routes: list,
      };
    });
  return { contracts };
}

// ---------- fleet ----------

interface FleetTruck {
  type: string;
  capacityKg: number | null;
  /** Earliest expiry date among the five papers, or null when one is missing. */
  papersTo: string | null;
  /** Days this truck is taken by unfinished trips (any shipper's); the trip numbers never leave the server. */
  taken: { start: number; end: number }[];
}
type Fleets = Map<string, FleetTruck[]>;

/**
 * Carriers that have accepted a load from this shipper. A trip gets its carrier only when the carrier accepted the offer
 * or its own quote was awarded; a trip cancelled later still counts.
 */
export async function workedWith(shipperId: string, carrierIds: string[]): Promise<string[]> {
  const rows = await prisma.trip.findMany({
    where: { shipperId, carrierId: { in: carrierIds } },
    distinct: ['carrierId'],
    select: { carrierId: true },
  });
  return rows.map((r) => r.carrierId!);
}

/**
 * Active trucks per carrier, in three queries for all carriers: who this shipper has worked with, their trucks, then which
 * of them are on an unfinished trip (any shipper's). A carrier not worked with yet has an empty fleet here (UNKNOWN).
 */
export async function loadFleets(shipperId: string, carrierIds: string[]): Promise<Fleets> {
  const out: Fleets = new Map(carrierIds.map((id) => [id, []]));
  if (!carrierIds.length) return out;
  const known = await workedWith(shipperId, carrierIds);
  if (!known.length) return out;
  const trucks = await prisma.truck.findMany({ where: { carrierId: { in: known }, isActive: true } });
  const slots = trucks.length ? await occupiedSlots({ truckId: { in: trucks.map((t) => t.id) } }) : [];
  for (const t of trucks) {
    const dates = TRUCK_DOCUMENTS.map((d) => isoDate(t[d.key]));
    out.get(t.carrierId)!.push({
      type: t.truckType,
      capacityKg: toNumber(t.capacityKg),
      papersTo: dates.some((d) => d == null) ? null : dates.sort()[0],
      taken: slots.filter((x) => x.truckId === t.id).map(({ start, end }) => ({ start, end })),
    });
  }
  return out;
}

/** State and free count of one truck type at one carrier, for the pickup day and the weight (kg, null when unknown). */
export function fleetOf(
  fleet: FleetTruck[],
  type: string,
  day: string,
  weightKg: number | null,
  typeMaxKg: Map<string, number>,
  /** Last day the load holds the truck (IST day number). */
  endDay: number,
): { fleet: FleetState; freeCount: number | null } {
  if (!fleet.length) return { fleet: 'UNKNOWN', freeCount: null };
  const fits = fleet.filter((t) => {
    if (t.type !== type) return false;
    const cap = t.capacityKg ?? typeMaxKg.get(type) ?? null;
    return weightKg == null || cap == null || cap >= weightKg;
  });
  if (!fits.length) return { fleet: 'NO_TRUCK', freeCount: 0 };
  // A missing paper date counts as not valid; papers are judged on the pickup day.
  const win = holdWindow(day, endDay);
  const free = fits.filter((t) => !t.taken.some((x) => overlaps(x, win)) && t.papersTo != null && t.papersTo >= day).length;
  return free ? { fleet: 'FREE', freeCount: free } : { fleet: 'NONE_FREE', freeCount: 0 };
}

// ---------- who is free on a day (the one rule behind Contract and Broadcast) ----------

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Sat 19 Dec" for a YYYY-MM-DD day. */
export const dayLabel = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return `${WEEKDAYS[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`;
};
export const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

interface PoolTruck { id: string; carrierId: string; type: string; capacityKg: number | null; papersTo: string | null }
interface PoolDriver { id: string; carrierId: string; licenceClass: string | null; licenceTo: string | null }
interface Pool {
  trucks: PoolTruck[];
  drivers: PoolDriver[];
  slots: Slot[];
  leave: { driverId: string; from: number; to: number }[];
  /** Carriers this shipper has accepted a load from: only for these may the shipper hear which were left out. */
  usual: Set<string>;
  typeMax: Map<string, number>;
}

/**
 * Every given carrier's real fleet, read server-side whoever asks (a carrier never worked with must still be able to get
 * loads). What leaves this file is only who is free, never trucks, drivers or trips.
 */
async function loadPool(shipperId: string, carrierIds: string[]): Promise<Pool> {
  const ids = [...new Set(carrierIds)];
  if (!ids.length) return { trucks: [], drivers: [], slots: [], leave: [], usual: new Set(), typeMax: new Map() };
  const [trucks, drivers, slots, leave, usual, types] = await Promise.all([
    prisma.truck.findMany({ where: { carrierId: { in: ids }, isActive: true } }),
    prisma.driver.findMany({ where: { carrierId: { in: ids }, isActive: true } }),
    occupiedSlots({ carrierId: { in: ids } }),
    prisma.driverLeave.findMany({ where: { carrierId: { in: ids }, cancelledAt: null, status: LEAVE_APPROVED, toDate: { gte: new Date(Date.now() - 2 * DAY_MS) } } }),
    workedWith(shipperId, ids),
    typeMaxMap(),
  ]);
  return {
    trucks: trucks.map((t) => {
      const dates = TRUCK_DOCUMENTS.map((d) => isoDate(t[d.key]));
      return {
        id: t.id,
        carrierId: t.carrierId,
        type: t.truckType,
        capacityKg: toNumber(t.capacityKg),
        papersTo: dates.some((d) => d == null) ? null : dates.sort()[0],
      };
    }),
    drivers: drivers.map((d) => ({ id: d.id, carrierId: d.carrierId, licenceClass: d.licenceClass, licenceTo: isoDate(d.licenceExpiry) })),
    slots,
    leave: leave.map((l) => ({ driverId: l.driverId, from: dayNum(l.fromDate), to: dayNum(l.toDate) })),
    usual: new Set(usual),
    typeMax: types.max,
  };
}

/** The days a load holds a truck and driver: pickup day to its last day, as assignment counts them. */
const holdWindow = (day: string, endDay: number) => {
  const start = Date.parse(day) / DAY_MS;
  return { start, end: Math.max(start, endDay) };
};

/** Trucks of the type (big enough for the weight) free with valid papers, with a free, licensed driver not on leave. */
function freeTrucksOn(p: Pool, carrierId: string, type: string, day: string, weightKg: number | null, endDay: number): PoolTruck[] {
  const win = holdWindow(day, endDay);
  // A pickup after the delivery day cannot be booked.
  if (endDay < win.start) return [];
  const trucks = p.trucks.filter((t) => {
    if (t.carrierId !== carrierId || t.type !== type) return false;
    const cap = t.capacityKg ?? p.typeMax.get(type) ?? null;
    if (weightKg != null && cap != null && cap < weightKg) return false;
    return t.papersTo != null && t.papersTo >= day && !p.slots.some((s) => s.truckId === t.id && overlaps(s, win));
  });
  if (!trucks.length) return [];
  const drivers = p.drivers.filter(
    (d) =>
      d.carrierId === carrierId &&
      !!d.licenceClass &&
      d.licenceTo != null &&
      d.licenceTo >= day &&
      !p.slots.some((s) => s.driverId === d.id && overlaps(s, win)) &&
      !p.leave.some((l) => l.driverId === d.id && l.from <= win.end && l.to >= win.start),
  );
  return trucks.filter((t) => drivers.some((d) => !licenceTooLow(d.licenceClass!, t.type, t.capacityKg)));
}
const carrierFreeOn = (p: Pool, carrierId: string, type: string, day: string, weightKg: number | null, endDay: number) =>
  freeTrucksOn(p, carrierId, type, day, weightKg, endDay).length > 0;

/** One truck type on one day, with the carriers the booking would ask. */
export interface LoadOption {
  truckType: string;
  day: string;
  carrierIds: string[];
  end: EndOn;
}

/** `weightCheck` over one read of these carriers' fleets, for any number of option lists. */
export async function weightChecker(shipperId: string, carrierIds: string[]) {
  const pool = await loadPool(shipperId, carrierIds);
  return (options: LoadOption[], weightTonnes: number) => weightCheck(pool, options, weightTonnes);
}

/**
 * Whether the weight is what stops a load. `fits`: some option has a free carrier for it. `anyWeight`: some option has one
 * with the weight ignored. `limitKg`: the most a free truck takes, only from carriers this shipper has worked with.
 */
function weightCheck(pool: Pool, options: LoadOption[], weightTonnes: number) {
  let fits = false;
  let anyWeight = false;
  let limitKg: number | null = null;
  for (const o of options)
    for (const id of o.carrierIds) {
      const endDay = o.end(o.day, id);
      if (carrierFreeOn(pool, id, o.truckType, o.day, weightTonnes * 1000, endDay)) fits = true;
      const free = freeTrucksOn(pool, id, o.truckType, o.day, null, endDay);
      if (free.length) anyWeight = true;
      if (!pool.usual.has(id)) continue;
      for (const t of free) {
        const cap = t.capacityKg ?? pool.typeMax.get(t.type) ?? null;
        if (cap != null && cap > (limitKg ?? 0)) limitKg = cap;
      }
    }
  return { fits, anyWeight, limitKg };
}

/**
 * "10 t is too heavy for the trucks available on Kochi → Kozhikode. Try 7 t or less per truck, or book the load as separate
 * trucks." `truck`: named when another truck type would take more. No figure when `limitKg` is not known to the shipper.
 */
export function tooHeavyText(weight: string, route: string, limitKg: number | null, truck: string | null) {
  const less = limitKg == null ? 'a lower weight per truck' : `${Math.floor(limitKg / 10) / 100} t or less per truck`;
  return truck
    ? `${weight} is too heavy for the ${truck} trucks available on ${route}. Choose another truck type, or try ${less}.`
    : `${weight} is too heavy for the trucks available on ${route}. Try ${less}, or book the load as separate trucks.`;
}

export interface FreeCarriers {
  /** Which of the carriers can take the load picked up on the day and held until `end`. */
  on: (day: string, end: EndOn) => Set<string>;
  /** Carriers this shipper has worked with: the only ones it may hear "left out" for. */
  usual: Set<string>;
}

/** One read of the carriers' fleets, then any number of days checked in memory. Carriers with nothing recorded are never free. */
export async function freeCarriers(
  shipperId: string,
  carrierIds: string[],
  truckType: string,
  weightTonnes: number | null,
): Promise<FreeCarriers> {
  const pool = await loadPool(shipperId, carrierIds);
  const ids = [...new Set(carrierIds)];
  const kg = weightTonnes != null && weightTonnes > 0 ? weightTonnes * 1000 : null;
  return { on: (day, end) => new Set(ids.filter((id) => carrierFreeOn(pool, id, truckType, day, kg, end(day, id)))), usual: pool.usual };
}

export const FREE_DAYS_AHEAD = 7;
export const FREE_DAYS_SHOWN = 3;

/** "No carrier has a free 32ft MXL and driver on Sat 19 Dec. Free on: Sun 20 Dec, Mon 21 Dec." (plain text). */
export function noFreeMessage(truck: string | null, day: string, freeDays: string[], until?: string) {
  const what = `No carrier has a free ${truck ?? 'truck'} and driver`;
  // `until`: the shipper's delivery day, when holding the truck that long is what nobody can do.
  if (until)
    return `${what} from ${dayLabel(day)} to ${dayLabel(until)}, your delivery date. ${
      freeDays.length ? `Free on: ${freeDays.map(dayLabel).join(', ')}.` : 'Choose an earlier delivery date or another pickup date.'
    }`;
  const head = `${what} on ${dayLabel(day)}.`;
  return freeDays.length
    ? `${head} Free on: ${freeDays.map(dayLabel).join(', ')}.`
    : `${head} None is free in the next ${FREE_DAYS_AHEAD} days either; try another date.`;
}

const RANK: Record<FleetState, number> = { FREE: 0, UNKNOWN: 1, NONE_FREE: 2, NO_TRUCK: 3 };

async function typeMaxMap() {
  const { truckTypes } = await listVehicleTypes();
  const max = new Map<string, number>();
  const text = new Map<string, string | null>();
  for (const t of truckTypes) {
    if (t.capacityMaxKg != null) max.set(t.name, t.capacityMaxKg);
    text.set(t.name, t.capacity);
  }
  return { max, text };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Fleet of the carriers a booking asks, for its truck type, day and weight (tonnes): the preview's `availability`. */
export async function bookingAvailability(
  shipperId: string,
  carriers: { id: string; name: string }[],
  truckType: string,
  day: string,
  weightTonnes: number,
  deliveryAt: Date,
) {
  const [fleets, types] = await Promise.all([loadFleets(shipperId, carriers.map((c) => c.id)), typeMaxMap()]);
  const rows = carriers.map((c) => {
    const f = fleetOf(fleets.get(c.id) ?? [], truckType, day, weightTonnes * 1000, types.max, dayNum(deliveryAt));
    return { id: c.id, name: c.name, fleet: f.fleet, freeCount: f.freeCount };
  });
  const free = rows.reduce((n, r) => n + (r.freeCount ?? 0), 0);
  const withFree = rows.filter((r) => r.fleet === 'FREE').length;
  const unknown = rows.filter((r) => r.fleet === 'UNKNOWN').length;
  const head = unknown === rows.length
    ? 'Free trucks are not known for the carriers asked'
    : free
    ? `${free} free ${truckType} ${free === 1 ? 'truck' : 'trucks'} at ${withFree} of ${plural(rows.length, 'carrier')}`
    : `No free ${truckType} trucks at ${plural(rows.length, 'carrier')}`;
  const text = `${head}${unknown && unknown < rows.length ? ` (not known for ${unknown})` : ''}; the carrier assigns the truck after accepting`;
  return { carriers: rows, text };
}

// ---------- route availability ----------

export interface AvailabilityQuery {
  mode?: string;
  pickupAddressId?: string;
  dropAddressId?: string;
  carrierIds?: string;
  pickupDate?: string;
  truckType?: string;
  bodyType?: string;
  weightTonnes?: string;
  /** "YYYY-MM-DDTHH:mm" India time, when the shipper has set it; else each line's suggestion. */
  expectedDeliveryAt?: string;
}

interface TruckRow {
  truckType: string;
  capacity: string | null;
  rate: number | null;
  transitDays: number | null;
  fleet: FleetState;
  freeCount: number | null;
  matches: boolean;
}
interface CarrierRow {
  id: string;
  name: string;
  selected: boolean;
  onContract: boolean;
  onLane: boolean;
  trucks: TruckRow[];
  fleet: FleetState;
  /** Free trucks across the matching truck types (null when not known). */
  freeCount: number | null;
}

const emptySummary = { carriers: 0, withMatchingTruck: 0, withFreeTruck: 0, freeTrucks: 0, unknownFleet: 0 };

/**
 * GET /bookings/route-availability. Truck type, date and weight only narrow the fleet part: they never remove a carrier
 * from the route list, they mark `matches`. Everything is read in a handful of batched queries.
 */
export async function routeAvailability(companyId: string, q: AvailabilityQuery) {
  if (!MODES.includes(q.mode as SourcingMode)) throw badRequest('Choose Contract or Broadcast.', { mode: 'Choose Contract or Broadcast.' });
  const mode = q.mode as SourcingMode;
  const dateChosen = !!q.pickupDate && bookableDay(q.pickupDate);
  const day = dateChosen ? q.pickupDate! : istToday();
  const truckType = (q.truckType ?? '').trim() || null;
  const w = Number(q.weightTonnes);
  const weightKg = Number.isFinite(w) && w > 0 && w <= MAX_WEIGHT_TONNES ? w * 1000 : null;
  const notReady = (message: string | null) => ({
    ready: false,
    mode,
    route: null,
    date: day,
    dateChosen,
    carriers: [] as CarrierRow[],
    otherContracts: [] as CarrierRow[],
    uncovered: [] as { id: string; name: string; reason: string }[],
    summary: emptySummary,
    message,
    otherMode: null,
    alternatives: [] as unknown[],
    notes: [] as string[],
  });

  const [pickup, drop] = await Promise.all([
    q.pickupAddressId ? prisma.address.findFirst({ where: { id: q.pickupAddressId, companyId, isActive: true } }) : null,
    q.dropAddressId ? prisma.address.findFirst({ where: { id: q.dropAddressId, companyId, isActive: true } }) : null,
  ]);
  if (!pickup || !drop) return notReady(q.pickupAddressId && q.dropAddressId ? 'Choose saved pickup and drop addresses.' : null);
  if (pickup.id === drop.id) return notReady('Pickup and drop are the same address. Choose two different places.');
  if (pickup.kind === 'DROP' || drop.kind === 'PICKUP') return notReady('Choose saved pickup and drop addresses.');

  const o = normCity(pickup.city);
  const d = normCity(drop.city);
  const route = { origin: pickup.city, destination: drop.city };
  const routeText = `${pickup.city} → ${drop.city}`;

  // Everything the route has, for every truck type at once, with the same rules as booking.
  const [lines, lanes, allCards, types] = await Promise.all([
    matchContractLines(companyId, pickup.city, drop.city, undefined, day),
    prisma.lane.findMany({
      where: { shipperId: companyId, isActive: true },
      include: { carriers: { where: { carrier: ELIGIBLE_CARRIER(companyId) }, include: { carrier: { select: { id: true, name: true } } } } },
    }),
    prisma.rateCard.findMany({
      where: { shipperId: companyId, carrier: ELIGIBLE_CARRIER(companyId) },
      include: { carrier: { select: { name: true } }, lines: true },
    }),
    typeMaxMap(),
  ]);

  // Contract lines per carrier and truck type: the lowest rate.
  const contract = new Map<string, { name: string; byType: Map<string, ContractLine> }>();
  // A retired truck type on an old contract or lane cannot be booked, so it does not count as cover.
  const bookable = new Set(truckTypeNames());
  for (const l of lines) {
    if (!bookable.has(l.truckType)) continue;
    const c = contract.get(l.carrierId) ?? { name: l.carrierName, byType: new Map() };
    const cur = c.byType.get(l.truckType);
    if (!cur || l.rate < cur.rate) c.byType.set(l.truckType, l);
    contract.set(l.carrierId, c);
  }
  // Lane carriers per truck type.
  const lane = new Map<string, { name: string; types: Set<string> }>();
  const routeLanes = lanes.filter((l) => bookable.has(l.truckType) && normCity(l.origin) === o && normCity(l.destination) === d);
  for (const l of routeLanes)
    for (const lc of l.carriers) {
      const c = lane.get(lc.carrierId) ?? { name: lc.carrier.name, types: new Set<string>() };
      c.types.add(l.truckType);
      lane.set(lc.carrierId, c);
    }

  const tickedIds = mode === 'CONTRACT' ? [...new Set((q.carrierIds ?? '').split(',').map((s) => s.trim()).filter(Boolean))] : [];
  const contractCards = new Map(allCards.map((c) => [c.carrierId, c]));
  const ticked = tickedIds.filter((id) => contractCards.has(id));

  // Carriers shown, per mode.
  const shownIds = mode === 'CONTRACT' ? ticked.filter((id) => contract.has(id)) : [...new Set([...contract.keys(), ...lane.keys()])];
  const otherIds = mode === 'CONTRACT' ? [...contract.keys()].filter((id) => !ticked.includes(id)) : [];
  const allIds = [...shownIds, ...otherIds];
  const fleets = await loadFleets(companyId, allIds);

  const nameOf = (id: string) => contract.get(id)?.name ?? lane.get(id)?.name ?? contractCards.get(id)?.carrier.name ?? '';
  const given = Date.parse(`${q.expectedDeliveryAt}:00+05:30`);
  const pickupAt = new Date(`${day}T09:00:00+05:30`);
  const endOf = (transitDays?: number | null) => dayNum(Number.isNaN(given) ? deliveryAfter(pickupAt, transitDays ?? DEFAULT_TRIP_DAYS) : new Date(given));
  const build = (id: string, selected: boolean): CarrierRow => {
    const c = contract.get(id);
    const typeNames = new Set<string>([...(c?.byType.keys() ?? []), ...(mode === 'BROADCAST' ? (lane.get(id)?.types ?? []) : [])]);
    const fleet = fleets.get(id) ?? [];
    const trucks: TruckRow[] = [...typeNames].sort().map((t) => {
      const line = c?.byType.get(t);
      const f = fleetOf(fleet, t, day, weightKg, types.max, endOf(line?.transitDays));
      return {
        truckType: t,
        capacity: types.text.get(t) ?? null,
        rate: line ? line.rate : null,
        transitDays: line?.transitDays ?? null,
        fleet: f.fleet,
        freeCount: f.freeCount,
        matches: truckType == null || t === truckType,
      };
    });
    const pool = trucks.some((t) => t.matches) ? trucks.filter((t) => t.matches) : trucks;
    const best = pool.reduce<FleetState>((a, t) => (RANK[t.fleet] < RANK[a] ? t.fleet : a), pool[0]?.fleet ?? 'UNKNOWN');
    const free = best === 'UNKNOWN' ? null : pool.reduce((n, t) => n + (t.freeCount ?? 0), 0);
    return { id, name: nameOf(id), selected, onContract: !!c, onLane: lane.has(id), trucks, fleet: best, freeCount: free };
  };
  const sortByName = (a: CarrierRow, b: CarrierRow) => a.name.localeCompare(b.name);
  const carriers = shownIds.map((id) => build(id, true)).sort(sortByName);
  const otherContracts = otherIds.map((id) => build(id, false)).sort(sortByName);

  // CONTRACT: ticked contracts that do not cover the route on the day, with a plain reason.
  const uncovered = ticked
    .filter((id) => !contract.has(id))
    .map((id) => {
      const card = contractCards.get(id)!;
      const name = card.carrier.name;
      const from = isoDate(card.validFrom);
      const to = isoDate(card.validTo);
      const covers = card.lines.some((l) => bookable.has(l.truckType) && normCity(l.origin) === o && normCity(l.destination) === d);
      const reason = !covers
        ? `${name}'s contract does not cover ${routeText}.`
        : from && from > day
          ? `${name}'s contract starts on ${niceDay(from)}.`
          : to && to < day
            ? `${name}'s contract ended on ${niceDay(to)}.`
            : `${name}'s contract does not cover ${routeText}.`;
      return { id, name, reason };
    });

  const summary = {
    carriers: carriers.length,
    // Really has such a truck on record; covering the type on the route is not enough.
    withMatchingTruck: carriers.filter((c) => c.trucks.some((t) => t.matches && (t.fleet === 'FREE' || t.fleet === 'NONE_FREE'))).length,
    withFreeTruck: carriers.filter((c) => c.fleet === 'FREE').length,
    freeTrucks: carriers.reduce((n, c) => n + (c.freeCount ?? 0), 0),
    unknownFleet: carriers.filter((c) => c.fleet === 'UNKNOWN').length,
  };

  // Nobody to ask (or nobody covers the truck type asked for): say so. With no contract ticked yet, the others count as askable.
  const askable = mode === 'CONTRACT' && !tickedIds.length ? [...carriers, ...otherContracts] : carriers;
  const message = askable.some((c) => c.trucks.some((t) => t.matches))
    ? null
    : truckType && askable.length
      ? `No carrier on ${routeText} runs a ${truckType}. No matching truck availability found for this route.`
      : 'No matching truck availability found for this route.';

  // How many the other method would reach.
  const otherMode: { mode: SourcingMode; carriers: number } =
    mode === 'CONTRACT'
      ? { mode: 'BROADCAST', carriers: new Set([...contract.keys(), ...lane.keys()]).size }
      : { mode: 'CONTRACT', carriers: contract.size };

  // Own contracts and lanes that share one end with this route, at most 4, the busiest first.
  const alt = new Map<string, { origin: string; destination: string; carriers: Set<string>; truckTypes: Set<string> }>();
  const add = (origin: string, destination: string, carrierId: string, type: string) => {
    const oo = normCity(origin);
    const dd = normCity(destination);
    if (!bookable.has(type) || (oo === o) === (dd === d)) return; // the same route, or sharing no end
    const key = `${oo}|${dd}`;
    const a = alt.get(key) ?? { origin, destination, carriers: new Set<string>(), truckTypes: new Set<string>() };
    a.carriers.add(carrierId);
    a.truckTypes.add(type);
    alt.set(key, a);
  };
  for (const card of allCards) {
    if (validity(card) !== 'CURRENT') continue;
    for (const l of card.lines) add(l.origin, l.destination, card.carrierId, l.truckType);
  }
  if (mode === 'BROADCAST')
    for (const l of lanes) for (const lc of l.carriers) add(l.origin, l.destination, lc.carrierId, l.truckType);
  const alternatives = [...alt.values()]
    .sort((a, b) => b.carriers.size - a.carriers.size || a.origin.localeCompare(b.origin) || a.destination.localeCompare(b.destination))
    .slice(0, 4)
    .map((a) => ({ origin: a.origin, destination: a.destination, carriers: a.carriers.size, truckTypes: [...a.truckTypes].sort() }));

  const notes: string[] = [];
  if (q.bodyType) notes.push('Body type is not recorded on trucks, so it is not checked.');
  if ([...carriers, ...otherContracts].some((c) => c.fleet === 'UNKNOWN'))
    notes.push('Free trucks show only for carriers that have accepted a load from you and have added their trucks.');
  if (carriers.length || otherContracts.length) notes.push('Free trucks are not reserved: the carrier assigns the truck after accepting.');

  return {
    ready: true,
    mode,
    route,
    date: day,
    dateChosen,
    carriers,
    otherContracts,
    uncovered,
    summary,
    message,
    otherMode,
    alternatives,
    notes,
  };
}
