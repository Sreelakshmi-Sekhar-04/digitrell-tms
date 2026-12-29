import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

/**
 * Logs a staff action (BRD §6): actorType PLATFORM, actor = staff id, the customer company it is about,
 * and the record before and after. Pass `tx` to commit or roll back with the change.
 */
export function platformAudit(
  staffId: string,
  action: string,
  entry: { companyId?: string | null; reason?: string | null; before?: unknown; after?: unknown; data?: Record<string, unknown> } = {},
  tx?: Prisma.TransactionClient,
) {
  const data = { ...(entry.data ?? {}), ...(entry.before !== undefined ? { before: entry.before } : {}), ...(entry.after !== undefined ? { after: entry.after } : {}) };
  return (tx ?? prisma).auditLog.create({
    data: {
      actor: staffId,
      actorType: 'PLATFORM',
      action,
      companyId: entry.companyId ?? null,
      reason: entry.reason ?? null,
      data: JSON.parse(JSON.stringify(data)) as Prisma.InputJsonValue,
    },
  });
}
