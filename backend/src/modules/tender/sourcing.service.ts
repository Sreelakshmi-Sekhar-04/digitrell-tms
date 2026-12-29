import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { normCity } from '../../constants/city.constants';
import { ANY_TRUCK } from '../masters/vehicle-type.service';
import { capacityFor, type CarrierCapacity } from '../masters/capacity.service';
import { carrierHistory, NO_HISTORY_TEXT, type CarrierHistory } from '../trips/carrier-history.service';
import { pickSuggested } from '../trips/carrier-suggest';

/*
 * Who can be asked to carry a load, for the two sourcing modes.
 *   CONTRACT  : carriers with a valid rate-card line for the route, truck type and pickup day.
 *   BROADCAST : the contract carriers plus carriers linked to the shipper's lane.
 * Only carriers in the shipper's active list whose company is ACTIVE or INVITED are eligible.
 * Every carrier a shipper adds is INVITED and nothing moves it to ACTIVE yet, so excluding INVITED
 * would leave no one to ask. Same rule as the one-by-one waterfall (tender.offerCandidates).
 */

export interface ContractLine {
  carrierId: string;
  carrierName: string;
  carrierStatus: string;
  rate: number;
  rateCardLineId: string;
  transitDays: number | null;
  truckType: string;
}

/**
 * Lane for this city pair and truck type; cities compare through normCity ("Cochin" = "Kochi").
 * A lane for this exact truck type wins over an "Any truck type" lane on the same cities.
 */
export async function findLane(shipperId: string, origin: string, destination: string, truckType: string) {
  const lanes = await prisma.lane.findMany({
    where: { shipperId, isActive: true, truckType: { in: [truckType, ANY_TRUCK] } },
  });
  const o = normCity(origin);
  const d = normCity(destination);
  const onRoute = lanes.filter((l) => normCity(l.origin) === o && normCity(l.destination) === d);
  return onRoute.find((l) => l.truckType === truckType) ?? onRoute[0] ?? null;
}

/**
 * Valid contract lines for a route, truck type and pickup day (YYYY-MM-DD), for carriers in the
 * shipper's active list. `truckType` omitted = every truck type. `activeOnly` drops INVITED carriers. One line per carrier is NOT enforced
 * here (the waterfall keeps its behaviour); see contractList for the deduplicated list.
 */
export async function matchContractLines(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string | undefined,
  pickupDay: string,
  opts: { activeOnly?: boolean } = {},
): Promise<ContractLine[]> {
  const lines = await rateLines(shipperId, truckType, opts);
  return onRouteOn(lines, origin, destination, pickupDay);
}

/** The shipper's rate-card lines, any route or date. */
function rateLines(shipperId: string, truckType: string | string[] | undefined, opts: { activeOnly?: boolean } = {}) {
  return prisma.rateCardLine.findMany({
    where: {
      ...(truckType ? { truckType: Array.isArray(truckType) ? { in: truckType } : truckType } : {}),
      rateCard: {
        shipperId,
        carrier: {
          status: { in: opts.activeOnly ? ['ACTIVE'] : ['ACTIVE', 'INVITED'] },
          listedBy: { some: { shipperId, isActive: true } },
        },
      },
    },
    include: { rateCard: { include: { carrier: true } } },
  });
}

/** Those of the lines that are on the route and valid on the day. */
function onRouteOn(lines: Awaited<ReturnType<typeof rateLines>>, origin: string, destination: string, pickupDay: string): ContractLine[] {
  const o = normCity(origin);
  const d = normCity(destination);
  const out: ContractLine[] = [];
  for (const l of lines) {
    if (normCity(l.origin) !== o || normCity(l.destination) !== d) continue;
    const from = isoDate(l.rateCard.validFrom);
    const to = isoDate(l.rateCard.validTo);
    if ((from && from > pickupDay) || (to && to < pickupDay)) continue;
    out.push({
      carrierId: l.rateCard.carrierId,
      carrierName: l.rateCard.carrier.name,
      carrierStatus: l.rateCard.carrier.status,
      rate: toNumber(l.rate)!,
      rateCardLineId: l.id,
      transitDays: l.transitDays,
      truckType: l.truckType,
    });
  }
  return out;
}

