/**
 * An answer to the open question (typed or tapped) as the values it sets. Pure: the validation is the booking's own
 * (booking.utils) and, for other forms, today's per-kind rules (flow.formValueOk).
 */
import { istDate } from '@/utils/date.utils';
import { pickupDateOk, reportingOk } from '@/utils/assistant-schedule.utils';
import { contractIds, isBroadcast, isContract, validateBooking, weightOverLimit } from './booking.utils';
import {
  dateTimeLabel,
  friendlyDay,
  matchChoice,
  matchMany,
  parseDate,
  parseDateTime,
  parseNumber,
  parsePackages,
  parseTime,
  parseWeight,
  readable,
  timeLabel,
  weightUnitOf,
  type Choice,
} from './parse';
import { looksLikeQuestion } from './phrases';
import { choicesFor, cityOf } from './questions';
import { FUTURE_ONLY, fieldOf, isBooking, val, type TalkState } from './flow';

export type Parsed =
  | { ok: true; sets: Record<string, string>; label: string; partial?: { date?: string; time?: string }; free?: boolean }
  | { ok: false; kind: 'many'; message: string; choices: Choice[] }
  | { ok: false; kind: 'invalid'; message: string }
  | { ok: false; kind: 'none' };

const none: Parsed = { ok: false, kind: 'none' };
const invalid = (message: string): Parsed => ({ ok: false, kind: 'invalid', message });
const one = (sets: Record<string, string>, label: string): Parsed => ({ ok: true, sets, label });
const oneFree = (sets: Record<string, string>, label: string): Parsed => ({ ok: true, sets, label, free: true });

const SEP = '\u001f';
const MAX_TEXT = 200;

/** Words for a place or option list in "I found 3 places for “pune”". */
const noun = (key: string) => (key === 'pickup' || key === 'drop' ? 'places' : key === 'truckType' ? 'trucks' : key === 'material' ? 'materials' : 'options');

function choose(T: TalkState, key: string, text: string, choices: Choice[], toSets: (c: Choice) => Record<string, string>): Parsed {
  const m = matchChoice(text, choices);
  if (m.kind === 'one') return one(toSets(m.choice), m.choice.label);
  if (m.kind === 'many') return { ok: false, kind: 'many', message: `I found ${m.choices.length} ${noun(key)} for “${text.trim()}”. Which one?`, choices: m.choices };
  return none;
}

/** Text that is plausibly a free answer (not a question to the AI). */
const freeText = (text: string) => text.trim().length > 0 && text.trim().length <= MAX_TEXT && !looksLikeQuestion(text);

export function parseAnswer(T: TalkState, key: string, text: string, tapped: boolean): Parsed {
  const t = text.trim();
  if (!t) return none;
  return isBooking(T) ? parseBooking(T, key, t, tapped) : parseGeneric(T, key, t, tapped);
}

