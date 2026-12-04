import { ApiError } from '@/lib/api';
import { ASSISTANT_ERROR_TEXT, ASSISTANT_GENERIC_ERROR } from '@/constants/assistant.constants';
import type { ChatError, TripRef } from '@/types/assistant.types';

export function toChatError(err: unknown): ChatError {
  if (err instanceof ApiError) {
    const known = ASSISTANT_ERROR_TEXT[err.body.code];
    if (known) return { code: err.body.code, ...known };
    if (err.status === 400)
      return { code: err.body.code, message: err.body.fields?.message ?? err.body.message, retryable: false };
    return { code: err.body.code, message: ASSISTANT_GENERIC_ERROR, retryable: true };
  }
  return { code: 'UNKNOWN', message: ASSISTANT_GENERIC_ERROR, retryable: true };
}

/** Error from an `error` stream event. */
export function streamChatError(code: string): ChatError {
  const known = ASSISTANT_ERROR_TEXT[code];
  return known ? { code, ...known } : { code, message: ASSISTANT_GENERIC_ERROR, retryable: true };
}

export type TextPart = { text: string; tripId?: string };
export type TextBlock = { kind: 'p'; parts: TextPart[] } | { kind: 'ul' | 'ol'; items: TextPart[][] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits a line into plain text and trip-number links (only numbers the server confirmed). */
export function linkTrips(line: string, trips: TripRef[]): TextPart[] {
  if (trips.length === 0) return [{ text: line }];
  const byNumber = new Map(trips.map((t) => [t.number, t.id]));
  const re = new RegExp(
    `(?<![\w-])(${[...byNumber.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join('|')})(?![\w-])`,
    'g',
  );
  return line
    .split(re)
    .filter((s) => s !== '')
    .map((s) => (byNumber.has(s) ? { text: s, tripId: byNumber.get(s) } : { text: s }));
}

/** Plain-text reply to paragraphs and simple lists. Nothing is interpreted as markup. */
export function toBlocks(content: string, trips: TripRef[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  for (const raw of content.replace(/\r\n?/g, '\n').split('\n')) {
    if (raw.trim() === '') continue;
    const bullet = BULLET.exec(raw);
    const numbered = bullet ? null : NUMBERED.exec(raw);
    const kind = bullet ? 'ul' : numbered ? 'ol' : 'p';
    if (kind === 'p') {
      blocks.push({ kind: 'p', parts: linkTrips(raw.trim(), trips) });
      continue;
    }
    const item = linkTrips((bullet ?? numbered)![1]!.trim(), trips);
    const last = blocks[blocks.length - 1];
    if (last && last.kind === kind) last.items.push(item);
    else blocks.push({ kind, items: [item] });
  }
  return blocks;
}
