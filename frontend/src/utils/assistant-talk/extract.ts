/**
 * Several booking details from one sentence ("5 tonnes of rice from Kochi to Thrissur tomorrow"): what can be read
 * with certainty is returned as answers; places are only ever taken from the user's own saved addresses. Pure, no
 * network: the deterministic reading that works with or without the AI.
 */
import { istDate } from '@/utils/date.utils';
import { pickupDateOk, reportingOk } from '@/utils/assistant-schedule.utils';
import type { AssistantFormField } from '@/types/assistant.types';
import { isBroadcast, isContract, weightOverLimit } from './booking.utils';
import { dateTimeLabel, dayLabel, matchChoice, parseDate, parsePackages, parseTime, parseWeight } from './parse';
import { modeWord } from './phrases';

export interface Extracted {
  /** Answers by key (pickup, drop, material, packageQty, packageUnit, weight, weightUnit, pickupDate, reportingAt, sourcingMode). */
  sets: Record<string, string>;
  /** A place that was named but is not (or not only) one saved address: what was said, by key. */
  unresolved: Record<string, string>;
  /** Things that were said but cannot be used (a past date, too heavy). */
  problems: string[];
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';
const DAY_NAMES = '(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?';
const DATE_RES = [
  new RegExp(`\\b(day after tomorrow|day after|tomorrow|tmrw|today)\\b`, 'i'),
  new RegExp(`\\b(\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:\\s+\\d{4})?)\\b`, 'i'),
  new RegExp(`\\b(${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:\\s+\\d{4})?)\\b`, 'i'),
  /\b(\d{4}-\d{2}-\d{2})\b/,
  /\b(\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?)\b/,
  new RegExp(`\\b((?:next |this |on )?${DAY_NAMES})\\b`, 'i'),
];
const WEIGHT_RE = /(\d[\d,]*(?:\.\d+)?)\s*(tonnes?|tons?|tonn?es?|mt|kgs?|kilos?|kilograms?|lbs?|pounds?|t)\b/i;
const TIME_RE = /\b(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon)\b/i;
const END = String.raw`(?=\s+(?:on|by|at|for|with|using|in|tomorrow|today|next|this|day after|and)\b|[,.;]|\s*$)`;
const GOODS_END = String.raw`(?=\s+(?:from|to|on|by|at|for|with|using|in|tomorrow|today|next|this|day after|and)\b|[,.;]|\s*$)`;
const NOT_GOODS = /^(a|an|the|my|some|one)?\s*(shipment|shipments|truck|trucks|load|loads|booking|bookings|goods|cargo|it|something|stuff|order|consignment)?$/i;

/** True when the sentence reads as a booking with at least one detail in it. */
export function bookingCue(text: string): boolean {
  const t = numberWordsToDigits(text).toLowerCase();
  if (!/\b(book|send|ship|move|transport|carry|need (?:a )?(?:truck|vehicle)|want (?:a )?(?:truck|vehicle))\b/.test(t)) return false;
  return WEIGHT_RE.test(t) || /\bfrom\s+\S+.*\bto\s+\S+/.test(t) || /\bto\s+\S+.*\bfrom\s+\S+/.test(t) || /\b\d+\s+[a-z]+\s+of\b/.test(t);
}


const ONES: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const NUM_WORD = `(?:${[...Object.keys(ONES), ...Object.keys(TENS), 'hundred', 'thousand', 'a', 'and'].join('|')})`;
const NUM_RUN = new RegExp(`\\b(?:a\\s+)?(?:${[...Object.keys(ONES), ...Object.keys(TENS), 'hundred', 'thousand'].join('|')})(?:[\\s-]+${NUM_WORD})*\\b`, 'gi');

/** Value of a run of number words ("twenty five", "a hundred", "two thousand five hundred"), or null when it is not one. */
function wordsValue(run: string): number | null {
  const toks = run.toLowerCase().split(/[\s-]+/).filter((t) => t && t !== 'and');
  let total = 0;
  let cur = 0;
  let seen = false;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t === 'a') {
      if (i !== 0) return null;
      continue;
    }
    seen = true;
    if (t in ONES) cur += ONES[t]!;
    else if (t in TENS) cur += TENS[t]!;
    else if (t === 'hundred') cur = (cur || 1) * 100;
    else if (t === 'thousand') {
      total += (cur || 1) * 1000;
      cur = 0;
    } else return null;
  }
  return seen ? total + cur : null;
}