function parseBooking(T: TalkState, key: string, t: string, tapped: boolean): Parsed {
  const f = (k: string) => fieldOf(T, k);
  const units = (k: string) => f(k)?.options ?? [];
  switch (key) {
    case 'sourcingMode': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ sourcingMode: c.value }));
      if (m.ok || m.kind === 'many') return m;
      if (/contract/i.test(t)) return one({ sourcingMode: choicesFor(T, key)[0]!.value }, 'Contract');
      if (/broadcast/i.test(t)) return one({ sourcingMode: choicesFor(T, key)[1]!.value }, 'Broadcast');
      return none;
    }
    case 'pickup':
    case 'drop': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ [key]: c.value }));
      if (m.ok || m.kind === 'many') return m;
      const other = key === 'pickup' ? 'drop' : 'pickup';
      const same = matchChoice(t, (f(key)?.options ?? []).map((o) => ({ label: o, value: o })));
      if (same.kind === 'one' && same.choice.value === val(T, other))
        return invalid(`That is already your ${other}. Pickup and drop need to be different places.`);
      return none;
    }
    case 'truckType': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ truckType: c.value }));
      if (m.ok || m.kind === 'many') return m;
      const all = matchChoice(t, (f('truckType')?.options ?? []).map((o) => ({ label: o, value: o })));
      if (all.kind === 'one') return invalid(`I can't offer ${all.choice.label} on this route right now. Pick one of the trucks I can book.`);
      return none;
    }
    case 'material': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ material: c.value }));
      if (m.ok || m.kind === 'many') return m;
      return freeText(t) ? oneFree({ material: t }, t) : none;
    }
    case 'packageQty': {
      const p = parsePackages(t, units('packageUnit'));
      if (!p) return none;
      if (!Number.isInteger(p.qty) || (p.qty ?? 0) < 1) return invalid('Packages must be a whole number, like 200.');
      const sets: Record<string, string> = { packageQty: String(p.qty) };
      if (p.unit) sets.packageUnit = p.unit;
      else sets.packageUnit = '';
      return one(sets, p.unit ? `${p.qty} ${p.unit}` : String(p.qty));
    }
    case 'packageUnit': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ packageUnit: c.value }));
      if (m.ok || m.kind === 'many') return m;
      const p = parsePackages(`1 ${t}`, units('packageUnit'));
      return p?.unit ? one({ packageUnit: p.unit }, p.unit) : none;
    }
    case 'weight': {
      const w = parseWeight(t, units('weightUnit'));
      if (!w) return none;
      if (w.bad) return invalid('I can take the weight in tonnes, kg or pounds.');
      if (!(w.weight > 0)) return invalid('Weight must be more than zero.');
      const unit = w.unit ?? '';
      if (unit) {
        const over = weightOverLimit(w.weight, unit);
        if (over) return invalid(over);
      }
      return one({ weight: String(w.weight), weightUnit: unit }, unit ? `${w.weight} ${unit}` : String(w.weight));
    }
    case 'weightUnit': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ weightUnit: c.value }));
      let unit = m.ok ? m.sets.weightUnit : weightUnitOf(t, units('weightUnit'));
      if (!unit && !m.ok && m.kind === 'many') return m;
      if (!unit) return none;
      const over = weightOverLimit(Number(val(T, 'weight')), unit);
      if (over) return invalid(over);
      return one({ weightUnit: unit }, unit);
    }
    case 'pickupDate': {
      const dt = parseDateTime(t);
      if (!dt?.date) return dt?.time ? invalid('Tell me the day first. For example, tomorrow.') : none;
      if (!pickupDateOk(dt.date)) return invalid(dt.date < istDate(0) ? 'That date has already passed. Pick today or a later day, up to 60 days ahead.' : 'Pickup date must be today or within 60 days.');
      const sets: Record<string, string> = { pickupDate: dt.date };
      if (dt.time && reportingOk(`${dt.date}T${dt.time}`)) sets.reportingAt = `${dt.date}T${dt.time}`;
      return one(sets, friendlyDay(dt.date));
    }
    case 'reportingAt': {
      if (T.quick) return parseWhen(T, t, tapped);
      const day = val(T, 'pickupDate');
      if (tapped && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t)) return reportingOk(t) ? one({ reportingAt: t }, timeLabel(t.split('T')[1]!)) : invalid('That time has passed. Pick a later time.');
      const dt = parseDateTime(t);
      const time = dt?.time ?? parseTime(t);
      if (!time) return none;
      if (!reportingOk(`${day}T${time}`)) return invalid(`That time has already passed on ${friendlyDay(day).toLowerCase()}. Pick a later time.`);
      return one({ reportingAt: `${day}T${time}` }, timeLabel(time));
    }
    case 'contracts': {
      const lane = T.lane.data?.carriers ?? [];
      const choices: Choice[] = lane.map((c) => ({ label: c.name, value: c.id }));
      if (tapped) {
        // One carrier only: the first id that is on this lane.
        const id = t.split(',').map((x) => x.trim()).find((x) => lane.some((c) => c.id === x));
        return id ? one({ contracts: id }, lane.find((c) => c.id === id)!.name) : none;
      }
      const many = matchMany(t, choices);
      if (many && many.length > 1) return { ok: false, kind: 'many', message: 'A contract enquiry goes to one carrier only. Which one?', choices: many };
      if (many?.length) return one({ contracts: many[0]!.value }, many[0]!.label);
      const m = matchChoice(t, choices);
      if (m.kind === 'many') return { ok: false, kind: 'many', message: `I found ${m.choices.length} carriers for “${t}”. Which one?`, choices: m.choices };
      return none;
    }
    case 'budget': {
      const n = parseNumber(t);
      if (n === null) return none;
      return n > 0 ? one({ budget: String(n) }, `₹${n.toLocaleString('en-IN')}`) : invalid('Budget must be more than zero.');
    }
    case 'bodyType':
    case 'quoteWindow': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ [key]: c.value }));
      return m;
    }
    default: {
      // reference, delivery order number, receiver contact, notes
      if (!f(key)) return none;
      return freeText(t) || tapped ? oneFree({ [key]: t }, t) : none;
    }
  }
}

