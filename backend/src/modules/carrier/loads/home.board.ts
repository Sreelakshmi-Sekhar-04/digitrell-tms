import { toNumber } from '../../../utils/number.utils';
import { currentInvoice } from '../../billing/billing.service';
import { HOUR_MS, tripHealth, type TripHealth } from '../../insights/trip-health';
import { RANK } from './load.constants';
import { summary } from './load.mapper';
import type { CarrierTrip } from './load.service';
import type { ExtrasMap } from './load.types';

const HEALTH_RANK = { delayed: 0, 'at-risk': 1, 'on-track': 2 } as const;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
/** Trip statuses that count as an active trip of this carrier (awarded to it, not yet closed). */
const DONE_STATUSES = ['CLOSED', 'CANCELLED'];

/**
 * Carrier Home board: health counts over this carrier's own active trips (shared fixed rule in
 * insights/trip-health) and up to 50 rows, most urgent first. Only this carrier's own data: no
 * budgets, other carriers' quotes or scores, or who won a lost load.
 */
export function carrierBoard(trips: CarrierTrip[], carrierId: string, extras: ExtrasMap) {
  const now = Date.now();
  const mineActive = trips.filter((t) => t.carrierId === carrierId && !DONE_STATUSES.includes(t.status));
  const healthOf = new Map(mineActive.map((t) => [t.id, tripHealth(t, now)]));
  const all = [...healthOf.values()];
  const late = all.filter((h) => h.health === 'delayed');
  const activeStats = {
    active: all.length,
    onTrack: all.filter((h) => h.health === 'on-track').length,
    atRisk: all.filter((h) => h.health === 'at-risk').length,
    delayed: late.length,
    avgDelayHours: late.length
      ? Math.round((late.reduce((s, h) => s + (now - h.due!) / HOUR_MS, 0) / late.length) * 10) / 10
      : null,
  };

  const rows = trips
    .map((t) => ({ t, s: summary(t, carrierId, extras), h: healthOf.get(t.id) }))
    .filter((x) => x.s.group !== 'closed')
    .sort(
      (a, b) =>
        (a.h ? HEALTH_RANK[a.h.health] : 2) - (b.h ? HEALTH_RANK[b.h.health] : 2) ||
        RANK[a.s.group] - RANK[b.s.group] ||
        (a.h?.due ?? Infinity) - (b.h?.due ?? Infinity) ||
        b.t.updatedAt.getTime() - a.t.updatedAt.getTime(),
    )
    .slice(0, 50)
    .map(({ t, s, h }) => {
      const mine = t.carrierId === carrierId;
      const inv = mine ? currentInvoice(t) : null;
      return {
        ...s,
        health: (h?.health ?? null) as TripHealth | null,
        status: t.status,
        eta: mine ? iso(t.eta ?? t.promisedEta) : null,
        promisedEta: mine ? iso(t.promisedEta) : null,
        lastLocation: mine ? t.lastLocation : null,
        lastUpdateAt: mine ? iso(t.lastUpdateAt) : null,
        awardedAt: mine ? iso(t.awardedAt) : null,
        deliveredAt: mine ? iso(t.deliveredAt) : null,
        podAcceptedAt: mine ? iso(t.podAcceptedAt) : null,
        // The carrier's own truck and driver, entered by its own users.
        truckNumber: mine ? t.truckNumber : null,
        driverName: mine ? t.driverName : null,
        documents: mine
          ? t.documents.filter((d) => !d.isVoid).map((d) => ({ kind: d.kind, number: d.number, fileUrl: d.fileUrl }))
          : [],
        invoice: inv ? { number: inv.number, at: inv.createdAt.toISOString(), total: toNumber(inv.total) } : null,
      };
    });
  return { activeStats, activeTrips: rows };
}
