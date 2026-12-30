import { Prisma, type WhatsAppEvent } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import type { WatiMessageEvent } from './webhook.validation';

/** The dedupe key for an event: one per inbound message, one per status change of a message. */
export function eventKey(e: Pick<WatiMessageEvent, 'eventType' | 'id' | 'whatsappMessageId' | 'statusString'>): string {
  const ref = e.whatsappMessageId ?? e.id;
  return e.eventType === 'message' ? `in:${ref}` : `st:${e.eventType}:${ref}:${e.statusString ?? ''}`;
}

/** Inserts the event row; the unique key is the gate. Returns null when the event was already seen. */
export async function claimEvent(
  key: string,
  fields: { eventType: string; direction?: string; status?: string; outcome?: string | null; phoneMasked?: string | null; processedAt?: Date | null },
): Promise<WhatsAppEvent | null> {
  try {
    return await prisma.whatsAppEvent.create({ data: { waEventKey: key, direction: 'IN', ...fields } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
    throw err;
  }
}

export async function finishEvent(
  id: string,
  status: 'PROCESSED' | 'IGNORED' | 'FAILED',
  outcome: string,
  refs: { driverId?: string; carrierId?: string; tripId?: string } = {},
): Promise<void> {
  await prisma.whatsAppEvent.update({ where: { id }, data: { status, outcome, processedAt: new Date(), ...refs } });
}

const ORDER = ['QUEUED', 'ACCEPTED', 'DELIVERED', 'READ'];

/** The target state for a Wati event type, or null when it is not a delivery status. */
function targetState(eventType: string): 'DELIVERED' | 'READ' | 'FAILED' | null {
  if (eventType.includes('Failed')) return 'FAILED';
  if (eventType.startsWith('sentMessageDELIVERED')) return 'DELIVERED';
  if (eventType.startsWith('sentMessageREAD')) return 'READ';
  return null;
}

/**
 * Moves an outbox row forward in one conditional update, so an out-of-order event cannot regress it.
 * Matches by Wati's message id first, then by our own outbox id when the payload carries it.
 */
export async function applyStatus(watiMessageId: string, eventType: string, localMessageId?: string): Promise<void> {
  const target = targetState(eventType);
  if (!target) return;
  const from = target === 'FAILED' ? ['QUEUED', 'ACCEPTED'] : ORDER.slice(0, ORDER.indexOf(target));
  let n = (await prisma.whatsAppOutbox.updateMany({ where: { watiMessageId, state: { in: from } }, data: { state: target } })).count;
  if (n === 0 && localMessageId) {
    n = (await prisma.whatsAppOutbox.updateMany({ where: { id: localMessageId, state: { in: from } }, data: { state: target } })).count;
  }
}
