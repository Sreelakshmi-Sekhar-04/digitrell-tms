/** What we read from a Wati webhook event. Extra fields pass through but are never stored. */
export interface WatiMessageEvent {
  eventType: string;
  id: string;
  whatsappMessageId?: string;
  waId?: string;
  type?: string;
  text?: string | null;
  data?: unknown;
  buttonReply?: unknown;
  interactiveButtonReply?: unknown;
  listReply?: unknown;
  statusString?: string;
  timestamp?: string;
  [extra: string]: unknown;
}

/** Keeps the dedupe key well inside the unique index limit. */
const MAX_ID = 200;
const OPTIONAL_STRINGS = ['whatsappMessageId', 'waId', 'type', 'statusString', 'timestamp'] as const;

/** zod is not a backend dependency (the repo validates by hand), so this does what the plan's `.passthrough()` schema does. */
export function parseWatiEvent(body: unknown): WatiMessageEvent | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const nonEmpty = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (!nonEmpty(b.eventType) || !nonEmpty(b.id)) return null;
  if ((b.id as string).length > MAX_ID || (b.eventType as string).length > MAX_ID) return null;
  if (typeof b.whatsappMessageId === 'string' && b.whatsappMessageId.length > MAX_ID) return null;
  if (typeof b.statusString === 'string' && b.statusString.length > MAX_ID) return null;
  for (const k of OPTIONAL_STRINGS) if (b[k] != null && typeof b[k] !== 'string') return null;
  if (b.text != null && typeof b.text !== 'string') return null;
  return b as WatiMessageEvent;
}
