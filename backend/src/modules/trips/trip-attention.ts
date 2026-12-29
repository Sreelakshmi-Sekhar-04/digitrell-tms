import { prisma } from '../../lib/prisma';
import { DAY_MS, IST_OFFSET_MS } from '../../constants/time.constants';
import { AT_RISK_HOURS, HOUR_MS, LATE_ARRIVAL_REASON, reportedLate, STALE_TRACKING_HOURS } from '../insights/trip-health';
import { requirementOf } from '../eway/eway.rules';
import { invoiceStates } from '../eway/eway.payload';

/*
 * "What needs attention today": the single place that decides which live shipments are in transit, arriving
 * today, delayed, at risk or in exception. The Home dashboard counts and the Shipments list filters
 * (?view=) both use classifyLive(), so a card's number and the list behind it always agree.
 */

/** Before the truck leaves the pickup. */
export const PRE_PICKUP = ['AWARDED', 'SOURCING_TRUCK', 'TRUCK_CONFIRMED', 'CLEARED', 'READY_FOR_PICKUP'];
/** Statuses that can still need attention: not yet paid for (DELIVERED waits for POD review). */
export const LIVE_STATUSES = [...PRE_PICKUP, 'IN_TRANSIT', 'ON_HOLD', 'DELIVERED'];

export const TRIP_VIEWS = ['in_transit', 'arriving_today', 'delayed', 'at_risk', 'late', 'exceptions', 'pods_pending', 'to_award'] as const;
export type TripView = (typeof TRIP_VIEWS)[number];

export type ExceptionType = 'DELAYED' | 'MISSED_PICKUP' | 'NO_TRUCK_DRIVER' | 'NO_TRACKING' | 'MISSING_DOCS' | 'EWB_EXPIRING';
/** Higher = more severe; the row's main type is the highest one that applies. */
const SEVERITY: Record<ExceptionType, number> = {
  DELAYED: 100,
  MISSED_PICKUP: 80,
  NO_TRUCK_DRIVER: 70,
  EWB_EXPIRING: 75,
  NO_TRACKING: 60,
  MISSING_DOCS: 50,
};

const toNum = (d: { toString(): string } | null) => (d == null ? null : Number(d.toString()));

/** Start (inclusive) and end (exclusive) of today in India, as instants. */
export function istDayBounds(now = Date.now()) {
  const start = Math.floor((now + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS) };
}

const liveSelect = {
  id: true,
  number: true,
  status: true,
  pickupDate: true,
  reportingAt: true,
  promisedEta: true,
  eta: true,
  lastUpdateAt: true,
  truckNumber: true,
  driverName: true,
  deliveredAt: true,
  carrier: { select: { name: true } },
  lane: { select: { origin: true, destination: true } },
  pickupAddress: { select: { city: true, state: true, gstin: true } },
  dropAddress: { select: { city: true, state: true, gstin: true } },
  documents: { where: { isVoid: false }, select: { kind: true, createdAt: true } },
  ewbOverrideReason: true,
  goodsInvoices: { select: { id: true, value: true, fromGstin: true, toGstin: true } },
  ewayBills: { where: { status: 'ACTIVE' }, select: { invoiceId: true, validUntil: true } },
} as const;

/** An active e-way bill this close to its end (or past it) raises EWB_EXPIRING. */
const EWB_HOURS_WARN = 8;

type LiveTrip = Awaited<ReturnType<typeof loadLive>>[number];
const loadLive = (shipperId: string) =>
  prisma.trip.findMany({ where: { shipperId, status: { in: LIVE_STATUSES as never[] } }, select: liveSelect });

/** Intrastate limits by two-digit GST state code (the seeded EwbStateLimit rows). */
async function loadEwbLimits() {
  const rows = await prisma.ewbStateLimit.findMany();
  return new Map(rows.map((r) => [r.stateCode, Number(r.intrastateLimit.toString())]));
}

/** When the truck was due at pickup: the reporting time, else the end of the pickup day (India). */
export function pickupDueAt(t: Pick<LiveTrip, 'reportingAt' | 'pickupDate'>): number | null {
  if (t.reportingAt) return t.reportingAt.getTime();
  if (!t.pickupDate) return null;
  return Date.parse(`${t.pickupDate.toISOString().slice(0, 10)}T00:00:00+05:30`) + DAY_MS;
}

