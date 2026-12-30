import type { WatiMessageEvent } from './webhook.validation';
import { BTN, EXPENSE_ROWS, PHOTO_KIND_BUTTONS } from './messages';

export type IntentKind =
  | 'ACCEPT'
  | 'REJECT'
  | 'REACHED_PICKUP'
  | 'LOADED'
  | 'REACHED_DROP'
  | 'DELAY'
  | 'BREAKDOWN'
  | 'HELP'
  | 'TRIPS'
  | 'PICK_TRIP'
  | 'TEXT'
  | 'MEDIA'
  | 'PHOTO_KIND'
  | 'EXPENSE_TYPE'
  | 'UNKNOWN';

export interface Intent {
  kind: IntentKind;
  tripNumber?: string;
  text?: string;
  /** A trip action read from typed words, not a button: it is only offered back as a button to confirm, never run. */
  typed?: boolean;
}

/** What the bot is waiting for from this driver (WhatsAppSession.pending). */
export type Pending =
  | { kind: 'AWAIT_PROBLEM_TEXT'; tripId: string; problemKind: 'DELAY' | 'BREAKDOWN'; until: string }
  | { kind: 'AWAIT_PHOTO_KIND' | 'AWAIT_EXPENSE_TYPE'; tripId: string; fileKey: string; ext: string; mimeType: string; until: string }
  | { kind: 'AWAIT_EXPENSE_AMOUNT'; tripId: string; fileKey: string; ext: string; mimeType: string; expenseType: string; until: string }
  | { kind: 'AWAIT_TRIP_PICK'; intent: IntentKind; typed?: boolean; until: string }
  | { kind: string; until: string; tripId?: string };

/** The intents that act on one trip. */
export const TRIP_ACTIONS: IntentKind[] = ['ACCEPT', 'REJECT', 'REACHED_PICKUP', 'LOADED', 'REACHED_DROP', 'DELAY', 'BREAKDOWN'];

const LABELS: Record<string, IntentKind> = {
  [BTN.accept.toLowerCase()]: 'ACCEPT',
  [BTN.reject.toLowerCase()]: 'REJECT',
  [BTN.reachedPickup.toLowerCase()]: 'REACHED_PICKUP',
  [BTN.loaded.toLowerCase()]: 'LOADED',
  [BTN.reachedDrop.toLowerCase()]: 'REACHED_DROP',
  [BTN.delay.toLowerCase()]: 'DELAY',
  [BTN.breakdown.toLowerCase()]: 'BREAKDOWN',
  [BTN.help.toLowerCase()]: 'HELP',
};

/**
 * Typed words, whole word and case-insensitive. Steps first, so "reached pickup ok" is a step, not an accept.
 * A typed trip action is never run: "not loaded yet" or "no problem" only get a button to confirm (Intent.typed).
 */
const KEYWORDS: [RegExp, IntentKind][] = [
  [/\b(reached pickup|pickup)\b/i, 'REACHED_PICKUP'],
  [/\b(reached drop|drop|unloading)\b/i, 'REACHED_DROP'],
  [/\bloaded\b/i, 'LOADED'],
  [/\b(breakdown|accident)\b/i, 'BREAKDOWN'],
  [/\b(delay|late)\b/i, 'DELAY'],
  [/\b(accept|ok|yes)\b/i, 'ACCEPT'],
  [/\b(reject|decline|no)\b/i, 'REJECT'],
  [/\btrips\b/i, 'TRIPS'],
  [/\b(help|hi|hello|menu)\b/i, 'HELP'],
];

const TRIP_NO = /\bSH-\d+\b/i;
const ONLY_TRIP_NO = /^\s*SH-\d+\s*$/i;

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The tapped button or list row: `text` or `title` first, then `payload` or `id`, from whichever reply object has one. */
function tapped(e: WatiMessageEvent): string | null {
  const replies = [e.buttonReply, e.interactiveButtonReply, e.listReply].filter((r): r is Record<string, unknown> => !!r && typeof r === 'object');
  for (const r of replies) {
    const t = str(r.text) ?? str(r.title);
    if (t) return t;
  }
  for (const r of replies) {
    const t = str(r.payload) ?? str(r.id);
    if (t) return t;
  }
  return e.type === 'button' || e.type === 'interactive' ? str(e.text) : null;
}

export const isLive = (p: Pending | null | undefined, now = Date.now()) => !!p && new Date(p.until).getTime() > now;

/** Reads what the driver wants. While a problem description or a receipt amount is awaited, any typed text is that answer. */
export function parseIntent(e: WatiMessageEvent, session: { pending?: Pending | null } | null): Intent {
  const type = (e.type ?? 'text').toLowerCase();
  if (type === 'image' || type === 'document') return { kind: 'MEDIA' };

  const tap = tapped(e);
  if (tap) {
    if (ONLY_TRIP_NO.test(tap)) return { kind: 'PICK_TRIP', tripNumber: tap.trim().toUpperCase() };
    // "Other" is a button for a photo and a list row for an expense: the prompt we are waiting on says which.
    const waiting = session?.pending && isLive(session.pending) ? session.pending.kind : null;
    if (waiting === 'AWAIT_PHOTO_KIND' && PHOTO_KIND_BUTTONS.some((b) => b.toLowerCase() === tap.toLowerCase())) return { kind: 'PHOTO_KIND', text: tap };
    if (waiting === 'AWAIT_EXPENSE_TYPE' && EXPENSE_ROWS.some((r) => r.title.toLowerCase() === tap.toLowerCase())) return { kind: 'EXPENSE_TYPE', text: tap };
    const kind = LABELS[tap.toLowerCase()];
    return kind ? { kind } : { kind: 'UNKNOWN' };
  }
  if (type !== 'text') return { kind: 'UNKNOWN' };

  const text = str(e.text);
  if (!text) return { kind: 'UNKNOWN' };
  if ((session?.pending?.kind === 'AWAIT_PROBLEM_TEXT' || session?.pending?.kind === 'AWAIT_EXPENSE_AMOUNT') && isLive(session.pending)) return { kind: 'TEXT', text };
  const tripNumber = TRIP_NO.exec(text)?.[0].toUpperCase();
  if (ONLY_TRIP_NO.test(text)) return { kind: 'PICK_TRIP', tripNumber };
  const hit = KEYWORDS.find(([re]) => re.test(text));
  if (hit) return { kind: hit[1], ...(tripNumber ? { tripNumber } : {}), ...(TRIP_ACTIONS.includes(hit[1]) ? { typed: true } : {}) };
  return { kind: 'TEXT', text };
}
