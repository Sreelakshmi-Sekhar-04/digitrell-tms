/**
 * The "By shipment" view of the one chat: every message gets a group (its shipment, or General). Pure functions, no
 * React, so the rules are testable.
 */
import { TRIP_STATUS_UI } from '@/components/ui/Chip';
import type { ChatMessage } from '@/types/assistant.types';

export const GENERAL_KEY = 'general';

/** A shipment number as the project writes it: SH-24131, and other prefixes such as TR-... or LR-... */
const NUMBER_RE = /\b[A-Z]{2,5}-\d[\w-]*\b/g;
export const tripNumbersIn = (text: string): string[] => text.match(NUMBER_RE) ?? [];

export interface TripMeta {
  id: string | null;
  number: string | null;
  route: string | null;
  status: string | null;
}

export interface MessageGroup {
  key: string;
  general: boolean;
  meta: TripMeta;
  messages: ChatMessage[];
  /** ISO time of the newest message. */
  lastAt: string | null;
  /** The newest visible message (shown when collapsed). */
  last: ChatMessage | null;
  needsAction: boolean;
  unread: number;
}

/** The id of a message in the chat, from the id of a piece split off a batch (`id::SH-1`). */
export const baseId = (id: string) => id.split('::')[0]!;

/**
 * A batch ("N updates") covers several shipments, so By shipment splits it: each bullet with one shipment number becomes
 * its own message (that line and its own buttons) for that shipment's group. What is left (the folded count, Show all)
 * stays as one message in General. A batch that cannot be read line by line is left whole (General).
 */
export function expandBatches(messages: ChatMessage[]): ChatMessage[] {
  if (!messages.some((m) => m.keepLive === 'group')) return messages;
  return messages.flatMap((m) => {
    if (m.keepLive !== 'group' || m.hidden) return [m];
    const options = m.guide?.options ?? [];
    const lines = m.content.split('\n').filter((l) => l.trim().startsWith('•'));
    const used = new Set<string>();
    const pieces: ChatMessage[] = [];
    for (const line of lines) {
      const nos = [...new Set(tripNumbersIn(line))];
      if (nos.length !== 1 || used.has(nos[0]!)) continue;
      const no = nos[0]!;
      used.add(no);
      const mine = options.filter((o) => o.label.includes(no));
      pieces.push({ ...m, id: `${m.id}::${no}`, content: line.replace(/^\s*•\s*/, ''), keepLive: true, guide: { visible: 3, options: mine } });
    }
    if (!pieces.length) return [m];
    const rest = lines.filter((l) => tripNumbersIn(l).length !== 1 || !used.has(tripNumbersIn(l)[0]!));
    const left = options.filter((o) => ![...used].some((n) => o.label.includes(n)));
    const tail: ChatMessage[] = rest.length || left.length ? [{ ...m, content: rest.length ? rest.map((l) => l.replace(/^\s*•\s*/, '')).join('\n') : 'More updates', guide: { ...m.guide, visible: left.length, options: left } }] : [];
    return [...pieces, ...tail];
  });
}

/** A message that waits for a decision: a pending card, or an update with decision buttons not used yet. */
export function messageNeedsAction(m: ChatMessage): boolean {
  if (m.action?.status === 'PENDING') return true;
  if (m.keepLive === 'group') return false; // a batch summary: its decisions are flagged in each shipment's own group
  return !!m.keepLive && !!m.guide?.options?.length && !m.chosen?.length;
}

const tripKey = (id: string) => `trip:${id}`;
const numKey = (n: string) => `no:${n}`;

/** What is known about each shipment, from every message that names it. */
function collectTrips(messages: ChatMessage[]) {
  const byId = new Map<string, TripMeta>();
  const idByNumber = new Map<string, string>();
  const touch = (id: string, patch: Partial<TripMeta>) => {
    const cur = byId.get(id) ?? { id, number: null, route: null, status: null };
    byId.set(id, { ...cur, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v != null && v !== '')) });
    const n = patch.number;
    if (n) idByNumber.set(n, id);
  };
  for (const m of messages) {
    for (const t of m.trips) touch(t.id, { number: t.number });
    const aId = m.action?.result?.tripId ?? m.action?.tripId;
    const aNo = m.action?.result?.tripNumber ?? m.action?.tripNumber;
    if (aId && aNo) touch(aId, { number: aNo });
    if (m.tripId) touch(m.tripId, { number: m.trip?.number, route: m.trip?.route, status: m.trip?.status });
  }
  return { byId, idByNumber };
}

/**
 * The group key of every message id. Order of evidence: the message's own tripId, the shipment of its notification (also
 * a tripId), the one shipment its reply named, a shipment number in its text that matches a known shipment, else General.
 * A user's message with no shipment of its own joins the group of the reply that follows it.
 */
