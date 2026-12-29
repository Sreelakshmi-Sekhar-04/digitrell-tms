/**
 * Booking details the chat has to get right the way the booking page does: the weight unit (t, kg, lb) and how
 * to find a carrier (Contract or Broadcast). Pure helpers plus the lane lookup the page uses (laneInfo).
 * Mirrors frontend/src/constants/booking.constants.ts and utils/booking.utils.ts; keep both in step.
 */
import { prisma } from '../../lib/prisma';
import { PACKAGE_UNITS } from '../../constants/master.constants';
import { inr } from '../../utils/format.utils';
import { laneInfo } from '../trips/booking.service';
import { MAX_WEIGHT_TONNES } from '../trips/booking.validation';
import type { ContractOption } from '../tender/sourcing.service';
import type { Address } from '@prisma/client';
import { matchAddress, norm, str, where } from './tools/booking.tools';
import { routeFromUserText } from './assistant.route';
import { resolveSource, type FormField, type FormView } from './assistant.forms';
import type { ActionSelect, SummaryLine, ToolContext } from './assistant.types';

export type WeightUnit = 't' | 'kg' | 'lb';
export const WEIGHT_UNITS: { value: WeightUnit; label: string; tonnes: number }[] = [
  { value: 't', label: 'tonnes', tonnes: 1 },
  { value: 'kg', label: 'kg', tonnes: 0.001 },
  { value: 'lb', label: 'pounds', tonnes: 0.00045359237 },
];
export const unitOf = (u: WeightUnit) => WEIGHT_UNITS.find((x) => x.value === u)!;

/** "t", "tonnes", "kg", "kilos", "pounds" and so on to the unit code; undefined when it is not one. */
export function parseUnit(raw: unknown): WeightUnit | undefined {
  const s = str(raw).toLowerCase();
  if (/^(t|mt|tons?|tonnes?)$/.test(s)) return 't';
  if (/^(kgs?|kilos?|kilograms?)$/.test(s)) return 'kg';
  if (/^(lbs?|pounds?)$/.test(s)) return 'lb';
  return undefined;
}

/** A weight unit word in any of the user's messages (Latin or Indian scripts): proof the model did not assume one. */
const UNIT_SAID =
  /\b(?:tonnes?|tons?|mt|kgs?|kilos?|kilograms?|lbs?|pounds?)\b|\d\s*t\b|टन|किलो|किग्रा|पाउंड|டன்|கிலோ|ടൺ|കിലോ|టన్ను|టన్|కిలో|ಟನ್|ಕಿಲೋ|টন|কেজি|કિલો|ટન|ਟਨ|ਕਿਲੋ/i;
export const unitSaid = (userText: string) => UNIT_SAID.test(userText);

/** Typed weight in any unit to tonnes, to the kg (as the booking API expects). */
export const toTonnes = (n: number, unit: WeightUnit) => Math.round(n * unitOf(unit).tonnes * 1000) / 1000;

/** The page's message for a weight that is zero or over the limit, in the user's own unit; '' when fine. */
export function weightProblem(n: number, unit: WeightUnit): string {
  const t = toTonnes(n, unit);
  if (t > 0 && t <= MAX_WEIGHT_TONNES) return '';
  const u = unitOf(unit);
  return `Weight must be more than 0 and at most ${Math.floor(MAX_WEIGHT_TONNES / u.tonnes).toLocaleString('en-IN')} ${u.label}.`;
}

/** "5,000 kg (5 t)", or "14 t" when given in tonnes. */
export function weightLine(n: number, unit: WeightUnit): string {
  if (unit === 't') return `${n.toLocaleString('en-IN')} t`;
  const t = toTonnes(n, unit).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  return `${n.toLocaleString('en-IN')} ${unitOf(unit).label} (${t} t)`;
}

// ---------- how to find a carrier ----------

