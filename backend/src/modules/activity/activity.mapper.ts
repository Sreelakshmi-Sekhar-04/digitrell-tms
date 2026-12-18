import type { AuditLog } from '@prisma/client';
import { AGENTS } from '../trips/trip.constants';
import { TEXT } from './activity.constants';

/** One row of the activity log: who did what, in plain words. */
export function toActivityEntry(l: AuditLog, userName: Map<string, string>, tripNo: Map<string, string>) {
  const d = (l.data ?? {}) as Record<string, unknown>;
  const person = userName.get(l.actor);
  return {
    id: l.id,
    at: l.createdAt,
    who:
      person ??
      AGENTS[l.actor] ??
      (l.actor.startsWith('driver:') ? 'Driver' : l.actor.startsWith('carrier') ? 'Carrier' : 'System'),
    isPerson: !!person,
    action: l.action,
    text: (TEXT[l.action] ?? (() => l.action.toLowerCase().replace(/_/g, ' ')))(d),
    record: l.tripId ? (tripNo.get(l.tripId) ?? null) : null,
    tripId: l.tripId,
    reason: l.reason,
  };
}