/** Why a shipment is delayed or at risk on time, as screens say it; null = it is neither. Same tests as classify(). */
export function deliveryReason(t: { status: string; promisedEta: Date | null; eta: Date | null }, now = Date.now()): string | null {
  if (t.status !== 'IN_TRANSIT' && t.status !== 'ON_HOLD') return null;
  const due = (t.promisedEta ?? t.eta)?.getTime();
  if (due == null) return null;
  if (due < now) return 'past the expected delivery time';
  if (reportedLate(t, now)) return LATE_ARRIVAL_REASON;
  return t.status === 'IN_TRANSIT' && due - now <= AT_RISK_HOURS * HOUR_MS ? 'within 6 hours of the expected delivery time' : null;
}

/**
 * Classify live trips. Definitions (all "now" = request time, days in India time):
 *  - due: promised ETA, else the current ETA (same as the health rule).
 *  - inTransit: status IN_TRANSIT (ON_HOLD is not moving).
 *  - delayed: not DELIVERED and now is past due. Missing tracking is NOT a delay.
 *  - atRisk: not delayed, and either IN_TRANSIT and due within AT_RISK_HOURS, or on the road (IN_TRANSIT or ON_HOLD) with
 *    a reported arrival after the promised time (the ETA parts of the health rule). riskReason says which.
 *  - movingAsExpected: inTransit and neither delayed nor at risk.
 *  - arrivingToday: not DELIVERED and due falls on today's India date.
 *  - podPending: status DELIVERED and a non-void POD file is uploaded (the carrier's UPLOAD_POD row, inverted).
 *    podUploadedAt = when the latest POD was uploaded.
 * Exceptions (one row per shipment, its types ranked by severity):
 *  DELAYED; MISSED_PICKUP (before pickup, truck was due at the plant and has not left);
 *  NO_TRUCK_DRIVER (awarded, no truck or driver, pickup due within 24 hours or already past);
 *  NO_TRACKING (IN_TRANSIT, no location update for STALE_TRACKING_HOURS or more, or none yet);
 *  MISSING_DOCS (ready for pickup or in transit with no LR, or an invoice over the e-way bill limit with no ACTIVE e-way bill
 *  and no owner override);
 *  EWB_EXPIRING (in transit, an ACTIVE e-way bill valid for 8 hours or less, or already past its time).
 */
export function classify(t: LiveTrip, now = Date.now(), limits: Map<string, number> = new Map()) {
  const { start, end } = istDayBounds(now);
  // Every booking has a delivery time: only a truck on the road can be late or arriving.
  const due = ['IN_TRANSIT', 'ON_HOLD'].includes(t.status) ? ((t.promisedEta ?? t.eta)?.getTime() ?? null) : null;
  const notDelivered = t.status !== 'DELIVERED';
  const inTransit = t.status === 'IN_TRANSIT';
  const delayed = notDelivered && due != null && due < now;
  const atRisk = reportedLate(t, now) || (inTransit && !delayed && due != null && due - now <= AT_RISK_HOURS * HOUR_MS);
  const arrivingToday = notDelivered && due != null && due >= start.getTime() && due < end.getTime();
  const pickupDue = pickupDueAt(t);
  const pods = t.documents.filter((d) => d.kind === 'POD');
  const podUploadedAt = pods.length ? Math.max(...pods.map((d) => d.createdAt.getTime())) : null;
  const lastUpdate = t.lastUpdateAt?.getTime() ?? null;
  const staleHours = lastUpdate != null ? (now - lastUpdate) / HOUR_MS : null;

  const types: ExceptionType[] = [];
  if (delayed) types.push('DELAYED');
  if (PRE_PICKUP.includes(t.status) && pickupDue != null && pickupDue < now) types.push('MISSED_PICKUP');
  if (
    ['AWARDED', 'SOURCING_TRUCK'].includes(t.status) &&
    (!t.truckNumber || !t.driverName) &&
    pickupDue != null &&
    pickupDue - now <= DAY_MS
  )
    types.push('NO_TRUCK_DRIVER');
  if (inTransit && (staleHours == null || staleHours >= STALE_TRACKING_HOURS)) types.push('NO_TRACKING');
  const kinds = new Set(t.documents.map((d) => d.kind));
  // E-way bill: needed for an invoice above the limit, unless the owner overrode the requirement on the trip.
  const withEwb = new Set(t.ewayBills.map((e) => e.invoiceId));
  const ewbMissing =
    !t.ewbOverrideReason &&
    t.goodsInvoices.some(
      (i) =>
        requirementOf({ value: toNum(i.value), ...invoiceStates(t as never, i) }, limits).required === true &&
        !withEwb.has(i.id),
    );
  const missingDocs: ('LR' | 'EWAY_BILL')[] = ['READY_FOR_PICKUP', 'IN_TRANSIT'].includes(t.status)
    ? [...(kinds.has('LR') ? [] : (['LR'] as const)), ...(ewbMissing ? (['EWAY_BILL'] as const) : [])]
    : [];
  const ewbValidTimes = t.ewayBills.map((e) => e.validUntil?.getTime()).filter((x): x is number => x != null);
  const ewbValidUntil = ewbValidTimes.length ? Math.min(...ewbValidTimes) : null;
  if (inTransit && ewbValidUntil != null && ewbValidUntil - now <= EWB_HOURS_WARN * HOUR_MS) types.push('EWB_EXPIRING');
  if (missingDocs.length) types.push('MISSING_DOCS');
  types.sort((a, b) => SEVERITY[b] - SEVERITY[a]);

  return {
    t,
    due,
    inTransit,
    delayed,
    atRisk,
    riskReason: deliveryReason(t, now),
    movingAsExpected: inTransit && !delayed && !atRisk,
    arrivingToday,
    podPending: t.status === 'DELIVERED' && podUploadedAt != null,
    podUploadedAt,
    types,
    missingDocs,
    ewbValidUntil,
    hoursLate: delayed ? Math.round(((now - due!) / HOUR_MS) * 10) / 10 : null,
    staleHours: staleHours != null ? Math.floor(staleHours) : null,
  };
}
export type Classified = ReturnType<typeof classify>;

