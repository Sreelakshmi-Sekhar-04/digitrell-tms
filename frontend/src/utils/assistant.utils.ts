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

export type TextPart = { text: string; href?: string; bold?: true };
export type CardRow = { title: TextPart[] | null; detail: TextPart[] | null; amount: TextPart[] | null; status: string | null; note: TextPart[] | null };
export type TextBlock =
  | { kind: 'p'; parts: TextPart[] }
  | { kind: 'ul' | 'ol'; items: TextPart[][] }
  | { kind: 'cards'; rows: CardRow[] };

/** Chip tone from the status wording: danger first, then action. */
export function statusTone(s: string): 'neutral' | 'action' | 'progress' | 'success' | 'danger' | 'billing' {
  const t = s.toLowerCase();
  if (/delay|\blate\b|problem|\bhold\b|reject|overdue/.test(t)) return 'danger';
  if (/approv|waiting|needed|review|\bdue\b|unpaid/.test(t)) return 'action';
  if (/transit|on the road|pickup|assigned|awarded/.test(t)) return 'progress';
  if (/delivered|\bpaid\b|accepted|closed|complete/.test(t)) return 'success';
  if (/invoice|bill/.test(t)) return 'billing';
  return 'neutral';
}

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

/** **bold** to parts (then trip links inside each). An unclosed ** (still streaming) bolds the rest; no raw asterisks show. */
export function inlineParts(line: string, trips: TripRef[]): TextPart[] {
  const out: TextPart[] = [];
  line
    .replace(/(^|[^*])\*$/, '$1') // a half-received closing ** at the very end
    .split('**')
    .forEach((seg, i) => {
      if (seg === '') return;
      for (const p of linkTrips(seg, trips)) out.push(i % 2 === 1 ? { ...p, bold: true } : p);
    });
  return out.length ? out : [{ text: '' }];
}

/** A bullet or numbered item with " | " separators is a row (card); so is a plain line with three or more (the model sometimes drops the dash). */
const ROW_SEP = ' | ';
const plainRow = (l: string) => l.split(ROW_SEP).length > 3;
export function hasRichRows(content: string): boolean {
  return content.split('\n').some((l) => ((BULLET.test(l) || NUMBERED.test(l)) && l.includes(ROW_SEP)) || plainRow(l));
}

const blank = (s: string) => s === '' || s === '-' || s === '—' || s === '–';

/** Plain-text reply to paragraphs, simple lists and rich rows. Only **bold** is interpreted; never HTML. */
export function toBlocks(content: string, trips: TripRef[]): TextBlock[] {
  const blocks: TextBlock[] = [];
  for (const raw of content.replace(/\r\n?/g, '\n').split('\n')) {
    if (raw.trim() === '') continue;
    const bullet = BULLET.exec(raw);
    const numbered = bullet ? null : NUMBERED.exec(raw);
    const kind = bullet ? 'ul' : numbered ? 'ol' : 'p';
    if (kind === 'p' && !plainRow(raw)) {
      blocks.push({ kind: 'p', parts: inlineParts(raw.trim(), trips) });
      continue;
    }
    const body = ((bullet ?? numbered)?.[1] ?? raw).trim();
    if (body.includes(ROW_SEP)) {
      const f = body.split(ROW_SEP).map((s) => s.replace(/,\s*[-–—]\s*$/, '').trim());
      const [title, detail, amount, status, ...noteRest] = f;
      const note = noteRest.join(' | ');
      const pick = (s: string | undefined) => (s === undefined || blank(s) ? null : inlineParts(s, trips));
      const row: CardRow = { title: pick(title), detail: pick(detail), amount: pick(amount), status: status === undefined || blank(status) ? null : status.replace(/\*\*/g, ''), note: pick(note) };
      const last = blocks[blocks.length - 1];
      if (last && last.kind === 'cards') last.rows.push(row);
      else blocks.push({ kind: 'cards', rows: [row] });
      continue;
    }
    if (kind === 'p') continue; // plain rows are handled above
    const item = inlineParts(body, trips);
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
