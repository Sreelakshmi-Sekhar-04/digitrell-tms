import { prisma } from '../../lib/prisma';
import { DAY_MS } from '../../constants/time.constants';
import { toNumber } from '../../utils/number.utils';
import { avg, pct } from './insight.utils';

type Row = {
  carrierId: string;
  carrier: string;
  placed: number;
  passed: number;
  expired: number;
  delivered: number;
  measured: number;
  onTime: number;
  podDays: number[];
  claims: number;
  claimValue: number;
  vsContract: number[];
};

/**
 * Carrier scorecard (step 22): read-only, computed from this shipper's real trips of the last 90 days.
 * Offers are the contract-rate offers the carrier was sent; on-time is delivered by the first promised ETA.
 */
export async function carrierScorecard(shipperId: string) {
  const from = new Date(Date.now() - 90 * DAY_MS);
  const [quotes, trips, claims, cards] = await Promise.all([
    prisma.quote.findMany({
      where: {
        trip: { shipperId, createdAt: { gte: from } },
        status: { in: ['DECLINED', 'EXPIRED', 'AWARDED', 'ACCEPTED', 'REQUESTED'] },
      },
      select: { carrierId: true, status: true },
    }),
    prisma.trip.findMany({
      where: { shipperId, carrierId: { not: null }, awardedAt: { gte: from }, status: { not: 'CANCELLED' } },
      include: { carrier: { select: { id: true, name: true } } },
    }),
    prisma.claim.findMany({
      where: {
        trip: { shipperId, carrierId: { not: null }, awardedAt: { gte: from } },
        status: { notIn: ['WITHDRAWN', 'AWAITING_HEAD', 'HEAD_REJECTED'] },
      },
      include: { trip: { select: { carrierId: true } } },
    }),
    prisma.rateCardLine.findMany({
      where: { rateCard: { shipperId } },
      include: { rateCard: { select: { carrierId: true } } },
    }),
  ]);
  const rows = new Map<string, Row>();
  const row = (id: string, name = '') => {
    let r = rows.get(id);
    if (!r) {
      rows.set(
        id,
        (r = {
          carrierId: id,
          carrier: name,
          placed: 0,
          passed: 0,
          expired: 0,
          delivered: 0,
          measured: 0,
          onTime: 0,
          podDays: [],
          claims: 0,
          claimValue: 0,
          vsContract: [],
        }),
      );
    }
    return r;
  };
  for (const t of trips) {
    const r = row(t.carrier!.id, t.carrier!.name);
    r.placed += 1;
    if (t.deliveredAt) {
      r.delivered += 1;
      if (t.promisedEta) {
        r.measured += 1;
        if (t.deliveredAt <= t.promisedEta) r.onTime += 1;
      }
      if (t.podAcceptedAt) r.podDays.push((t.podAcceptedAt.getTime() - t.deliveredAt.getTime()) / DAY_MS);
    }
  }
  for (const q of quotes) {
    if (q.status === 'DECLINED') row(q.carrierId).passed += 1;
    else if (q.status === 'EXPIRED') row(q.carrierId).expired += 1;
  }
  for (const c of claims) {
    if (!c.trip.carrierId) continue;
    const r = row(c.trip.carrierId);
    r.claims += 1;
    r.claimValue += toNumber(c.amount)!;
  }
  // Names for carriers that only appear through offers.
  const missing = [...rows.values()].filter((r) => !r.carrier).map((r) => r.carrierId);
  if (missing.length) {
    for (const c of await prisma.company.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } }))
      rows.get(c.id)!.carrier = c.name;
  }
  // Average freight vs contract, in per cent (positive = paid above the contract line).
  const withLane = await prisma.trip.findMany({
    where: {
      shipperId,
      carrierId: { not: null },
      awardedAt: { gte: from },
      awardedAmount: { not: null },
      status: { not: 'CANCELLED' },
    },
    include: { pickupAddress: true, dropAddress: true },
  });
  for (const t of withLane) {
    const line = cards.find(
      (l) =>
        l.rateCard.carrierId === t.carrierId &&
        l.truckType === t.truckType &&
        l.origin.toLowerCase() === t.pickupAddress?.city.toLowerCase() &&
        l.destination.toLowerCase() === t.dropAddress?.city.toLowerCase(),
    );
    if (line && toNumber(line.rate)) {
      rows
        .get(t.carrierId!)
        ?.vsContract.push(((toNumber(t.awardedAmount)! - toNumber(line.rate)!) / toNumber(line.rate)!) * 100);
    }
  }
  return {
    period: { label: 'Last 90 days', from, to: new Date() },
    carriers: [...rows.values()]
      .map((r) => ({
        carrierId: r.carrierId,
        carrier: r.carrier,
        tripsPlaced: r.placed,
        offersPassed: r.passed,
        offersExpired: r.expired,
        delivered: r.delivered,
        onTimePct: pct(r.onTime, r.measured),
        avgPodDays: avg(r.podDays),
        claims: r.claims,
        claimValue: r.claimValue,
        avgFreightVsContractPct: r.vsContract.length ? avg(r.vsContract) : null,
      }))
      .sort((a, b) => b.tripsPlaced - a.tripsPlaced || a.carrier.localeCompare(b.carrier)),
  };
}