export async function classifyLive(shipperId: string, now = Date.now()): Promise<Classified[]> {
  const [rows, limits] = await Promise.all([loadLive(shipperId), loadEwbLimits()]);
  return rows.map((t) => classify(t, now, limits));
}

const VIEW_TEST: Record<Exclude<TripView, 'to_award'>, (c: Classified) => boolean> = {
  in_transit: (c) => c.inTransit,
  arriving_today: (c) => c.arrivingToday,
  delayed: (c) => c.delayed,
  at_risk: (c) => c.atRisk,
  late: (c) => c.delayed || c.atRisk,
  exceptions: (c) => c.types.length > 0,
  pods_pending: (c) => c.podPending,
};
export const isTripView = (x: unknown): x is TripView => TRIP_VIEWS.includes(x as TripView);

/** Ids of the shipper's trips in a Home view (the Shipments list filters by these). */
export async function tripIdsForView(shipperId: string, view: TripView): Promise<string[]> {
  if (view === 'to_award') return (await tripsToAward(shipperId)).map((t) => t.id);
  return (await classifyLive(shipperId)).filter(VIEW_TEST[view]).map((c) => c.t.id);
}

/** The exception rows, most severe first (delayed longest first), each shipment once. */
export function exceptionRows(all: Classified[]) {
  return all
    .filter((c) => c.types.length > 0)
    .sort(
      (a, b) =>
        SEVERITY[b.types[0]!] - SEVERITY[a.types[0]!] ||
        (b.hoursLate ?? 0) - (a.hoursLate ?? 0) ||
        (b.staleHours ?? 1e6) - (a.staleHours ?? 1e6),
    );
}

/** Trips with an AWARD approval waiting (these show as an AWARD row, not as quotes to award). */
export async function pendingAwardTripIds(shipperId: string): Promise<Set<string>> {
  const rows = await prisma.approval.findMany({
    where: { companyId: shipperId, status: 'PENDING', kind: 'AWARD', tripId: { not: null } },
    select: { tripId: true },
  });
  return new Set(rows.map((r) => r.tripId!));
}

/**
 * Quotes to award: at least one quote in, no carrier awarded, not cancelled, no AWARD approval pending.
 * The Home tile, the Home "Quotes in" rows and the ?view=to_award list all use this rule.
 */
export async function tripsToAward(shipperId: string) {
  const [trips, awardPending] = await Promise.all([
    prisma.trip.findMany({
      where: {
        shipperId,
        carrierId: null,
        cancelledAt: null,
        status: { in: ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'] },
        sourcingMode: { not: null },
        quotes: { some: { status: 'QUOTED', amount: { not: null } } },
      },
      select: { id: true, quoteDeadline: true, quotesClosedAt: true },
    }),
    pendingAwardTripIds(shipperId),
  ]);
  return trips.filter((t) => !awardPending.has(t.id));
}