export function assignGroupKeys(raw: ChatMessage[]): Map<string, string> {
  const messages = expandBatches(raw);
  const { idByNumber } = collectTrips(messages);
  const out = new Map<string, string>();
  const own = (m: ChatMessage): string | null => {
    if (m.keepLive === 'group') return null; // what is left of a split batch
    if (m.tripId) return tripKey(m.tripId);
    const aId = m.action?.result?.tripId ?? m.action?.tripId;
    if (aId) return tripKey(aId);
    if (m.trips.length === 1) return tripKey(m.trips[0]!.id);
    if (m.trips.length > 1) return null;
    const found = [...new Set(tripNumbersIn(m.content))];
    if (found.length > 1) return null; // a message about several shipments belongs to none of them
    const known = found.filter((n) => idByNumber.has(n));
    if (known.length === 1) return tripKey(idByNumber.get(known[0]!)!);
    // A shipment number the chat has no id for (a notification) still groups its own messages together.
    if (m.role === 'assistant' && found.length === 1 && m.keepLive) return numKey(found[0]!);
    return null;
  };
  const vis = messages.filter((m) => !m.hidden);
  vis.forEach((m, i) => {
    let k = own(m);
    if (!k && m.role === 'user') {
      const next = vis[i + 1];
      if (next && next.role === 'assistant') k = own(next);
    }
    out.set(m.id, k ?? GENERAL_KEY);
  });
  return out;
}

/**
 * Builds the groups. `seen` maps a group key to the time (ms) the reader last had it open; assistant messages newer than
 * that are unread (`base` when the group was never opened). General is always first in the result; the rest are sorted by `sortGroups`.
 */
export function buildGroups(raw: ChatMessage[], seen: Record<string, number> = {}, keys: Map<string, string> = assignGroupKeys(raw), base = 0): MessageGroup[] {
  const messages = expandBatches(raw);
  const { byId, idByNumber } = collectTrips(messages);
  const groups = new Map<string, MessageGroup>();
  const get = (key: string): MessageGroup => {
    let g = groups.get(key);
    if (!g) {
      let meta: TripMeta = { id: null, number: null, route: null, status: null };
      if (key.startsWith('trip:')) meta = byId.get(key.slice(5)) ?? { ...meta, id: key.slice(5) };
      else if (key.startsWith('no:')) {
        const n = key.slice(3);
        meta = { ...meta, number: n, ...(idByNumber.has(n) ? byId.get(idByNumber.get(n)!) : {}) };
      }
      g = { key, general: key === GENERAL_KEY, meta, messages: [], lastAt: null, last: null, needsAction: false, unread: 0 };
      groups.set(key, g);
    }
    return g;
  };
  get(GENERAL_KEY);
  for (const m of messages) {
    if (m.hidden) continue;
    const g = get(keys.get(m.id) ?? GENERAL_KEY);
    g.messages.push(m);
    if (m.at && (!g.lastAt || m.at > g.lastAt)) g.lastAt = m.at;
    g.last = m;
    if (messageNeedsAction(m)) g.needsAction = true;
    if (m.role === 'assistant' && !m.greeting && m.status === 'done' && m.at && +new Date(m.at) > (seen[g.key] ?? base)) g.unread += 1;
  }
  // A shipment number found only in a notification: take the number from its text when no meta is known.
  for (const g of groups.values()) {
    if (!g.general && !g.meta.number) g.meta = { ...g.meta, number: g.messages.flatMap((m) => tripNumbersIn(m.content))[0] ?? null };
  }
  const all = [...groups.values()];
  return [all.find((g) => g.general)!, ...sortGroups(all.filter((g) => !g.general))];
}

/** Needs-action first, then the newest update. */
export function sortGroups(groups: MessageGroup[]): MessageGroup[] {
  return [...groups].sort((a, b) => Number(b.needsAction) - Number(a.needsAction) || (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
}

export const statusLabel = (status: string | null) => (status ? TRIP_STATUS_UI[status]?.label ?? status : '');

/** Search over the shipment number, route, status and the text of its messages (cities, carriers, goods). */
export function matchesSearch(g: MessageGroup, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [g.meta.number, g.meta.route, statusLabel(g.meta.status), ...g.messages.map((m) => m.content)].join(' ').toLowerCase();
  return needle.split(/\s+/).every((w) => hay.includes(w));
}

/** The groups left after the search. An empty General is dropped. */
export function visibleGroups(groups: MessageGroup[], q: string): MessageGroup[] {
  return groups.filter((g) => g.messages.length > 0 && matchesSearch(g, q));
}