export type Mode = 'CONTRACT' | 'BROADCAST';
export const MODE_LABEL: Record<Mode, string> = {
  CONTRACT: 'Contract - one carrier at its contract rate',
  BROADCAST: 'Broadcast - carriers quote, you award',
};
export const MODE_FORM_LABEL = 'How to find a carrier';
export const MODE_WORDS = { CONTRACT: /contract/i, BROADCAST: /broadcast|quotes?\b/i };

export function parseMode(raw: unknown): Mode | undefined {
  const s = str(raw);
  if (MODE_WORDS.CONTRACT.test(s)) return 'CONTRACT';
  if (MODE_WORDS.BROADCAST.test(s)) return 'BROADCAST';
  return undefined;
}

/** The quote windows the booking page offers (hours); the default is the company policy's. */
export const QUOTE_WINDOWS = [2, 4, 8, 12, 24, 48];
export const windowLabel = (h: number) => `${h} hours`;
export const parseWindow = (raw: unknown): number | undefined => {
  const n = Number(str(raw).replace(/[^\d]/g, ''));
  return QUOTE_WINDOWS.includes(n) ? n : undefined;
};

/** Why a route, truck and date cannot be offered to anyone. */
export const noCarrierMessage = (route: string) =>
  `I couldn't find a carrier for ${route}: none on contract and no trucks to broadcast to. Try a different route, truck type or date.`;

export type Lane = Awaited<ReturnType<typeof laneInfo>>;

/** Only what exists for this lane, truck and date: Contract needs a contract carrier, Broadcast needs trucks to ask. */
export function availableModes(lane: Lane): Mode[] {
  return [...(lane.contract.carriers.length ? (['CONTRACT'] as const) : []), ...(lane.broadcast.count ? (['BROADCAST'] as const) : [])];
}

/** Carriers the user named ("All", "cheapest", or names in any list form); undefined when none match. */
export function matchCarriers(raw: unknown, list: ContractOption[]): ContractOption[] | undefined {
  const t = (Array.isArray(raw) ? raw.join(', ') : str(raw)).toLowerCase();
  if (!t) return undefined;
  // The form's own option labels ("ABC Logistics — ₹X"): by name, whatever the rate, so a ticked carrier is kept when its
  // rate changed meanwhile (the card shows the new one) and "All India Movers — ₹X" is never read as "all".
  if (t.includes(' — ₹')) {
    const ticked = namedIn(t, list, (c) => `${c.name} — `);
    return ticked.length ? ticked : undefined;
  }
  if (/\ball\b/.test(t)) return list;
  if (/cheapest|lowest/.test(t)) return list.slice(0, 1);
  const hit = namedIn(t, list, (c) => c.name);
  return hit.length ? hit : undefined;
}

/** The carriers whose key appears in the text, longest key first and each stretch of text used once ("ABC" never matches inside "ABC Logistics"). */
function namedIn(text: string, list: ContractOption[], keyOf: (c: ContractOption) => string): ContractOption[] {
  const keyed = list.map((c) => ({ c, key: keyOf(c).toLowerCase() })).filter((x) => x.key);
  keyed.sort((a, b) => b.key.length - a.key.length);
  const found = new Set<ContractOption>();
  let rest = text;
  for (const { c, key } of keyed)
    if (rest.includes(key)) {
      found.add(c);
      rest = rest.split(key).join('\u0000');
    }
  return list.filter((c) => found.has(c));
}

/** One carrier as the multi-select submits it: name and contract rate. */
export const carrierOption = (c: { name: string; rate: number }) => `${c.name} — ${inr(c.rate)}`;

/** Carrier options as the multi-select shows them: "All carriers" (select all), then name and contract rate, cheapest first. */
export const carrierOptions = (list: ContractOption[]) => ['All carriers', ...list.map(carrierOption)];

export const contractText = (offered: { name: string; rate: number }[], hours: number) =>
  `Contract — ${offered.map((c) => `${c.name} ${inr(c.rate)}`).join(', ')}; answer within ${hours} h`;
export const broadcastText = (hours: number) => `Broadcast — quotes for ${hours} h`;

