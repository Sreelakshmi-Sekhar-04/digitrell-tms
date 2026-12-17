import { ApiError } from '@/lib/api';
import {
  ASSISTANT_ATTACH_MAX_BYTES,
  ASSISTANT_ATTACH_TYPES,
  ASSISTANT_ERROR_TEXT,
  ASSISTANT_GENERIC_ERROR,
} from '@/constants/assistant.constants';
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

export type TextPart = { text: string; href?: string };
export type TextBlock = { kind: 'p'; parts: TextPart[] } | { kind: 'ul' | 'ol'; items: TextPart[][] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits a line into plain text and trip-number links (only numbers the server confirmed). */
export function linkTrips(line: string, trips: TripRef[]): TextPart[] {
  if (trips.length === 0) return [{ text: line }];
  const byNumber = new Map(trips.map((t) => [t.number, safeHref(t.href) ?? `/shipments/${encodeURIComponent(t.id)}`]));
  const re = new RegExp(
    `(?<![\\w-])(${[...byNumber.keys()]
      .sort((a, b) => b.length - a.length)
      .map(escapeRe)
      .join('|')})(?![\\w-])`,
    'g',
  );
  return line
    .split(re)
    .filter((s) => s !== '')
    .map((s) => (byNumber.has(s) ? { text: s, href: byNumber.get(s) } : { text: s }));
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

/** Client-side check before upload; returns a message, or null when the file is fine. */
export function attachmentProblem(file: { name: string; size: number; type: string }): string | null {
  if (!ASSISTANT_ATTACH_TYPES.includes(file.type)) return `${file.name}: only JPG, PNG or PDF files can be attached.`;
  if (file.size > ASSISTANT_ATTACH_MAX_BYTES) return `${file.name}: the file is over 5 MB.`;
  if (file.size === 0) return `${file.name}: the file is empty.`;
  return null;
}

export function formatBytes(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Only same-app paths are followed from server text. */
export function safeHref(href: string | undefined | null): string | null {
  return href && href.startsWith('/') && !href.startsWith('//') ? href : null;
}

/**
 * A submitted booking form is sent as "Label: value" lines (about twelve). The user's bubble shows them as one
 * short line; the full lines stay in the page. Null when the text is not a set of answers.
 */
export function compactAnswers(content: string): string | null {
  const rows = content.split('\n').map((l) => /^([A-Za-z][A-Za-z .'/()-]{1,40}): (.+)$/.exec(l));
  if (rows.length < 4 || rows.some((r) => !r)) return null;
  const get = (label: string) => rows.find((r) => r![1] === label)?.[2];
  const pickup = get('Pickup');
  const drop = get('Drop');
  if (!pickup || !drop) return null;
  const city = (v: string) => v.split(',').pop()!.trim();
  const weight = get('Weight');
  return [
    `${city(pickup)} → ${city(drop)}`,
    get('Truck type'),
    get('Material'),
    weight ? `${weight} ${get('Weight unit') ?? ''}`.trim() : null,
    get('Pickup date'),
  ]
    .filter(Boolean)
    .join(' · ');
}
