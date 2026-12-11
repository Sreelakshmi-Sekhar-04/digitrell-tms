import { prisma } from '../../lib/prisma';
import type { LrState } from '../../constants/lr.constants';

/** Trip statuses from which the goods are on the road or beyond: the LR is ISSUED (loaded under it). */
const LOADED_OR_LATER = ['IN_TRANSIT', 'ON_HOLD', 'DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];

/** Derived LR state (never stored). null = no LR work started on the shipment. */
export function deriveLrState(
  t: { status: string },
  docs: { kind: string; isVoid: boolean; podStatus: string | null }[],
  hasDraft: boolean,
): LrState | null {
  const lr = docs.find((d) => d.kind === 'LR' && !d.isVoid);
  if (!lr) return hasDraft ? 'DRAFT' : null;
  const pods = docs.filter((d) => d.kind === 'POD' && !d.isVoid);
  if (pods.some((d) => d.podStatus === 'APPROVED')) return 'POD_VERIFIED';
  if (pods.some((d) => d.podStatus === 'PENDING_VERIFICATION' || d.podStatus === 'SUBMITTED')) return 'POD_SUBMITTED';
  // A POD accepted before statuses existed (old rows) counts as verified.
  if (t.status === 'POD_RECEIVED' || t.status === 'INVOICED' || t.status === 'CLOSED') return 'POD_VERIFIED';
  return LOADED_OR_LATER.includes(t.status) ? 'ISSUED' : 'GENERATED';
}

export async function lrStateOf(tripId: string) {
  const [trip, docs, draft] = await Promise.all([
    prisma.trip.findUnique({ where: { id: tripId }, select: { status: true } }),
    prisma.document.findMany({
      where: { tripId, kind: { in: ['LR', 'POD'] } },
      select: { kind: true, isVoid: true, podStatus: true },
    }),
    prisma.lrDetail.count({ where: { tripId } }),
  ]);
  return trip ? deriveLrState(trip, docs, draft > 0) : null;
}