/** The short booking's one date and time answer: a pickup time, "tomorrow 10 am", or a day first and its time next. */
function parseWhen(T: TalkState, t: string, tapped: boolean): Parsed {
  if (tapped && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t))
    return reportingOk(t) ? one({ pickupDate: t.slice(0, 10), reportingAt: t }, dateTimeLabel(t)) : invalid('That time has already passed. Pick a later time.');
  const dt = parseDateTime(t);
  if (!dt) return none;
  const known = val(T, 'pickupDate');
  const date = dt.date ?? (pickupDateOk(known) ? known : '');
  if (!date) return invalid('Tell me the day too. For example, tomorrow 10 am.');
  if (!pickupDateOk(date)) return invalid(date < istDate(0) ? 'That date has already passed. Pick today or a later day, up to 60 days ahead.' : 'Pickup date must be today or within 60 days.');
  if (!dt.time) return one({ pickupDate: date, reportingAt: '' }, friendlyDay(date));
  const at = `${date}T${dt.time}`;
  if (!reportingOk(at)) return invalid(`That time has already passed on ${friendlyDay(date).toLowerCase()}. Pick a later time.`);
  return one({ pickupDate: date, reportingAt: at }, dateTimeLabel(at));
}

/** The AI's and the carrier's forms: each field by its kind. */
function parseGeneric(T: TalkState, key: string, t: string, tapped: boolean): Parsed {
  const f = fieldOf(T, key);
  if (!f) return none;
  if (key === 'ewayBill') {
    // 12 digits (spaces allowed); anything else is asked again, the chip "No e-way bill" skips it.
    const digits = t.replace(/[\s-]/g, '');
    return /^\d{12}$/.test(digits) ? one({ ewayBill: digits }, digits.replace(/(\d{4})(?=\d)/g, '$1 ')) : invalid('An e-way bill number has 12 digits. Type it again, or tap No e-way bill.');
  }
  const codes = T.form.guideAction?.codes?.[key];
  switch (f.kind) {
    case 'choice': {
      const m = choose(T, key, t, choicesFor(T, key), (c) => ({ [key]: c.value }));
      if (m.ok || m.kind === 'many') return m;
      if (codes) return invalid('Please pick one of these.');
      return freeText(t) || tapped ? oneFree({ [key]: t }, t) : none;
    }
    case 'multi': {
      const choices = choicesFor(T, key);
      if (tapped) {
        const picked = t.split(SEP).map((x) => x.trim()).filter(Boolean);
        return picked.length ? one({ [key]: picked.join(', ') }, picked.join(', ')) : none;
      }
      const many = matchMany(t, choices);
      if (many?.length) return one({ [key]: many.map((c) => c.value).join(', ') }, many.map((c) => c.label).join(', '));
      const m = matchChoice(t, choices);
      return m.kind === 'many' ? { ok: false, kind: 'many', message: `I found ${m.choices.length} options for “${t}”. Which one?`, choices: m.choices } : none;
    }
    case 'date': {
      const d = parseDate(t);
      if (!d) return none;
      if (FUTURE_ONLY.has(key) && !pickupDateOk(d)) return invalid('That date must be today or within the next 60 days.');
      return one({ [key]: d }, friendlyDay(d));
    }
    case 'datetime': {
      const part = T.partial[key] ?? {};
      const dt = parseDateTime(t);
      if (!dt) return none;
      const date = dt.date ?? part.date;
      const time = dt.time ?? part.time;
      if (date && time) {
        const v = `${date}T${time}`;
        if (FUTURE_ONLY.has(key) && !reportingOk(v)) return invalid('That time has already passed. Pick a later time.');
        return one({ [key]: v }, readable(v));
      }
      return { ok: true, sets: {}, label: t, partial: { date, time } };
    }
    case 'number': {
      const n = parseNumber(t);
      if (n === null) return none;
      if (f.required ? !(n > 0) : n < 0) return invalid(f.required ? 'Please give a number above zero.' : 'Please give a number, zero or more.');
      return one({ [key]: String(n) }, String(n));
    }
    default:
      return freeText(t) || tapped ? oneFree({ [key]: t }, t) : none;
  }
}

/** The booking's rules say a stored value is not allowed any more (a date that passed): the words to say. */
export function problemWith(T: TalkState, key: string): string | undefined {
  if (!isBooking(T)) return undefined;
  return validateBooking(T.values, T.form.fields, [key])[key];
}

export const placeName = cityOf;
export { contractIds, isBroadcast, isContract };