/** English number words to digits ("five tonnes", "twenty five cartons", "a hundred bags"). A lone "one" is left as a word. */
export function numberWordsToDigits(text: string): string {
  return text.replace(NUM_RUN, (run) => {
    const toks = run.toLowerCase().split(/[\s-]+/).filter((t) => t !== 'and');
    if (toks.length === 1 && toks[0] === 'one') return run;
    if (toks[0] === 'a' && toks.length === 1) return run;
    const v = wordsValue(run);
    return v === null ? run : String(v);
  });
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function extractBooking(text: string, fields: AssistantFormField[], today: string = istDate(0)): Extracted {
  const out: Extracted = { sets: {}, unresolved: {}, problems: [] };
  // A correction of one answer ("change my pickup to Ernakulam") is read by the change rule, not here.
  if (/^\s*(?:please\s+)?(?:change|edit|update|correct|fix|modify)\b/i.test(text)) return out;
  const f = (k: string) => fields.find((x) => x.key === k);
  const opts = (k: string) => f(k)?.options ?? [];
  let w = ` ${numberWordsToDigits(text.replace(/[’`]/g, "'"))} `;
  const take = (m: RegExpExecArray) => {
    w = w.slice(0, m.index) + ' '.repeat(m[0].length) + w.slice(m.index + m[0].length);
  };

  const mode = modeWord(text);
  if (mode) {
    const label = opts('sourcingMode').find(mode === 'Contract' ? isContract : isBroadcast);
    if (label) out.sets.sourcingMode = label;
  }

  const wm = WEIGHT_RE.exec(w);
  if (wm) {
    const parsed = parseWeight(`${wm[1]} ${wm[2]}`, opts('weightUnit'));
    if (parsed && parsed.unit && parsed.weight > 0) {
      const over = weightOverLimit(parsed.weight, parsed.unit);
      if (over) out.problems.push(over);
      else {
        out.sets.weight = String(parsed.weight);
        out.sets.weightUnit = parsed.unit;
      }
      take(wm);
    }
  }

  const units = opts('packageUnit');
  for (const m of w.matchAll(/(\d[\d,]*)\s*(?:x\s*)?([a-z][a-z-]+)/gi)) {
    const p = parsePackages(`${m[1]} ${m[2]}`, units);
    if (p?.unit && p.qty && Number.isInteger(p.qty) && p.qty > 0) {
      out.sets.packageQty = String(p.qty);
      out.sets.packageUnit = p.unit;
      take(m as RegExpExecArray);
      break;
    }
  }

  let day: string | null = null;
  for (const re of DATE_RES) {
    const m = re.exec(w);
    const d = m ? parseDate(m[1]!, today) : null;
    if (m && d) {
      day = d;
      take(m);
      break;
    }
  }
  if (day) {
    if (pickupDateOk(day)) out.sets.pickupDate = day;
    else out.problems.push(day < today ? 'That date has already passed.' : 'Pickup date must be within 60 days.');
  }
  const tm = TIME_RE.exec(w);
  if (tm && day && out.sets.pickupDate) {
    const time = parseTime(tm[1]!);
    if (time && reportingOk(`${day}T${time}`)) {
      out.sets.reportingAt = `${day}T${time}`;
      take(tm);
    }
  }

  // Places: only saved addresses count; a name that is not exactly one of them is handed back to be chosen.
  const place = (key: 'pickup' | 'drop', said: string, other: string | undefined) => {
    const raw = said.trim().replace(/^(?:the|my)\s+/i, '');
    if (!raw) return;
    const choices = opts(key).filter((o) => o !== other).map((o) => ({ label: o, value: o }));
    const m = matchChoice(raw, choices);
    if (m.kind === 'one') out.sets[key] = m.choice.value;
    else out.unresolved[key] = cap(raw);
  };
  const both = new RegExp(String.raw`\bfrom\s+(.+?)\s+to\s+(.+?)${END}`, 'i').exec(w);
  const rev = new RegExp(String.raw`\bto\s+(.+?)\s+from\s+(.+?)${END}`, 'i').exec(w);
  if (both) {
    place('pickup', both[1]!, undefined);
    place('drop', both[2]!, out.sets.pickup);
    take(both);
  } else if (rev) {
    place('pickup', rev[2]!, undefined);
    place('drop', rev[1]!, out.sets.pickup);
    take(rev);
  } else {
    const from = new RegExp(String.raw`\bfrom\s+(.+?)${END}`, 'i').exec(w);
    const to = new RegExp(String.raw`\bto\s+(?!(?:book|send|ship|move|transport|carry|be|do|get|see|make|change|a|an|the|my|know|arrange|create|start)\b)(.+?)${END}`, 'i').exec(w);
    if (from) {
      place('pickup', from[1]!, undefined);
      take(from);
    }
    if (to) place('drop', to[1]!, out.sets.pickup);
  }

  // Goods: "of rice", "carrying cement", "send rice from ...".
  const goods =
    new RegExp(String.raw`\b(?:of|carrying|goods?\s+(?:is|are|=)|material\s+(?:is|=))\s+([a-z][a-z ]{1,40}?)${GOODS_END}`, 'i').exec(w) ??
    /\b(?:send|ship|move|transport|carry)\s+(?:some\s+|my\s+)?([a-z][a-z ]{1,30}?)(?=\s*$|\s+(?:from|to)\b)/i.exec(w);
  if (goods) {
    const g = goods[1]!.trim();
    if (g && !NOT_GOODS.test(g)) {
      const m = matchChoice(g, opts('material').map((o) => ({ label: o, value: o })));
      out.sets.material = m.kind === 'one' ? m.choice.value : cap(g);
    }
  }
  return out;
}

/** The answers read, as words for "Got it: ...". */
export function sayExtracted(sets: Record<string, string>): string {
  const parts: string[] = [];
  if (sets.weight) parts.push(`${sets.weight} ${sets.weightUnit ?? ''}`.trim());
  if (sets.packageQty) parts.push(`${sets.packageQty} ${sets.packageUnit ?? ''}`.trim());
  if (sets.material) parts.push(sets.material);
  if (sets.pickup && sets.drop) parts.push(`${sets.pickup.split(',').pop()!.trim()} to ${sets.drop.split(',').pop()!.trim()}`);
  else if (sets.pickup) parts.push(`pickup ${sets.pickup}`);
  else if (sets.drop) parts.push(`drop ${sets.drop}`);
  if (sets.pickupDate) parts.push(sets.reportingAt ? dateTimeLabel(sets.reportingAt) : dayLabel(sets.pickupDate));
  return parts.join(', ');
}
