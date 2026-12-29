/**
 * The chat list of the "By shipment" view: General and one chat per shipment. Pure helpers, no React.
 * A chat is identified by its group key (utils/assistant-groups.utils.ts).
 */
import type { ChatMessage } from '@/types/assistant.types';
import { GENERAL_KEY, assignGroupKeys, expandBatches, type MessageGroup } from '@/utils/assistant-groups.utils';

export const chatTitle = (g: Pick<MessageGroup, 'general' | 'meta'>) => (g.general ? 'General' : (g.meta.number ?? 'Shipment'));

/** What the chat's composer says when no question is waiting in it. */
export const chatPlaceholder = (g: Pick<MessageGroup, 'general' | 'meta'>) =>
  g.general || !g.meta.number ? 'Message' : `Message about ${g.meta.number}`;

/** The shipment id the server is told about; none for General, or a shipment known only by its number. */
export const chatTripId = (key: string | null, g?: Pick<MessageGroup, 'meta'>): string | undefined => {
  if (!key || key === GENERAL_KEY) return undefined;
  return key.startsWith('trip:') ? key.slice(5) : (g?.meta.id ?? undefined);
};

/** What the server is told about where a message or tap came from; nothing for the Timeline. */
export const chatBody = (key: string | null): { tripId?: string; general?: true } => {
  if (key === GENERAL_KEY) return { general: true };
  const tripId = chatTripId(key);
  return tripId ? { tripId } : {};
};

/** Unsent text per chat; an emptied draft is dropped so the saved snapshot stays small. */
export function withDraft(drafts: Record<string, string>, key: string, text: string): Record<string, string> {
  if ((drafts[key] ?? '') === text) return drafts;
  const next = { ...drafts, [key]: text };
  if (!text) delete next[key];
  return next;
}

const inShipmentChat = (key: string | undefined) => !!key && key !== GENERAL_KEY;

/**
 * What outlives New chat (or opening a past chat): every shipment chat's messages, each held to its chat and marked
 * `archived`, so the Timeline and General start fresh. `conversationId` is where they were said.
 */
export function keepShipmentChats(messages: ChatMessage[], conversationId: string | null): ChatMessage[] {
  const keys = assignGroupKeys(messages);
  return expandBatches(messages).flatMap((m) => {
    const key = keys.get(m.id);
    if (m.hidden || !inShipmentChat(key)) return [];
    const conv = m.conversationId ?? conversationId;
    return [{ ...m, chatKey: key, archived: true, ...(conv ? { conversationId: conv } : {}) }];
  });
}

/** Is this a message of a shipment chat (so a reply still streaming there is not stopped by New chat)? */
export const isShipmentChatMessage = (messages: ChatMessage[], id: string) => inShipmentChat(assignGroupKeys(messages).get(id));

const SAME_TIME_MS = 5 * 60_000;
const near = (a?: string, b?: string) => !!a && !!b && Math.abs(+new Date(a) - +new Date(b)) < SAME_TIME_MS;

/**
 * A past chat opened beside the kept shipment chats. What is in both is shown once: the copy already here (it has its
 * chips and cards) takes the past chat's place in the Timeline again.
 */
export function mergeLoaded(kept: ChatMessage[], loaded: ChatMessage[]): ChatMessage[] {
  // A card is the same only by its id (two cards read alike); words by who said them, what and when.
  const same = (k: ChatMessage, l: ChatMessage) =>
    k.action || l.action
      ? !!l.action && k.action?.id === l.action.id
      : k.role === l.role && near(k.at, l.at) && (k.content === l.content || (l.role === 'user' && !!k.content && l.content.startsWith(k.content)));
  const used = new Set<number>();
  const match = loaded.map((l) => {
    const i = kept.findIndex((k, n) => !used.has(n) && same(k, l));
    if (i >= 0) used.add(i);
    return i;
  });
  // The past chat keeps its own order (the server's); what only the shipment chats have goes in before what followed it.
  const out: ChatMessage[] = [];
  let next = 0;
  const keptUpTo = (end: number) => {
    for (; next < end; next++) if (!used.has(next)) out.push(kept[next]!);
  };
  loaded.forEach((l, n) => {
    const i = match[n]!;
    if (i < 0) return void out.push(l);
    keptUpTo(i);
    const { archived: _archived, ...k } = kept[i]!;
    void _archived;
    out.push({ ...k, ...(l.action ? { action: l.action } : {}) });
  });
  keptUpTo(kept.length);
  return out;
}

/**
 * At most `total` messages, cut from the oldest of the longest chats first: every chat keeps its newest ones, so no
 * chat disappears (with more chats than `total`, each keeps one).
 */
export function trimPerChat(messages: ChatMessage[], total: number): ChatMessage[] {
  if (messages.length <= total) return messages;
  const keys = assignGroupKeys(messages);
  const count = new Map<string, number>();
  const keyOf = (m: ChatMessage) => keys.get(m.id) ?? GENERAL_KEY;
  for (const m of messages) count.set(keyOf(m), (count.get(keyOf(m)) ?? 0) + 1);
  let cap = Math.max(...count.values());
  while (cap > 1 && [...count.values()].reduce((n, c) => n + Math.min(c, cap), 0) > total) cap -= 1;
  const left = new Map(count);
  return messages.filter((m) => {
    const rest = left.get(keyOf(m))!;
    left.set(keyOf(m), rest - 1);
    return rest <= cap;
  });
}
