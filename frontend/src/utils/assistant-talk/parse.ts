/**
 * Typed text to an answer, by the kind of question: options (whole or part of the words), "200 cartons", "1200 kg",
 * "tomorrow", "20 dec", "10 am". Pure functions; the rules that decide whether an answer is allowed stay in
 * booking.utils (validation) and are applied by the caller.
 */
import { istDate } from '@/utils/date.utils';

export interface Choice {
  label: string;
  value: string;
  hint?: string;
  sub?: string;
  suggested?: boolean;
}

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9₹'.,/ -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const words = (s: string) => norm(s).replace(/[.,/-]/g, ' ').split(' ').filter(Boolean);

export type Match = { kind: 'one'; choice: Choice } | { kind: 'many'; choices: Choice[] } | { kind: 'none' };

/** The option a text means: the whole label, then a part of it. Several parts match: all of them are returned. */
export function matchChoice(text: string, choices: Choice[]): Match {
  const t = norm(text);
  if (!t) return { kind: 'none' };
  const exact = choices.filter((c) => norm(c.label) === t || norm(c.value) === t);
  if (exact.length === 1) return { kind: 'one', choice: exact[0]! };
  if (exact.length > 1) return { kind: 'many', choices: exact };
  const tw = words(t);
  const parts = choices.filter((c) => {
    const lw = words(`${c.label} ${c.value === c.label ? '' : c.value}`);
    return tw.every((w) => lw.some((x) => x === w || x.startsWith(w)));
  });
  if (parts.length === 1) return { kind: 'one', choice: parts[0]! };
  if (parts.length > 1) {
    const starts = parts.filter((c) => norm(c.label).startsWith(t));
    if (starts.length === 1) return { kind: 'one', choice: starts[0]! };
    return { kind: 'many', choices: parts };
  }
  // The text holds a whole label ("pick up from chakan warehouse").
  const inside = choices.filter((c) => norm(c.label).length >= 3 && t.includes(norm(c.label)));
  if (inside.length === 1) return { kind: 'one', choice: inside[0]! };
  return { kind: 'none' };
}

/** Several ticked answers typed together: "a, b" or "a and b"; "all" is every option. */
export function matchMany(text: string, choices: Choice[]): Choice[] | null {
  const t = norm(text);
  if (/^all( of (them|these))?( options?)?$/.test(t)) return choices;
  const parts = text.split(/,|;|\band\b|&/i).map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  const out: Choice[] = [];
  for (const p of parts) {
    const m = matchChoice(p, choices);
    if (m.kind !== 'one') return null;
    if (!out.includes(m.choice)) out.push(m.choice);
  }
  return out;
}

const NUM = '(\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)';
const toNumber = (s: string) => Number(s.replace(/,/g, ''));

/** "12", "1,200", "12.5" (nothing else). */
export function parseNumber(text: string): number | null {
  const m = new RegExp(`^(?:₹|rs\\.?\\s*)?\\s*${NUM}$`, 'i').exec(text.trim());
  if (!m) return null;
  const n = toNumber(m[1]!);
  return Number.isFinite(n) ? n : null;
}

const strip = (u: string) => norm(u).replace(/s$/, '').replace(/\./g, '');

/** "200 cartons", "200 of cartons": the quantity and, when the words name one of the units, the unit. */
export function parsePackages(text: string, units: string[]): { qty: number | null; unit?: string; bad?: string } | null {
  const m = new RegExp(`^${NUM}\\s*(?:of\\s+)?([a-z][a-z .&/-]*)?$`, 'i').exec(text.trim());
  if (!m) return null;
  const qty = toNumber(m[1]!);
  const word = (m[2] ?? '').trim();
  if (!word) return { qty };
  const w = strip(word);
  const hit = units.find((u) => strip(u) === w) ?? units.find((u) => strip(u).startsWith(w) && w.length >= 2) ?? units.find((u) => w.startsWith(strip(u)));
  return hit ? { qty, unit: hit } : { qty, bad: word };
}

const UNIT_WORDS: [RegExp, string][] = [
  [/^(t|mt|ton|tons|tonne|tonnes|tonn?es?)$/, 'tonnes'],
  [/^(kg|kgs|kilo|kilos|kilogram|kilograms)$/, 'kg'],
  [/^(lb|lbs|pound|pounds)$/, 'pounds'],
];
export const weightUnitOf = (word: string, units: string[]): string | undefined => {
  const w = word.toLowerCase().replace(/\./g, '').trim();
  const canon = UNIT_WORDS.find(([re]) => re.test(w))?.[1];
  return units.find((u) => u.toLowerCase() === (canon ?? w));
};

