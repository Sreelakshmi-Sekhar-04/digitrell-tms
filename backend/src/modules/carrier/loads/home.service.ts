import { prisma } from '../../../lib/prisma';
import { DAY_MS } from '../../../constants/time.constants';
import { toNumber } from '../../../utils/number.utils';
import { currentInvoice } from '../../billing/billing.service';
import type { Actor } from '../../../types/auth.types';
import { pendingAdvanceApprovals } from '../execution/advance.service';
import { pendingInvoiceApprovals } from '../execution/invoice.service';
import { buildActions } from './home.actions';
import { getCarrierPolicy } from '../setup/policy.service';
import { latestReasons } from '../../trips/trip-reason.service';
import { carrierBoard } from './home.board';
import { LIST_LIMIT, RANK } from './load.constants';
import { summary } from './load.mapper';
import { activeRateCards, freeTrucks, loadExtras, myTrips, pickRate, syncOpen } from './load.service';

/** Carrier Home (spec C2): the numbers on top and the loads that need attention. */
export async function getHome(carrierId: string, by: Actor) {
  await syncOpen();
  const [trips, trucks, cards] = await Promise.all([
    myTrips(carrierId, {}, LIST_LIMIT),
    prisma.truck.findMany({ where: { carrierId, isActive: true } }),
    activeRateCards(carrierId),
  ]);
  const extras = await loadExtras(trips.map((t) => t.id));
  const loads = trips.map((t) => summary(t, carrierId, extras));
  const requests = loads
    .filter((l) => l.panel === 'offer')
    .sort((a, b) => +new Date(a.respondBy!) - +new Date(b.respondBy!));
  // freeTomorrow and margin are no longer Home tiles; the carrier assistant's performance answer still reads them.
  const tomorrow = new Date(Date.now() + DAY_MS);
  const freeTomorrow = (
    await Promise.all([...new Set(trucks.map((t) => t.truckType))].map((tt) => freeTrucks(carrierId, tt, tomorrow)))
  ).flat();
  const unbilled = trips.filter((t) => t.carrierId === carrierId && t.status === 'POD_RECEIVED');
  const unpaid = trips.filter((t) => t.carrierId === carrierId && t.status === 'INVOICED');

  // Average margin on won trips with a known trip cost (fixed rule: (freight − cost) / freight).
  const margins: number[] = [];
  for (const t of trips.filter(
    (x) => x.carrierId === carrierId && x.awardedAmount != null && x.status !== 'CANCELLED',
  )) {
    const card = pickRate(cards, t, t.pickupAddress?.city ?? null, t.dropAddress?.city ?? null);
    const cost = card ? toNumber(card.tripCost) : null;
    const amt = toNumber(t.awardedAmount)!;
    if (cost != null && amt > 0) margins.push(((amt - cost) / amt) * 100);
  }
  const board = carrierBoard(trips, carrierId, extras);
  // The shipper's latest reason per trip, for trips currently assigned to this carrier only (the carrier's own words are not echoed back).
  const shipperReasons = await latestReasons(board.activeTrips.map((t) => t.id));
  const policy = await getCarrierPolicy(carrierId);
  const [invoiceApprovals, advanceApprovals] = await Promise.all([
    by.roles.includes('OWNER') ? pendingInvoiceApprovals(carrierId) : [],
    pendingAdvanceApprovals(carrierId, by),
  ]);
  const actions = buildActions(trips, carrierId, by, extras, [...invoiceApprovals, ...advanceApprovals]);
  const sum = (xs: typeof trips) => xs.reduce((s, t) => s + (toNumber(t.awardedAmount) ?? 0), 0);
  return {
    stats: {
      openRequests: { count: requests.length, firstClosesAt: requests[0]?.respondBy ?? null },
      freeTomorrow: { count: freeTomorrow.length, of: trucks.length },
      activeShipments: { count: board.activeStats.inTransit, onTime: board.activeStats.inTransitOnTime },
      unbilled: { amount: sum(unbilled), trips: unbilled.length },
      unpaid: {
        amount: unpaid.reduce((s, t) => s + (toNumber(currentInvoice(t)?.total ?? null) ?? 0), 0),
        trips: unpaid.length,
      },
      margin: {
        pct: margins.length ? Math.round((margins.reduce((a, b) => a + b, 0) / margins.length) * 10) / 10 : null,
        floorPct: toNumber(policy.marginFloorPct),
        trips: margins.length,
      },
      onRoad: loads.filter((l) => l.panel === 'transit' || l.panel === 'hold').length,
    },
    /** Load offers waiting for an answer, earliest deadline first. */
    requests: requests.slice(0, 5),
    approvals: invoiceApprovals.slice(0, 3),
    approvalsCount: invoiceApprovals.length,
    activeStats: board.activeStats,
    activeTrips: board.activeTrips.map((t) => ({ ...t, shipperReason: shipperReasons.get(t.id)?.shipper ?? null })),
    actions: actions.items,
    actionsCount: actions.count,
    active: loads
      .filter((l) => l.group !== 'closed')
      .sort((a, b) => RANK[a.group] - RANK[b.group])
      .slice(0, 6),
  };
}
