import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

/**
 * Every human decision and change is logged with who, what and why (BRD §6).
 * Pass `tx` to write inside the caller's transaction so the entry commits or rolls back with the change.
 */
export function audit(
  actor: string,
  action: string,
  data?: Prisma.InputJsonValue,
  extra: { tripId?: string; reason?: string } = {},
  tx?: Prisma.TransactionClient,
) {
  return (tx ?? prisma).auditLog.create({
    data: { actor, action, data, tripId: extra.tripId, reason: extra.reason },
  });
}