/** True when the user typed or said the mode themselves (not only picked it in the form): then carriers default to all. */
export function modeSaid(userText: string | undefined): boolean {
  if (userText === undefined) return true;
  // The form's own answer ("How to find a carrier: Contract - one carrier at its contract rate") is not the user saying it; line breaks may be flattened.
  let own = userText.replace(new RegExp(MODE_FORM_LABEL + ':', 'gi'), '');
  for (const label of Object.values(MODE_LABEL)) own = own.split(label).join('');
  return MODE_WORDS.CONTRACT.test(own) || /broadcast/i.test(own);
}

/**
 * A booking form the model asked for: when pickup, drop, truck type and date are prefilled, offer only the modes this
 * lane has. Otherwise both stay and prepare_booking checks again.
 */
export async function narrowSourcing(ctx: ToolContext, form: FormView): Promise<void> {
  const mode = form.fields.find((f) => f.key === 'sourcingMode');
  if (!mode || mode.kind !== 'choice') return;
  const val = (k: string) => {
    const v = form.fields.find((f) => f.key === k)?.value;
    return typeof v === 'string' ? v : '';
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val('pickupDate')) || !val('pickup') || !val('drop') || !val('truckType')) return;
  const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const pickup = matchAddress(rows.filter((a) => a.kind !== 'DROP'), val('pickup')).address;
  const drop = matchAddress(rows.filter((a) => a.kind !== 'PICKUP'), val('drop')).address;
  if (!pickup || !drop) return;
  const lane = await laneInfo(ctx.companyId, {
    pickupAddressId: pickup.id,
    dropAddressId: drop.id,
    truckType: val('truckType'),
    pickupDate: val('pickupDate'),
  });
  if (!lane.ready) return;
  const modes = availableModes(lane);
  if (!modes.length) return;
  mode.options = modes.map((m) => MODE_LABEL[m]);
  if (typeof mode.value === 'string' && !mode.options.includes(mode.value)) delete mode.value;
}

/** The unit and carrier-search words the user wrote (Latin text), as the form's option labels; undefined when none. */
function said(userText: string | undefined) {
  const own = (userText ?? '').split(MODE_LABEL.CONTRACT).join('').split(MODE_LABEL.BROADCAST).join('');
  const u = own.match(/\b(tonnes?|tons?|kgs?|kilos?|kilograms?|lbs?|pounds?)\b|\d\s*(t)\b/i);
  const unit = parseUnit(u?.[1] ?? u?.[2]);
  return { unit: unit ? unitOf(unit).label : undefined, mode: parseMode(own.match(/\b(contract|broadcast)\b/i)?.[1]) };
}

/**
 * A booking form the model built: the weight unit and carrier search are always asked, even when the model left them
 * out. A unit or mode the user wrote is prefilled; a bare number never is. Then only the possible modes are offered.
 */
export async function completeBookingForm(ctx: ToolContext, form: FormView): Promise<void> {
  const at = (k: string) => form.fields.findIndex((f) => f.key === k);
  // Pickup date and time: the next few slots to pick from, unless the user already gave a specific time (kept as is).
  // Done before the full-form check: the model often asks for the pickup time alone.
  const pa = form.fields[at('pickupAt')];
  if (pa) {
    const slots = nextPickupSlots();
    const hit = typeof pa.value === 'string' ? slots.find((s) => s.iso === pa.value) : undefined;
    if (pa.value === undefined || hit) {
      pa.kind = 'choice';
      pa.options = slots.map((s) => s.label);
      if (hit) pa.value = hit.label;
    }
  }
  // Any form that asks for the weight, material or pickup time is a booking form, even when the route is not in it.
  if (at('weight') < 0 && at('material') < 0 && at('pickupAt') < 0) return;
  await ensureRouteFields(ctx, form);
  const heard = said(ctx.userText);
  // The weight unit sits beside the weight, tonnes unless the user said otherwise. The truck, packages, Contract or
  // Broadcast and the carriers are never asked: the server fills them in and shows them on the card.
  const unit: FormField = { key: 'weightUnit', label: 'Weight unit', kind: 'choice', options: WEIGHT_UNITS.map((u) => u.label), required: true };
  if (at('weightUnit') < 0) form.fields.splice(at('weight') + 1, 0, unit);
  const wu = form.fields[at('weightUnit')];
  if (wu.value === undefined) wu.value = heard.unit ?? unitOf('t').label;
  for (const key of ['truckType', 'packageQty', 'packageUnit', 'sourcingMode', 'carriers', 'quoteWindow', 'reportingAt']) {
    const i = at(key);
    if (i >= 0) form.fields.splice(i, 1);
  }
  // Pickup time goes last: tapping a slot is the final answer, and the form sends itself (no Continue click).
  const p = at('pickupAt');
  if (p >= 0 && p < form.fields.length - 1) form.fields.push(...form.fields.splice(p, 1));
}

