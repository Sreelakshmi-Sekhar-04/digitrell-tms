/** Load and save the per-conversation understanding state (AssistantConversation.context). Shape is checked on load. */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { ENTITY_KEYS, cleanText, normEntities, normShipmentNumber } from './understand.validate';
import type { ConversationContext, EntityKey } from './understand.types';

const MAX_LIST = 20;

/** Anything stored that is not exactly the expected shape is dropped, never trusted. */
export function parseContext(raw: unknown): ConversationContext {
  const out: ConversationContext = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  const focus = (r.focus as { number?: unknown } | undefined)?.number;
  const focusNumber = normShipmentNumber(focus);
  if (focusNumber) out.focus = { number: focusNumber };

  const list = r.lastList as Record<string, unknown> | undefined;
  if (list && typeof list === 'object' && Array.isArray(list.numbers)) {
    const numbers = list.numbers.map(normShipmentNumber).filter((n): n is string => !!n).slice(0, MAX_LIST);
    const intent = cleanText(list.intent, 40);
    const offset = typeof list.offset === 'number' && Number.isInteger(list.offset) && list.offset >= 0 ? list.offset : 0;
    if (intent && numbers.length) out.lastList = { intent, numbers, offset, entities: normEntities(list.entities, ENTITY_KEYS) };
  }

  const pending = r.pending as Record<string, unknown> | undefined;
  if (pending && typeof pending === 'object') {
    const intent = cleanText(pending.intent, 40);
    if (intent) {
      const missing = Array.isArray(pending.missing)
        ? pending.missing.filter((k): k is EntityKey => typeof k === 'string' && (ENTITY_KEYS as string[]).includes(k))
        : [];
      out.pending = { intent, entities: normEntities(pending.entities, ENTITY_KEYS), missing };
    }
  }
  const last = cleanText(r.lastIntent, 40);
  if (last) out.lastIntent = last;
  return out;
}

export async function loadContext(conversationId: string): Promise<ConversationContext> {
  const row = await prisma.assistantConversation.findUnique({ where: { id: conversationId }, select: { context: true } });
  return parseContext(row?.context);
}

export async function saveContext(conversationId: string, context: ConversationContext): Promise<void> {
  await prisma.assistantConversation.update({
    where: { id: conversationId },
    data: { context: context as unknown as Prisma.InputJsonValue },
  });
}
