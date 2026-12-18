import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';

/** A client that can run queries: the shared client, or the transaction one action is confirmed in. */
export type Db = Prisma.TransactionClient;

/**
 * Row lock on the trip, until the transaction ends. Take it before the trip is read: a second change of the same
 * trip waits here, then reads what the first one saved. Call it only inside a transaction.
 */
export async function lockTrip(tx: Db, tripId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Trip" WHERE id = ${tripId} FOR UPDATE`;
}

/** Set when the change was confirmed through the assistant: written into every audit row of that change. */
export type AuditMeta = { actionId: string; conversationId: string };

/**
 * Audits and notifications of a decision. Runs after the state change commits and never reverts it.
 * The assistant passes its meta; a screen passes nothing, so its audit rows are unchanged.
 */
export type After = (meta?: AuditMeta) => Promise<void>;

/** audit() that tags its rows with channel, action and conversation when `meta` is given; plain audit() otherwise. */
export function auditWith(meta?: AuditMeta): typeof audit {
  if (!meta) return audit;
  return (actor, action, data, extra) =>
    audit(actor, action, { ...((data ?? {}) as Prisma.InputJsonObject), channel: 'assistant', ...meta }, extra);
}

/** The screen's path: the state change in one transaction, then its audits and notifications. */
export async function inTx(run: (db: Db) => Promise<After>): Promise<void> {
  const after = await prisma.$transaction(run);
  await after();
}

/** Same, for a decision that also returns something to the caller. */
export async function inTxValue<T extends { after: After }>(run: (db: Db) => Promise<T>): Promise<Omit<T, 'after'>> {
  const { after, ...value } = await prisma.$transaction(run);
  await after();
  return value;
}

const ROLLBACK = Symbol('rollback');

/**
 * Runs the real state change, then rolls it back. A service's own refusals (role, limit, wrong stage)
 * surface with its own message and nothing is written. Never used for steps that draw a sequence number.
 */
export async function dryRun(run: (db: Db) => Promise<unknown>): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      await run(tx);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
}