// ---------- pickup slots ----------

/** The hours (India time, 24 h) a pickup can be booked for through the chat form. Change here to change the slots. */
export const PICKUP_SLOT_HOURS = [9, 12, 15, 18];
export const PICKUP_SLOT_COUNT = 5;
/** A slot counts only if it starts at least this long from now. */
const PICKUP_SLOT_LEAD_MS = 60 * 60_000;
const IST_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const two = (n: number) => String(n).padStart(2, '0');

export interface PickupSlot {
  /** YYYY-MM-DDTHH:mm, India time. */
  iso: string;
  /** What the user sees and the form sends back, for example "Tomorrow, 17 Dec · 9:00 am". */
  label: string;
}

/** The next PICKUP_SLOT_COUNT slots from `now`, in India time. */
export function nextPickupSlots(now: number = Date.now()): PickupSlot[] {
  const ist = new Date(now + IST_MS);
  const slots: PickupSlot[] = [];
  for (let day = 0; slots.length < PICKUP_SLOT_COUNT && day < 10; day++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + day));
    for (const h of PICKUP_SLOT_HOURS) {
      if (slots.length === PICKUP_SLOT_COUNT) break;
      if (d.getTime() + h * 3600_000 < ist.getTime() + PICKUP_SLOT_LEAD_MS) continue;
      const when = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : DAYS[d.getUTCDay()];
      const clock = `${h % 12 || 12}:00 ${h < 12 ? 'am' : 'pm'}`;
      slots.push({
        iso: `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}T${two(h)}:00`,
        label: `${when}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} · ${clock}`,
      });
    }
  }
  return slots;
}

/** A slot label the form sent back ("Fri, 18 Dec · 9:00 am") to YYYY-MM-DDTHH:mm; undefined when it is not one. Never left to the model. */
export function parsePickupSlot(text: string, now: number = Date.now()): string | undefined {
  const m = text.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s*[·,.\-]?\s*(\d{1,2}):(\d{2})\s*(am|pm)/i);
  if (!m) return undefined;
  const month = MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase());
  if (month < 0) return undefined;
  const ist = new Date(now + IST_MS);
  let year = ist.getUTCFullYear();
  // A label for early January seen in December belongs to next year.
  if (month < ist.getUTCMonth() - 6) year += 1;
  const h = (Number(m[3]) % 12) + (m[5].toLowerCase() === 'pm' ? 12 : 0);
  return `${year}-${two(month + 1)}-${two(Number(m[1]))}T${two(h)}:${m[4]}`;
}
/**
 * A booking form the model built without the pickup and drop (the user already said them): resolve both from what the user
 * wrote against the company's active saved addresses and put them at the top, prefilled; if they do not resolve, put them
 * in unfilled so the user picks.
 */