/**
 * Which carriers a broadcast would ask for each truck type and day (as broadcastEligible), from two reads however many
 * types and days are looked at.
 */
export async function broadcastAskedIds(shipperId: string, origin: string, destination: string, truckTypes: string[]) {
  const [lines, lanes] = await Promise.all([
    rateLines(shipperId, truckTypes),
    prisma.lane.findMany({
      where: { shipperId, isActive: true, truckType: { in: [...truckTypes, ANY_TRUCK] } },
      include: {
        carriers: {
          where: { carrier: { status: { in: ['ACTIVE', 'INVITED'] }, listedBy: { some: { shipperId, isActive: true } } } },
          select: { carrierId: true },
        },
      },
    }),
  ]);
  const onRoute = lanes.filter((l) => normCity(l.origin) === normCity(origin) && normCity(l.destination) === normCity(destination));
  return (truckType: string, day: string) => {
    const lane = onRoute.find((l) => l.truckType === truckType) ?? onRoute.find((l) => l.truckType === ANY_TRUCK);
    const contract = onRouteOn(lines, origin, destination, day).filter((l) => l.truckType === truckType);
    return [...new Set([...contract, ...(lane?.carriers ?? [])].map((c) => c.carrierId))];
  };
}

// ---------- contract list with a recommendation ----------

export interface ContractOption {
  id: string;
  name: string;
  rate: number;
  rateCardLineId: string;
  transitDays: number | null;
  /** This shipper's own on-time rate with the carrier (last 180 days); null = no deliveries with you yet. */
  onTimePct: number | null;
  /** Ready to show: "80% on time (4 of 5)" or "No history with you yet". */
  onTimeText: string;
  recommended: boolean;
  reason: string | null;
  overBudget: boolean;
  /** Room left on the carrier's capacity commitment for this lane, vehicle and period; null = no commitment. */
  capacity: CarrierCapacity | null;
  /** This shipper's own record with the carrier (warnings, on-time sample). */
  history: CarrierHistory | null;
}

/** contractChoice's result: carriers on offer, and those left out because their commitment is used up. */
export interface ContractChoice {
  carriers: ContractOption[];
  full: { id: string; name: string; capacity: CarrierCapacity }[];
}

/**
 * The contract list the booking form shows: one row per carrier (its lowest valid line), cheapest
 * first; one is `recommended` by pickSuggested (cheapest with no warnings) with a truthful reason.
 * On-time and warnings come from this shipper's own trips (carrierHistory). `overBudget` flags a
 * rate above the optional booking budget (a warning only).
 */
export async function contractList(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  pickupDay: string,
  budget: number | null = null,
): Promise<ContractOption[]> {
  return (await contractChoice(shipperId, origin, destination, truckType, pickupDay, budget)).carriers;
}

/**
 * contractList for a CONTRACT booking when `capacity` is given: each carrier carries its capacity
 * commitment for the lane, vehicle (and body type) and pickup day, and a carrier whose commitment is
 * used up (and allows no extra) is left out into `full`. Carriers without a commitment stay on offer.
 */
