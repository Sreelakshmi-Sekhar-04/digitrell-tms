/** The driver's chat list: General and one chat per trip. Types and pure helpers, no React. */
import { GENERAL_KEY, tripNumbersIn } from '@/utils/assistant-groups.utils';
import type { ChatDoc } from '@/types/assistant.types';
import type { DriverStep, DriverTrip, DriverTripRow, ProblemKind } from '@/types/driver.types';
import type { NotificationItem } from '@/types/notification.types';

export const GENERAL = GENERAL_KEY;

/** What is kept about a trip for its row and header. `gone`: no longer this driver's (or too old to open). */
export interface DriverChatTrip {
  id: string;
  number: string;
  route: string;
  status: string | null;
  label: string | null;
  group: DriverTripRow['group'] | 'gone';
}

export type StepRequest = { step: DriverStep; kind?: ProblemKind };

interface Base {
  id: string;
  /** GENERAL or a trip id. */
  chat: string;
  at: string;
  text: string;
}
export type DriverMsg = Base &
  (
    | { role: 'me' }
    | { role: 'bot'; kind: 'text'; open?: { id: string; number: string } }
    | { role: 'bot'; kind: 'notice'; notice: NotificationItem; done: boolean; unread: boolean }
    | { role: 'bot'; kind: 'steps'; tripId: string; line: string; request?: StepRequest; docs?: ChatDoc[] }
    | { role: 'bot'; kind: 'docs'; docs: ChatDoc[] }
    | { role: 'bot'; kind: 'which'; said: string; choices: { id: string; label: string }[]; used: boolean }
  );
export type NoticeMsg = Extract<DriverMsg, { kind: 'notice' }>;

export const tripLine = (t: DriverTrip) => `${t.number}: ${t.pickup.city ?? '—'} to ${t.drop.city ?? '—'}, ${t.label.toLowerCase()}.`;

export const toChatTrip = (r: DriverTripRow): DriverChatTrip => ({
  id: r.id,
  number: r.number,
  route: `${r.pickupCity ?? '—'} → ${r.dropCity ?? '—'}`,
  status: r.status,
  label: r.label,
  group: r.group,
});

/** Trip numbers a typed line names ("SH-24131", "sh 24131", or any number the chat already knows). */
export function namedTrips(text: string, known: string[]): string[] {
  const upper = text.toUpperCase();
  const prefixes = new Set(['SH', ...known.map((n) => n.split('-')[0]!.toUpperCase())]);
  const spaced = upper.replace(/\b([A-Z]{2,5})[ ]?(\d{3,})/g, (all, p: string, d: string) => (prefixes.has(p) ? `${p}-${d}` : all));
  return [...new Set(tripNumbersIn(spaced).filter((n) => prefixes.has(n.split('-')[0]!)))];
}

const RANK: Record<DriverChatTrip['group'], number> = { current: 0, upcoming: 1, recent: 2, gone: 3 };

/** Current trips first, then upcoming; finished and taken-away trips only when they have messages. */
export function chatRows(trips: Record<string, DriverChatTrip>, msgs: DriverMsg[]): DriverChatTrip[] {
  const spoken = new Set(msgs.map((m) => m.chat));
  return Object.values(trips)
    .filter((t) => t.group === 'current' || t.group === 'upcoming' || spoken.has(t.id))
    .sort((a, b) => RANK[a.group] - RANK[b.group]);
}

/** A step or an acknowledgement is waiting on the driver. */
export function needsAction(chat: string, trip: DriverChatTrip | undefined, detail: DriverTrip | undefined, msgs: DriverMsg[]): boolean {
  if (trip?.group === 'gone') return false;
  const notice = msgs.some(
    (m) => m.chat === chat && m.role === 'bot' && m.kind === 'notice' && !m.done && !(m.notice.kind === 'DRIVER_ASSIGNED' && detail?.acknowledgedAt),
  );
  if (notice) return true;
  if (!detail || !trip) return false;
  const a = detail.allowed;
  return a.reachedPickup || a.loaded || a.reachedDrop || a.delivered || a.pod || (trip.group !== 'recent' && !detail.acknowledgedAt);
}

export const unreadIn = (chat: string, msgs: DriverMsg[]) => msgs.filter((m) => m.chat === chat && m.role === 'bot' && m.kind === 'notice' && m.unread).length;