async function ensureRouteFields(ctx: ToolContext, form: FormView): Promise<void> {
  const has = (k: string) => form.fields.find((f) => f.key === k);
  const empty = (f?: FormField) => !f || f.value === undefined || f.value === '';
  if (!empty(has('pickup')) && !empty(has('drop'))) return;
  const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const route = routeFromUserText(ctx.lastUserText, ctx.userText, rows);
  // A side the model already gave (and that matched an option) is never overridden; an empty one is filled from the user's words.
  const kept = (k: string) => (empty(has(k)) ? undefined : String(has(k)!.value));
  if (route.drop && kept('pickup') === where(route.drop)) route.drop = undefined;
  if (route.pickup && kept('drop') === where(route.pickup)) route.pickup = undefined;
  for (const [k, a] of [['pickup', route.pickup], ['drop', route.drop]] as const) {
    const f = has(k);
    if (!f || !empty(f) || !a) continue;
    const value = where(a);
    if (f.options && !f.options.includes(value)) f.options.unshift(value);
    f.value = value;
  }
  const field = async (key: 'pickup' | 'drop', label: string, source: string, a?: Address): Promise<FormField> => {
    const options = (await resolveSource(ctx, source)) ?? [];
    const value = a ? where(a) : undefined;
    if (value && !options.includes(value)) options.unshift(value);
    return { key, label, kind: 'choice', options, required: true, ...(value ? { value } : {}) };
  };
  const add: FormField[] = [];
  if (!has('pickup')) add.push(await field('pickup', 'Pickup', 'pickupAddress', route.pickup));
  if (!has('drop')) add.push(await field('drop', 'Drop', 'dropAddress', route.drop));
  form.fields.unshift(...add);
}
/** Package unit by what the material is (used only when the company has never booked it before). */
const UNIT_WORDS: [RegExp, (typeof PACKAGE_UNITS)[number]][] = [
  [/rice|wheat|atta|flour|sugar|cement|fertili[sz]er|grain|dal|pulses|salt|seed/i, 'Bags'],
  [/oil|chemical|lubricant|paint|solvent/i, 'Drums'],
  [/steel coil|wire coil|coil/i, 'Coils'],
  [/paper|film|fabric|textile/i, 'Rolls'],
  [/biscuit|snack|noodle|soap|packaged|fmcg|tea|coffee/i, 'Cartons'],
  [/pallet/i, 'Pallets'],
];

/**
 * Packages the user did not give: the unit and count of this company's latest booking of the same material (count scaled
 * to the new weight), else a unit guessed from the material and a count of 1 (known: false).
 */
export async function suggestPackages(companyId: string, material: string, weightKg: number) {
  const last = await prisma.tripMaterial.findFirst({
    where: { name: { equals: material, mode: 'insensitive' }, trip: { shipperId: companyId } },
    orderBy: { createdAt: 'desc' },
    include: { trip: { select: { weightKg: true } } },
  });
  if (last && (PACKAGE_UNITS as readonly string[]).includes(last.packageUnit)) {
    const was = last.trip.weightKg ? Number(last.trip.weightKg) : 0;
    const qty = was > 0 ? Math.max(1, Math.round((last.packageQty * weightKg) / was)) : last.packageQty;
    return { qty, unit: last.packageUnit, known: true };
  }
  const unit = UNIT_WORDS.find(([re]) => re.test(material))?.[1] ?? 'Pieces';
  return { qty: 1, unit: unit as string, known: false };
}


/** Open booking form in the last assistant message ("[form asked: ...]" naming a booking question): its note, else undefined. */
export function openBookingNote(content: string | undefined): string | undefined {
  const m = (content ?? '').match(/\[form asked: ([^;\]]*); already known: ([^\]]*)\]/);
  return m && /Pickup|Drop|Material|Weight/.test(m[1]) ? m[0] : undefined;
}

/**
 * The standard booking form (the five questions) built by the server when the model would not: what the form note says is
 * known, plus the route found in the user's words. Handed to request_details, so it is completed and auto-prepared as usual.
 */