export async function contractChoice(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  pickupDay: string,
  budget: number | null = null,
  capacity?: { bodyType: string | null },
): Promise<ContractChoice> {
  const lines = await matchContractLines(shipperId, origin, destination, truckType, pickupDay);
  const best = new Map<string, ContractLine>();
  for (const l of lines) {
    const cur = best.get(l.carrierId);
    if (!cur || l.rate < cur.rate) best.set(l.carrierId, l);
  }
  let list = [...best.values()];
  const caps = capacity
    ? await capacityFor(
        prisma,
        shipperId,
        list.map((l) => l.carrierId),
        { origin, destination, truckType, bodyType: capacity.bodyType },
        pickupDay,
      )
    : new Map<string, CarrierCapacity>();
  const history = await carrierHistory(prisma, shipperId, list.map((l) => l.carrierId));
  const full = list
    .filter((l) => caps.get(l.carrierId)?.full)
    .map((l) => ({ id: l.carrierId, name: l.carrierName, capacity: caps.get(l.carrierId)! }));
  list = list.filter((l) => !caps.get(l.carrierId)?.full);
  if (!list.length) return { carriers: [], full };
  const options: ContractOption[] = list.map((l) => {
    const h = history.get(l.carrierId) ?? null;
    return {
      id: l.carrierId,
      name: l.carrierName,
      rate: l.rate,
      rateCardLineId: l.rateCardLineId,
      transitDays: l.transitDays,
      onTimePct: h?.onTime.pct ?? null,
      onTimeText: h?.onTimeText ?? NO_HISTORY_TEXT,
      recommended: false,
      reason: null,
      overBudget: budget != null && l.rate > budget,
      capacity: caps.get(l.carrierId) ?? null,
      history: h,
    };
  });
  options.sort(
    (a, b) => a.rate - b.rate || (b.onTimePct ?? -1) - (a.onTimePct ?? -1) || a.name.localeCompare(b.name),
  );
  const pick = pickSuggested(
    options.map((o) => ({
      id: o.id,
      name: o.name,
      rate: o.rate,
      onTimePct: o.onTimePct,
      warnings: o.history?.warnings.length ?? 0,
    })),
  );
  const top = options.find((o) => o.id === pick?.id);
  if (top && pick) {
    top.recommended = true;
    top.reason = pick.reason;
  }
  return { carriers: options, full };
}

// ---------- broadcast list ----------

export interface BroadcastCarrier {
  carrierId: string;
  carrierName: string;
  /** Set for carriers on contract: they can Accept at this rate instead of quoting. */
  rateCardLineId: string | null;
  rate: number | null;
  transitDays: number | null;
}

export interface BroadcastEligible {
  carriers: BroadcastCarrier[];
  /** Carriers asked, and how many of those are on contract. */
  count: number;
  contractCount: number;
  /** Carriers who would have qualified but have not joined DigitRell yet (never asked). */
  notJoined: number;
}

/**
 * Everyone a broadcast reaches: contract carriers plus the lane's carriers, active only. Carriers
 * on contract come first (cheapest first), then the rest by name.
 */
export async function broadcastEligible(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  pickupDay: string,
): Promise<BroadcastEligible> {
  const [contract, lane] = await Promise.all([
    contractList(shipperId, origin, destination, truckType, pickupDay),
    findLane(shipperId, origin, destination, truckType),
  ]);
  const carriers: BroadcastCarrier[] = contract.map((c) => ({
    carrierId: c.id,
    carrierName: c.name,
    rateCardLineId: c.rateCardLineId,
    rate: c.rate,
    transitDays: c.transitDays,
  }));
  const seen = new Set(carriers.map((c) => c.carrierId));
  // Carriers a shipper adds stay INVITED (nothing moves them to ACTIVE yet), so they are asked too;
  // notJoined stays in the response for when a join step exists.
  const notJoined = new Set<string>();
  if (lane) {
    const links = await prisma.laneCarrier.findMany({
      where: { laneId: lane.id, carrier: { listedBy: { some: { shipperId, isActive: true } } } },
      include: { carrier: { select: { id: true, name: true, status: true } } },
    });
    const extra: BroadcastCarrier[] = [];
    for (const lc of links) {
      if (seen.has(lc.carrierId)) continue;
      if (lc.carrier.status !== 'ACTIVE' && lc.carrier.status !== 'INVITED') continue;
      seen.add(lc.carrierId);
      extra.push({
        carrierId: lc.carrierId,
        carrierName: lc.carrier.name,
        rateCardLineId: null,
        rate: null,
        transitDays: null,
      });
    }
    extra.sort((a, b) => a.carrierName.localeCompare(b.carrierName));
    carriers.push(...extra);
  }
  for (const id of seen) notJoined.delete(id);
  return { carriers, count: carriers.length, contractCount: contract.length, notJoined: notJoined.size };
}
