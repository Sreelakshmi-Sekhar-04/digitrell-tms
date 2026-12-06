export const HOUR_MS = 3600_000;
export type TripHealth = 'on-track' | 'at-risk' | 'delayed';

/**
 * Fixed rule shared by the at-risk facts and the Home dashboard.
 * Only an IN_TRANSIT trip can be late: past promised ETA = delayed; within 6 hours of it,
 * or no location update for 12 hours or more = at risk. Every other active trip is on track.
 */
export function tripHealth(
  t: { status: string; promisedEta: Date | null; eta: Date | null; lastUpdateAt: Date | null },
  now = Date.now(),
): { health: TripHealth; reasons: string[]; due: number | null; last: number | null } {
  const due = (t.promisedEta ?? t.eta)?.getTime() ?? null;
  const last = t.lastUpdateAt?.getTime() ?? null;
  if (t.status !== 'IN_TRANSIT') return { health: 'on-track', reasons: [], due, last };
  const reasons: string[] = [];
  if (due != null && due - now <= 6 * HOUR_MS) reasons.push(due < now ? 'past promised ETA' : 'within 6 hours of promised ETA');
  if (last == null || now - last >= 12 * HOUR_MS) reasons.push('no location update for 12 hours or more');
  const health: TripHealth = due != null && due < now ? 'delayed' : reasons.length ? 'at-risk' : 'on-track';
  return { health, reasons, due, last };
}