export function fallbackBookingArgs(note: string, rows: Address[], lastText: string | undefined, allText: string | undefined) {
  const known: Record<string, string> = {};
  const tail = note.match(/already known: ([^\]]*)\]/)?.[1] ?? '';
  for (const part of tail.split('; ')) {
    const i = part.indexOf('=');
    if (i > 0) known[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  const route = routeFromUserText(lastText, allText, rows);
  const pickup = known['Pickup'] || (route.pickup ? where(route.pickup) : undefined);
  const drop = known['Drop'] || (route.drop && where(route.drop) !== pickup ? where(route.drop) : undefined);
  const at = known['Pickup date and time'];
  const iso = at ? (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at) ? at : parsePickupSlot(at)) : undefined;
  const weight = Number(known['Weight']);
  const v = <T,>(x: T | undefined) => (x !== undefined && x !== '' ? { value: x } : {});
  return {
    title: 'Booking details',
    fields: [
      { key: 'pickup', label: 'Pickup', kind: 'choice', source: 'pickupAddress', ...v(pickup) },
      { key: 'drop', label: 'Drop', kind: 'choice', source: 'dropAddress', ...v(drop) },
      { key: 'material', label: 'Material', kind: 'choice', source: 'material', ...v(known['Material']) },
      { key: 'pickupAt', label: 'Pickup date and time', kind: 'datetime', ...v(iso) },
      { key: 'weight', label: 'Weight', kind: 'number', ...(weight > 0 ? { value: weight } : {}) },
      { key: 'weightUnit', label: 'Weight unit', kind: 'choice', source: 'weightUnit', value: known['Weight unit'] || 'tonnes' },
    ],
  };
}

// ---------- the short message that comes with a booking card ----------


/** "2026-12-19 09:00" (India time, as the card has it) to "Sat, 19 Dec, 9:00 am"; the input as it is when it is not one. */
function whenLabel(text: string): string {
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return text;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (!m[4]) return day;
  const h = Number(m[4]);
  return `${day}, ${h % 12 || 12}:${m[5]} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * The message that comes with a booking card: two or three short lines, the main facts in bold (the chat draws **text**
 * bold). Built from the card itself, so it never says more than the card or anything the card leaves out.
 */
export function bookingLead(card: { lines: SummaryLine[]; select?: ActionSelect }): string {
  const get = (label: string) => card.lines.find((l) => l.label === label)?.value ?? '';
  const place = (v: string) => v.split(',')[0]!.trim();
  const when = whenLabel(get('Reporting at') || get('Pickup date'));
  const what = [get('Material'), get('Weight')].filter(Boolean).join(', ');
  const asked = (card.select?.options ?? []).filter((o) => o.selected);
  const broadcast = /^Broadcast/.test(get('Carrier search'));
  const free = card.select?.free;
  const that = free ? ` with a free ${free.truck ?? 'truck'} that day` : '';
  const shown = card.select?.options.length ?? 0;
  const names = (xs: string[]) => xs.join(' and ');
  // The sentence follows the list under the card: how many are asked, how many can be chosen from, and who is left out and why.
  const choose = !broadcast && shown > asked.length ? ` ${shown} carriers are free that day: choose one below.` : '';
  const out = free?.leftOut
    ? free.leftOutNames?.length
      ? ` Left out, no free truck or driver that day: ${names(free.leftOutNames)}.`
      : ` ${free.leftOut} usual ${free.leftOut === 1 ? 'carrier has' : 'carriers have'} no free truck or driver that day.`
    : '';
  const full = free?.fullNames?.length ? ` Left out, monthly or lane limit used up: ${names(free.fullNames)}.` : '';
  const who = asked.length
    ? `I'll ask **${asked.length} ${asked.length === 1 ? 'carrier' : 'carriers'}**${that}${broadcast ? ' for quotes' : ' at contract rates'}.${choose}${out}${full}`
    : '';
  const warned = asked.filter((o) => o.warn);
  const heads = warned.length
    ? `\nHeads up: **${warned.map((o) => o.name).join(', ')}** ${warned.length === 1 ? 'has' : 'have'} a warning below; untick if you like.`
    : '';
  return `**${what}** from **${place(get('Pickup'))}** to **${place(get('Drop'))}**, **${when}**.\n${who} Tap **Confirm booking** when ready.${heads}`.replace('\n ', '\n');
}
