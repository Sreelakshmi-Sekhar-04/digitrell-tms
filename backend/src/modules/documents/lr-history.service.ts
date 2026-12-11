import { prisma } from '../../lib/prisma';
import { isoDate } from '../../utils/format.utils';
import { deriveLrState } from './lr-state.service';

/** LR state, the current LR and every LR ever issued for the shipment (voided ones keep their number and reason). */
export async function lrOverview(tripId: string) {
  const [trip, docs, drafts] = await Promise.all([
    prisma.trip.findUniqueOrThrow({ where: { id: tripId }, select: { status: true } }),
    prisma.document.findMany({ where: { tripId, kind: { in: ['LR', 'EWAY_BILL', 'POD'] } }, orderBy: { createdAt: 'asc' } }),
    prisma.lrDetail.count({ where: { tripId } }),
  ]);
  const lrs = docs.filter((d) => d.kind === 'LR');
  const eway = docs.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
  const users = await prisma.user.findMany({
    where: { id: { in: lrs.map((l) => l.issuedById).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const who = new Map(users.map((u) => [u.id, u.name]));
  const cur = lrs.find((l) => !l.isVoid);
  return {
    state: deriveLrState(trip, docs, drafts > 0),
    current: cur
      ? { number: cur.number, issuedAt: cur.createdAt, ewayBill: eway?.number ?? null, ewayValidUntil: isoDate(eway?.validUntil ?? null) }
      : null,
    history: [...lrs].reverse().map((l) => ({
      id: l.id,
      number: l.number,
      issuedAt: l.createdAt,
      issuedBy: l.issuedById ? (who.get(l.issuedById) ?? null) : null,
      isVoid: l.isVoid,
      voidReason: l.voidReason,
      voidedAt: l.voidedAt,
    })),
  };
}