/** "12 tonnes", "1200 kg", "12": the number and its unit when the words name one. */
export function parseWeight(text: string, units: string[]): { weight: number; unit?: string; bad?: string } | null {
  const m = new RegExp(`^${NUM}\\s*([a-z.]+)?$`, 'i').exec(text.trim());
  if (!m) return null;
  const weight = toNumber(m[1]!);
  const word = m[2];
  if (!word) return { weight };
  const unit = weightUnitOf(word, units);
  return unit ? { weight, unit } : { weight, bad: word };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const pad = (n: number) => String(n).padStart(2, '0');
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validDay = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** A day as YYYY-MM-DD from "today", "tomorrow", "day after", "20 dec", "dec 20", "20/12", "2026-12-20", "monday". */
export function parseDate(text: string, today: string = istDate(0)): string | null {
  const t = norm(text).replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/\bthe\b/g, '').replace(/\s+/g, ' ').trim();
  if (t === 'today' || t === 'now') return today;
  if (t === 'tomorrow' || t === 'tmrw' || t === 'tom') return addDays(today, 1);
  if (/^(day after( tomorrow)?|overmorrow)$/.test(t)) return addDays(today, 2);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (iso) return validDay(+iso[1]!, +iso[2]!, +iso[3]!) ? `${iso[1]}-${pad(+iso[2]!)}-${pad(+iso[3]!)}` : null;
  const year = Number(today.slice(0, 4));
  const pickYear = (m: number, d: number, given?: number) => {
    if (given) return validDay(given, m, d) ? `${given}-${pad(m)}-${pad(d)}` : null;
    for (const y of [year, year + 1]) {
      if (!validDay(y, m, d)) continue;
      const iso2 = `${y}-${pad(m)}-${pad(d)}`;
      if (iso2 >= today) return iso2;
    }
    return null;
  };
  const slash = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(t);
  if (slash) {
    const y = slash[3] ? (slash[3].length === 2 ? 2000 + +slash[3] : +slash[3]) : undefined;
    return pickYear(+slash[2]!, +slash[1]!, y);
  }
  const dm = /^(\d{1,2}) ?([a-z]{3,9})(?: (\d{4}))?$/.exec(t);
  const md = /^([a-z]{3,9}) (\d{1,2})(?: (\d{4}))?$/.exec(t);
  const mon = (w: string) => MONTHS.findIndex((m) => w.startsWith(m)) + 1;
  if (dm && mon(dm[2]!) > 0) return pickYear(mon(dm[2]!), +dm[1]!, dm[3] ? +dm[3] : undefined);
  if (md && mon(md[1]!) > 0) return pickYear(mon(md[1]!), +md[2]!, md[3] ? +md[3] : undefined);
  const wd = /^(?:next |this |on )?([a-z]+)$/.exec(t);
  if (wd) {
    const i = DAYS.findIndex((d) => d === wd[1] || (wd[1]!.length >= 3 && d.startsWith(wd[1]!)));
    if (i >= 0) {
      const now = new Date(`${today}T00:00:00Z`).getUTCDay();
      let diff = (i - now + 7) % 7;
      if (diff === 0) diff = 7;
      return addDays(today, diff);
    }
  }
  return null;
}

/** A time as HH:MM from "10 am", "10:30", "3pm", "15:00", "noon". */
export function parseTime(text: string): string | null {
  const t = norm(text).replace(/\./g, '');
  if (t === 'noon' || t === 'midday') return '12:00';
  if (t === 'midnight') return '00:00';
  const m = /^(?:at )?(\d{1,2})(?:[:. ](\d{2}))? ?(am|pm|a m|p m)?$/.exec(t);
  if (!m) return null;
  let h = +m[1]!;
  const min = m[2] ? +m[2] : 0;
  const ap = m[3]?.replace(' ', '');
  if (min > 59) return null;
  if (ap) {
    if (h < 1 || h > 12) return null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
}

/** Date and/or time in one text: "tomorrow 10 am", "20 dec 3pm", "15:00". */
export function parseDateTime(text: string, today?: string): { date?: string; time?: string } | null {
  const t = text.trim();
  const timeAt = /(?:^|\s)(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2})$/i.exec(t);
  if (timeAt) {
    const time = parseTime(timeAt[1]!);
    const rest = t.slice(0, timeAt.index).trim();
    if (!time) return null;
    if (!rest) return { time };
    const date = parseDate(rest, today);
    return date ? { date, time } : null;
  }
  const date = parseDate(t, today);
  if (date) return { date };
  const time = parseTime(t);
  return time ? { time } : null;
}

/** "9:00 am" for 09:00. */
export function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  const ap = h >= 12 ? 'pm' : 'am';
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${ap}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "20 Dec" from YYYY-MM-DD. */
export const dayLabel = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT_MONTHS[Number(iso.slice(5, 7)) - 1] ?? ''}`;
/** "20 Dec 2026" from YYYY-MM-DD. */
export const dayYear = (iso: string) => `${dayLabel(iso)} ${iso.slice(0, 4)}`;
/** "20 Dec, 9:00 am" from YYYY-MM-DDTHH:MM. */
export const dateTimeLabel = (iso: string) => `${dayLabel(iso.slice(0, 10))}, ${timeLabel(iso.slice(11, 16))}`;
/** "Sat, 19 Dec, 9:00 am" from the server's "2026-12-19 09:00" (the weekday is the calendar day's). */
export function pickupWhen(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}:\d{2})/.exec(v);
  if (!m) return v;
  const wd = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  return `${wd}, ${dateTimeLabel(`${m[1]}-${m[2]}-${m[3]}T${m[4]}`)}`;
}
/** A value a person reads: a date or a date and time shows in words, anything else stays as it is. */
export function readable(v: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return dayYear(v);
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v)) return dateTimeLabel(v.replace(' ', 'T'));
  return v;
}
/** "Today", "Tomorrow" or "20 Dec". */
export function friendlyDay(iso: string, today: string = istDate(0)): string {
  if (iso === today) return 'Today';
  if (iso === addDays(today, 1)) return 'Tomorrow';
  return dayLabel(iso);
}
export const plusDays = addDays;
