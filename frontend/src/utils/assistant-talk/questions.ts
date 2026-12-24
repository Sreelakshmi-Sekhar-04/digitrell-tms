/**
 * The words and choices of each question: the question, what it says when the user does not know, and the choices
 * (as one ordered list; the chat shows two and puts the rest behind More options). Pure: state in, message out.
 */
import { REPORTING_TIMES, MAX_DAYS_AHEAD, quickDates, timePassed, pickupDateOk, reportingOk } from '@/utils/assistant-schedule.utils';
import { istDate, istDayOf, nowIstLocal } from '@/utils/date.utils';
import { onDay } from '@/utils/availability-text.utils';
import { rupees } from '@/utils/format.utils';
import { suggestTrucks, suggestedFleetText, type SuggestedTruck } from '@/utils/booking-trucks.utils';
import type { AssistantFormField, GuideBlock, GuideChip, GuideIntent } from '@/types/assistant.types';
import { contractIds, isBroadcast, isContract } from './booking.utils';
import type { Choice } from './parse';
import { friendlyDay, parseNumber, plusDays, timeLabel, dayLabel, readable } from './parse';
import { fieldOf, isBooking, isOptional, optionalKeys, val, type RecentShipment, type TalkState } from './flow';
import { nextPickup, pickupWords } from '@/utils/booking-suggest.utils';

/** One message to say: its text and what it offers. */
export interface Asked {
  text: string;
  chips: GuideChip[];
  multi?: GuideBlock['multi'];
  picker?: GuideBlock['picker'];
  /** How many choices show before More options (default 2). */
  visible?: number;
  /** A small form that saves a new address. */
  newAddress?: GuideBlock['newAddress'];
}

export const MENU_CHIP: GuideChip = { kind: 'nav', label: 'Main menu', value: 'Main menu', intent: { kind: 'menu' } };

export const answerChip = (T: TalkState, key: string, label: string, value: string = label, x: Partial<GuideChip> = {}): GuideChip => ({
  kind: 'option',
  label,
  value: label,
  intent: { kind: 'answer', talk: T.id, key, value },
  ...x,
});
export const actChip = (T: TalkState, label: string, act: string, arg?: string, x: Partial<GuideChip> = {}): GuideChip => ({
  kind: 'option',
  label,
  value: label,
  intent: { kind: 'act', talk: T.id, act, ...(arg !== undefined ? { arg } : {}) } as GuideIntent,
  ...x,
});
export const skipChip = (T: TalkState, key: string): GuideChip => ({
  kind: 'option',
  label: key === 'ewayBill' ? 'No e-way bill' : 'Skip for now',
  value: key === 'ewayBill' ? 'No e-way bill' : 'Skip for now',
  intent: { kind: 'skip', talk: T.id, key },
});
export const resumeChip = (T: TalkState, label: string): GuideChip => ({
  kind: 'option',
  label,
  value: label,
  intent: { kind: 'resume', talk: T.id },
});

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const cityOf = (place: string) => place.split(',').pop()!.trim() || place;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- choices of one question ----------

/** The answers a choice question accepts, as label/value pairs. */
export function choicesFor(T: TalkState, key: string): Choice[] {
  const f = fieldOf(T, key);
  if (isBooking(T)) {
    if (key === 'sourcingMode') {
      const o = f?.options ?? [];
      return [
        { label: 'Contract', value: o.find(isContract) ?? 'Contract' },
        { label: 'Broadcast', value: o.find(isBroadcast) ?? 'Broadcast' },
      ];
    }
    // The short booking never suggests a truck: a typed one is matched against the master list.
    if (key === 'truckType' && T.quick) return (f?.options ?? []).map((o) => ({ label: o, value: o }));
    if (key === 'truckType') return (T.help ? helpTrucks(T) : suggestedTrucks(T)).map((t) => ({ label: t.truckType, value: t.truckType, hint: truckHint(T, t), sub: truckSub(T, t) }));
    if (key === 'drop') return (f?.options ?? []).filter((o) => o !== val(T, 'pickup')).map((o) => ({ label: o, value: o }));
    if (key === 'pickup') return (f?.options ?? []).filter((o) => o !== val(T, 'drop')).map((o) => ({ label: o, value: o }));
  }
  const hints = f?.optionHints ?? {};
  return (f?.options ?? []).map((o) => ({ label: o, value: o, ...(hints[o] ? { hint: hints[o] } : {}) }));
}

/** The trucks the route offers, as the booking page suggests them (the server's route availability). */
export const suggestedTrucks = (T: TalkState): SuggestedTruck[] => suggestTrucks(T.av.data);

/** Help me choose: the trucks the server marks as matching the weight, smallest capacity first (all of them when none match). */
function matchingTrucks(T: TalkState): SuggestedTruck[] {
  const all = suggestedTrucks(T);
  const d = T.av.data;
  if (!d) return [];
  const rows = d.mode === 'CONTRACT' ? [...d.carriers, ...d.otherContracts] : d.carriers;
  const types = new Set(rows.flatMap((c) => c.trucks.filter((t) => t.matches).map((t) => t.truckType)));
  return all.filter((t) => types.has(t.truckType));
}
export function helpTrucks(T: TalkState): SuggestedTruck[] {
  const all = suggestedTrucks(T);
  const hit = matchingTrucks(T);
  const low = (t: SuggestedTruck) => Number(/(\d+(?:\.\d+)?)/.exec(t.capacity ?? '')?.[1] ?? Number.MAX_SAFE_INTEGER);
  return (hit.length ? hit : all).sort((a, b) => low(a) - low(b));
}

const when = (T: TalkState) => (T.av.data ? onDay(T.av.data) : 'today');

/** "3 free today", "None free today", or the carrier confirms. Never says a truck is free when it is not known. */
function truckHint(T: TalkState, t: SuggestedTruck): string {
  const w = when(T);
  if (t.fleet === 'FREE') return `${t.freeTrucks} free ${w}`;
  if (t.fleet === 'UNKNOWN') return 'Carrier confirms';
  return `None free ${w}`;
}
function truckSub(T: TalkState, t: SuggestedTruck): string {
  const parts = [t.capacity, plural(t.carriers, 'carrier'), suggestedFleetText(t, when(T))];
  if (isContract(val(T, 'sourcingMode')) && t.rateFrom !== null) parts.push(`from ${rupees(t.rateFrom)}`);
  return parts.filter(Boolean).join(' · ');
}

const toChips = (T: TalkState, key: string, list: Choice[], x: Partial<GuideChip> = {}): GuideChip[] =>
  list.map((c) => answerChip(T, key, c.label, c.value, { hint: c.hint, sub: c.sub, suggested: c.suggested, ...x }));


/** A question's choices: `shown` of them show before More options. Anything else is typed in the composer. */
export function shown(chips: GuideChip[], n = 3): Pick<Asked, 'chips' | 'visible'> {
  return { chips, visible: Math.min(n, chips.length) };
}

/** Saved places, the user's recent ones first. */
export function placeChips(T: TalkState, key: 'pickup' | 'drop', link = true): GuideChip[] {
  const f = fieldOf(T, key);
  const all = choicesFor(T, key);
  const recent = (f?.recentOptions ?? []).filter((o) => all.some((c) => c.value === o));
  const ordered = [...recent.map((o) => all.find((c) => c.value === o)!), ...all.filter((c) => !recent.includes(c.value))];
  return [
    ...toChips(T, key, ordered),
    ...(link ? [{ kind: 'link', label: 'Add an address', value: 'Add an address', href: '/masters?tab=addresses' } as GuideChip] : []),
  ];
}

/** Packages count: a few round numbers (an input helper, not data). */
const QUICK_QTY = ['10', '50', '100', '200', '500', '1000'];

/** Weights from the truck's capacity in master data ("15–18 T"): its two ends. */
export function capacityOf(T: TalkState): string | null {
  const truck = val(T, 'truckType');
  if (!truck) return null;
  return fieldOf(T, 'truckType')?.optionHints?.[truck] ?? suggestedTrucks(T).find((t) => t.truckType === truck)?.capacity ?? null;
}
function capacityFigures(T: TalkState): string[] {
  const cap = capacityOf(T);
  if (!cap) return [];
  const nums = [...cap.matchAll(/(\d+(?:\.\d+)?)/g)].map((m) => m[1]!);
  const t = /\bT\b|ton/i.test(cap);
  const unit = t ? 'tonnes' : /kg/i.test(cap) ? 'kg' : 'tonnes';
  return [...new Set(nums)].slice(0, 2).map((n) => `${n} ${unit}`);
}

/** Times of the pickup day still ahead. */
function timesAhead(day: string): string[] {
  return REPORTING_TIMES.filter((t) => !timePassed(day, t));
}

// ---------- the questions ----------

const GENERIC_UNIT: Record<string, string> = { '₹': ' in rupees' };

/** How the chat asks a field of any form: its own `question`, else worded from the label. */
export function naturalQuestion(f: AssistantFormField): string {
  if (f.question) return f.question;
  const l = f.label.replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const low = lower(l);
  if (/^(how|what|which|when|where|who)\b/i.test(l)) return l.replace(/\??$/, '?');
  switch (f.kind) {
    case 'choice':
      return `Which ${low} would you like?`;
    case 'multi':
      return `Which ${low} should I use? You can choose more than one.`;
    case 'date':
      return `What date for the ${low}?`;
    case 'datetime':
      return `When is the ${low}? For example, tomorrow 10 am.`;
    case 'number':
      return `What is the ${low}${f.unit ? (GENERIC_UNIT[f.unit] ?? ` in ${f.unit}`) : ''}?`;
    default:
      return `What is the ${low}?`;
  }
}

/** The reply for a question: what it says, and what it offers. `lead` is said first (an acknowledgement, a note). */
export function ask(T: TalkState, key: string, lead = ''): Asked {
  const a = build(T, key);
  const text = [lead.trim(), a.text].filter(Boolean).join(' ');
  return { ...a, text };
}

function build(T: TalkState, key: string): Asked {
  if (key === 'details') return detailsQuestion(T);
  if (isBooking(T)) {
    const b = bookingQuestion(T, key);
    if (b) return withSkip(T, key, b);
  }
  return withSkip(T, key, genericQuestion(T, key));
}

/** An optional question offers Skip for now first. */
function withSkip(T: TalkState, key: string, a: Asked): Asked {
  if (!isOptional(T, key) || key === 'details') return a;
  return { ...a, chips: [skipChip(T, key), ...a.chips] };
}

function datePicker(T: TalkState, key: string, label: string): GuideBlock['picker'] {
  return { key, talk: T.id, kind: 'date', min: istDate(0), max: istDate(MAX_DAYS_AHEAD), label };
}

export function dateChips(T: TalkState, key: string): GuideChip[] {
  return [
    ...quickDates().map(([label, day]) => answerChip(T, key, label, day)),
    actChip(T, 'Pick a date', 'pickDate', key),
  ];
}

export function timeChips(T: TalkState, key: string, day: string, asDateTime: boolean): GuideChip[] {
  const times = timesAhead(day);
  const chips = times.map((t) => answerChip(T, key, timeLabel(t), asDateTime ? `${day}T${t}` : t));
  return [...chips, actChip(T, 'Pick a time', 'pickTime', key)];
}

function bookingQuestion(T: TalkState, key: string): Asked | null {
  const first = T.trail.length === 0;
  switch (key) {
    case 'sourcingMode':
      return {
        text: first
          ? "Sure! Let's get your shipment booked. How would you like to arrange transportation?"
          : 'How would you like to arrange transportation?',
        chips: [
          ...toChips(T, 'sourcingMode', choicesFor(T, 'sourcingMode')),
          actChip(T, 'Help me choose', 'helpMethod'),
          { kind: 'link', label: 'Use the booking page', value: 'Use the booking page', href: '/shipments/new' },
          MENU_CHIP,
        ],
      };
    case 'start':
      return {
        text: 'Would you like to repeat a previous shipment, or create a new one?',
        chips: [actChip(T, 'Repeat a previous shipment', 'start', 'repeat'), actChip(T, 'Create a new shipment', 'start', 'new'), MENU_CHIP],
      };
    case 'template':
      return templateQuestion(T);
    case 'what': {
      const goods = T.habits?.goods ?? [];
      return {
        text: 'What are you shipping this time?',
        chips: [
          ...goods.map((g, i) => actChip(T, g.label, 'useGoods', String(i), { hint: g.times > 1 ? `${g.times}×` : undefined })),
          actChip(T, 'Something else', 'whatElse'),
        ],
      };
    }
    case 'where': {
      const routes = T.habits?.routes ?? [];
      return {
        text: 'Where is it going? Here are your usual routes.',
        chips: [
          ...routes.map((r, i) => actChip(T, r.label, 'useRoute', String(i), { hint: r.times > 1 ? `${r.times}×` : undefined, sub: r.truckType ?? undefined })),
          actChip(T, 'Another route', 'whereElse'),
        ],
      };
    }
    case 'pickup':
      if (T.quick) return { text: 'Pickup from?', ...shown(placeChips(T, 'pickup', false)) };
      return { text: 'Where should we pick up your shipment?', chips: placeChips(T, 'pickup') };
    case 'route':
      return routeAsked(T, null);
    case 'drop':
      if (T.quick) return { text: 'Drop to?', ...shown(placeChips(T, 'drop', false)) };
      return { text: 'And where is it going?', chips: placeChips(T, 'drop') };
    case 'truckType': {
      const trucks = suggestedTrucks(T);
      const d = T.av.data;
      const n = d ? [...d.carriers, ...d.otherContracts].length : 0;
      const route = d?.route ? `${d.route.origin} → ${d.route.destination}` : `${cityOf(val(T, 'pickup'))} → ${cityOf(val(T, 'drop'))}`;
      const nofit = T.help && T.av.data && matchingTrucks(T).length === 0 && suggestedTrucks(T).length > 0;
      const sorry = nofit ? `No truck on this route is listed for ${[val(T, 'weight'), val(T, 'weightUnit')].filter(Boolean).join(' ')} on its own. These are the trucks available. ` : '';
      const good = sorry ? sorry : n > 0 ? `Good news, ${plural(n, 'carrier')} ${n === 1 ? 'runs' : 'run'} ${route}. ` : '';
      return {
        text: `${good}What type of truck do you need?`,
        chips: [...toChips(T, 'truckType', choicesFor(T, 'truckType')), ...(trucks.length > 1 ? [actChip(T, 'Help me choose', 'helpTruck')] : [])],
      };
    }
    case 'material':
      if (T.quick) return { text: 'Material?', ...shown(toChips(T, 'material', materialsFirst(T))) };
      return { text: 'What are you shipping?', chips: toChips(T, 'material', choicesFor(T, 'material')) };
    case 'packageQty':
      return {
        text: 'How many packages, and what kind? For example, 200 cartons.',
        chips: QUICK_QTY.map((n) => answerChip(T, 'packageQty', n)),
      };
    case 'packageUnit':
      return { text: `${val(T, 'packageQty')} of what?`, chips: toChips(T, 'packageUnit', choicesFor(T, 'packageUnit')) };
    case 'weight': {
      if (T.quick) return quickWeight(T);
      const figs = capacityFigures(T);
      const example = figs[0] ?? '12 tonnes';
      return {
        text: figs.length ? 'Roughly how much does it weigh?' : `Roughly how much does it weigh? For example, ${example} or 8000 kg.`,
        chips: [...figs.map((f) => answerChip(T, 'weight', f)), ...(figs.length ? [actChip(T, 'Type another weight', 'typeWeight')] : [])],
      };
    }
    case 'weightUnit': {
      const w = val(T, 'weight');
      const units = choicesFor(T, 'weightUnit');
      return {
        text: units.length >= 2 ? `Is that ${w} ${units[0]!.label} or ${w} ${units[1]!.label}?` : `Which unit is ${w} in?`,
        chips: toChips(T, 'weightUnit', units),
      };
    }
    case 'pickupDate': {
      // With history: the next valid day at the usual time, in one tap (never a past date).
      if (T.start !== null) {
        const n = nextPickup(T.habits?.usualTime);
        return {
          text: 'When should we pick it up?',
          chips: [
            actChip(T, pickupWords(n.date, n.time), 'when', n.reportingAt, { suggested: true }),
            ...dateChips(T, 'pickupDate'),
          ],
        };
      }
      return { text: 'When should we pick it up?', chips: dateChips(T, 'pickupDate') };
    }
    case 'reportingAt': {
      const day = val(T, 'pickupDate');
      if (T.quick) return quickWhen(T);
      return {
        text: 'What time should the truck report at the pickup?',
        chips: timeChips(T, 'reportingAt', day, true),
      };
    }
    case 'contracts':
      return contractsQuestion(T);
    default:
      return null;
  }
}

// ---------- the short booking ----------

/** One past trip of the route as a tappable card with all its data (never a price). */
function routeCard(T: TalkState, r: RecentShipment, i: number): GuideChip {
  const v = r.values;
  const c = r.card;
  const when = [r.usualTime ? `Usually ${timeLabel(r.usualTime)}` : '', c?.carrier ? `Carrier: ${c.carrier}` : ''].filter(Boolean).join(' · ');
  const booked = c ? [c.number, (c.times ?? 1) > 1 ? `booked ${c.times} times` : 'booked once', `last ${dayLabel(istDayOf(new Date(c.bookedAt)))}`].join(' · ') : '';
  // Goods, weight and history only: never the truck, packages or availability.
  const lines = [when, booked].filter(Boolean);
  return {
    kind: 'record',
    label: `${v.material} · ${v.weight} ${v.weightUnit ?? 'tonnes'}`,
    value: String(i),
    lines,
    intent: { kind: 'act', talk: T.id, act: 'useRoutePast', arg: String(i) },
    record: { id: String(i), title: String(v.material) },
  };
}

/**
 * The past trips of the chosen route and, in the same message, the next question (`after`) with its choices. With
 * nothing left to ask, the trips come with a way to keep the answers as they are.
 */
export function routeAsked(T: TalkState, after: string | null, lead = ''): Asked {
  const cards = (T.quick?.route.recent ?? []).map((r, i) => routeCard(T, r, i));
  const q = after ? ask(T, after) : null;
  // One short line above the cards; the next question follows it.
  const rest = q ? q.chips : [actChip(T, 'Keep my answers', 'routeElse')];
  return {
    text: [lead.trim(), 'Your past trips on this route:', q?.text].filter(Boolean).join('\n\n'),
    chips: [...cards, ...rest],
    visible: cards.length + (q ? (q.visible ?? 4) : 1),
    ...(q?.picker ? { picker: q.picker } : {}),
  };
}

/** The materials the user ships most come first, then the rest of the master list. */
function materialsFirst(T: TalkState): Choice[] {
  const all = choicesFor(T, 'material');
  const usual = (T.habits?.goods ?? []).map((g) => String(g.values.material ?? '').toLowerCase());
  const rank = (c: Choice) => {
    const i = usual.indexOf(c.value.toLowerCase());
    return i < 0 ? usual.length : i;
  };
  return all.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}

const COMMON_WEIGHTS = ['5 tonnes', '10 tonnes', '15 tonnes', '20 tonnes'];
/** Weights this material was booked at before, then common ones. */
function quickWeight(T: TalkState): Asked {
  const material = val(T, 'material').toLowerCase();
  const past = (T.habits?.goods ?? [])
    .filter((g) => String(g.values.material ?? '').toLowerCase() === material && g.values.weight)
    .map((g) => `${g.values.weight} ${g.values.weightUnit ?? 'tonnes'}`);
  const list = [...new Set([...past, ...COMMON_WEIGHTS])].slice(0, 5);
  return { text: 'Weight?', ...shown(list.map((w) => answerChip(T, 'weight', w))) };
}

/** Date and time in one question: the next pickup times, or another date and time. Once a day is known, its times. */
function quickWhen(T: TalkState): Asked {
  const day = val(T, 'pickupDate');
  const known = pickupDateOk(day) && !reportingOk(val(T, 'reportingAt'));
  // One date and time input, no suggestions: tomorrow 9:00 to start, nothing earlier than now (IST).
  return {
    text: known ? `Pickup time on ${friendlyDay(day).toLowerCase()}?` : 'Pickup time?',
    chips: [],
    picker: {
      key: 'reportingAt',
      talk: T.id,
      kind: 'datetime',
      label: 'Pickup date and time',
      min: nowIstLocal(),
      max: `${istDate(60)}T23:59`,
      value: `${known ? day : istDate(1)}T09:00`,
    },
  };
}

/** "What would you like to change?" on the short booking: the five answers. */
export function quickEditChoices(T: TalkState): GuideChip[] {
  const g = (k: string) => val(T, k);
  const rows: [string, string, string][] = [
    ['pickup', 'Pickup', g('pickup')],
    ['drop', 'Drop', g('drop')],
    ['material', 'Material', g('material')],
    ['weight', 'Weight', `${g('weight')} ${g('weightUnit')}`.trim()],
    ['reportingAt', 'Date and time', g('reportingAt') ? readable(g('reportingAt')) : ''],
  ];
  return rows
    .filter(([, , v]) => v)
    .map(([key, label, v]) => ({ kind: 'option', label: `${label}: ${v}`, value: `${label}: ${v}`, intent: { kind: 'again', talk: T.id, key } }));
}

/** One past shipment as a compact card: reference, route, booked date, carrier, truck and body, method and goods. */
export function templateChip(T: TalkState, r: RecentShipment): GuideChip {
  const c = r.card!;
  return {
    kind: 'record',
    label: `${c.number} · ${c.lane}`,
    value: c.number,
    sub: [c.method, c.goods].filter(Boolean).join(' · '),
    intent: { kind: 'act', talk: T.id, act: 'useTemplate', arg: c.number },
    record: {
      id: c.number,
      title: c.number,
      meta: [`Booked ${dayLabel(istDayOf(new Date(c.bookedAt)))}`, c.carrier ?? '', c.route].filter(Boolean).join(' · '),
      ...(c.times > 1 ? { badge: `${c.times}×` } : {}),
    },
  };
}

/** Repeat: the listed past shipments (two shown, the rest with a filter under More options); typing searches. */
function templateQuestion(T: TalkState): Asked {
  const list = T.listed.map((n) => T.pool[n]).filter((r): r is RecentShipment => !!r?.card);
  return {
    text: list.length
      ? 'Which shipment should I repeat? You can also type a reference or a place to search.'
      : 'Type a reference or a place to search your shipments.',
    chips: [...list.map((r) => templateChip(T, r)), actChip(T, 'Create a new shipment', 'start', 'new'), MENU_CHIP],
  };
}

/** Contract only: who to offer it to, from the carriers that have a rate for this route, truck and date. */
function contractsQuestion(T: TalkState): Asked {
  const lane = T.lane.data;
  const carriers = [...(lane?.carriers ?? [])].sort((a, b) => Number(b.recommended) - Number(a.recommended));
  const chip = (c: (typeof carriers)[number]): GuideChip =>
    answerChip(T, 'contracts', c.name, c.id, {
      hint: rupees(c.rate),
      suggested: c.recommended,
      sub: [c.transitDays !== null ? `${c.transitDays} ${c.transitDays === 1 ? 'day' : 'days'} transit` : '', c.onTimePct !== null ? `${Math.round(c.onTimePct)}% on time` : '', c.overBudget ? 'Over budget' : '']
        .filter(Boolean)
        .join(' · '),
    });
  const [a, b, ...others] = carriers;
  const names = a ? (others.length || b ? `${a.name}${others.length + (b ? 1 : 0) > 0 ? ` and ${plural(others.length + (b ? 1 : 0), 'other')}` : ''}` : a.name) : 'No carrier';
  const text = carriers.length
    ? `${names} ${carriers.length === 1 ? 'has' : 'have'} a contract rate for this. Who should I offer it to?`
    : 'Who should I offer it to?';
  const all: GuideChip = answerChip(T, 'contracts', 'All of them', carriers.map((c) => c.id).join(','));
  const broadcast = actChip(T, 'Try broadcast', 'tryBroadcast');
  return {
    text,
    chips: [...carriers.map(chip), all, broadcast],
    multi: { key: 'contracts', talk: T.id, options: carriers.map(chip), extras: [all, broadcast] },
  };
}

/** A form's question (the AI's request_details, or a carrier action). */
function genericQuestion(T: TalkState, key: string): Asked {
  const f = fieldOf(T, key);
  if (!f) return { text: 'What would you like to say?', chips: [] };
  const text = naturalQuestion(f);
  const quick = (f.quick ?? []).map((q) => answerChip(T, key, q));
  switch (f.kind) {
    case 'choice': {
      const chips = toChips(T, key, choicesFor(T, key));
      return { text, chips };
    }
    case 'multi': {
      const chips = toChips(T, key, choicesFor(T, key));
      return { text, chips, multi: { key, talk: T.id, options: chips } };
    }
    case 'date':
      return { text, chips: dateChips(T, key) };
    case 'datetime': {
      const part = T.partial[key];
      if (part?.date) return { text: `What time on ${dayLabel(part.date)}?`, chips: timeChips(T, key, part.date, false) };
      return { text, chips: dateChips(T, key) };
    }
    case 'number':
      return { text, chips: quick };
    default:
      return { text, chips: quick };
  }
}

/** The optional group: skip it, or pick what to add. */
function detailsQuestion(T: TalkState): Asked {
  if (isBooking(T)) {
    return {
      text: 'Anything else to add, like a budget or receiver contact? You can skip this for now.',
      chips: [
        { ...skipChip(T, 'details') },
        actChip(T, 'Enter details', 'enterDetails'),
        actChip(T, 'Review the booking', 'review'),
        actChip(T, 'Change something', 'edit'),
      ],
    };
  }
  return {
    text: 'Anything else you would like to add? You can skip this for now.',
    chips: [skipChip(T, 'details'), actChip(T, 'Add details', 'enterDetails')],
  };
}

/** Which optional detail to add next (after Enter details or Add another). */
export function addDetailsQuestion(T: TalkState, again: boolean): Asked {
  const left = optionalKeys(T).filter((k) => !(T.values[k] ?? '').trim());
  return {
    text: again ? 'Which one would you like to add?' : 'What would you like to add?',
    chips: [
      ...left.map((k) => actChip(T, fieldOf(T, k)?.label ?? k, 'add', k)),
      actChip(T, 'That is all', 'review'),
    ],
  };
}

export const anythingElse = (T: TalkState): Asked => ({
  text: 'Anything else?',
  chips: [actChip(T, "That's all", 'review'), actChip(T, 'Add another', 'enterDetails2')],
});

/** What the answers so far are, as choices for "What would you like to change?". */
export function editChoices(T: TalkState): GuideChip[] {
  const g = (k: string) => val(T, k);
  const rows: [string, string, string][] = [];
  const add = (key: string, label: string, v: string) => v && rows.push([key, label, v]);
  if (isBooking(T)) {
    add('sourcingMode', 'Method', isContract(g('sourcingMode')) ? 'Contract' : isBroadcast(g('sourcingMode')) ? 'Broadcast' : g('sourcingMode'));
    add('pickup', 'Pickup', g('pickup'));
    add('drop', 'Drop', g('drop'));
    add('truckType', 'Truck', g('truckType'));
    add('material', 'Material', g('material'));
    add('packageQty', 'Packages', `${g('packageQty')} ${g('packageUnit')}`.trim());
    add('weight', 'Weight', `${g('weight')} ${g('weightUnit')}`.trim());
    add('pickupDate', 'Pickup date', g('pickupDate') ? readable(g('pickupDate')) : '');
    add('reportingAt', 'Reporting time', g('reportingAt') ? readable(g('reportingAt')) : '');
    if (isContract(g('sourcingMode')) && contractIds(T.values).length)
      add('contracts', 'Carriers', contractIds(T.values).map((id) => T.names[id] ?? 'Carrier').join(', '));
    for (const k of optionalKeys(T)) add(k, fieldOf(T, k)?.label ?? k, g(k));
  } else {
    for (const f of T.form.fields) add(f.key, f.label, g(f.key));
  }
  return rows.map(([key, label, v]) => ({
    kind: 'option',
    label: `${label}: ${v}`,
    value: `${label}: ${v}`,
    intent: { kind: 'again', talk: T.id, key },
  }));
}

// ---------- when the user does not know ----------

/** What to say, and offer, when an answer is not known. */
export function recover(T: TalkState, key: string): Asked {
  const q = ask(T, key);
  const f = fieldOf(T, key);
  const mk = (text: string, chips: GuideChip[] = q.chips): Asked => ({ text, chips, multi: q.multi });
  if (isBooking(T)) {
    switch (key) {
      case 'sourcingMode':
        return mk('No problem! Contract uses the rates you have agreed with your carriers. Broadcast asks several carriers to quote, and you pick one.');
      case 'route':
        return mk('Tap one of your past bookings to use it again, or choose Something else and tell me what you are shipping.');
      case 'pickup':
      case 'drop':
        return {
          text: 'No problem! Here are a few ways we can continue.',
          chips: [
            actChip(T, 'Recent locations', 'recent', key),
            actChip(T, 'Saved locations', 'saved', key),
            ...(T.recent.length ? [actChip(T, 'Repeat a recent shipment', 'repeatList')] : []),
            { kind: 'link', label: 'Add an address', value: 'Add an address', href: '/masters?tab=addresses' },
            MENU_CHIP,
          ],
        };
      case 'truckType':
        return {
          text: "That's okay! You can choose based on your shipment requirements.",
          chips: [actChip(T, 'Show truck types', 'showTrucks'), actChip(T, 'Help me choose', 'helpTruck')],
        };
      case 'start':
        return mk('Repeat copies the route, truck and goods of a past shipment; you only check the date. New asks a few quick questions.');
      case 'template':
        return mk('Type a reference like SH-24101, a city or the goods, and I will look for it.');
      case 'what':
      case 'where':
        return mk('Pick one of your usual ones, or choose the other option to answer yourself.');
      case 'material':
        return mk("A short description is enough, like 'Cotton bales'.");
      case 'packageQty':
      case 'packageUnit':
        return mk('An estimate is fine.');
      case 'weight':
      case 'weightUnit': {
        const cap = capacityOf(T);
        const truck = val(T, 'truckType');
        return mk(cap && truck ? `An estimate is fine. A ${truck} carries ${cap}.` : 'An estimate is fine. A rough figure helps the carrier plan the truck.');
      }
      case 'pickupDate':
        return mk("If you're not sure, start with tomorrow. You can change it before you confirm.");
      case 'reportingAt':
        return mk('A rough time is fine. You can change it before you confirm.');
      case 'contracts':
        return {
          text: 'I can offer it to all of them; the first to accept gets it.',
          chips: [q.multi?.extras?.[0] ?? q.chips[0]!, actChip(T, 'Try broadcast', 'tryBroadcast')].filter(Boolean) as GuideChip[],
        };
    }
  }
  if (f?.help) return mk(f.help);
  return mk(isOptional(T, key) ? 'No problem, we can leave that out.' : `No problem. Tell me the ${lower(f?.label ?? 'answer')} when you have it, or pick one of these.`);
}

/** Required question skipped: what it says before the recovery choices. */
export const NEEDED = 'I do need this one to book the truck.';
export const NEEDED_GENERIC = 'I do need this one to go ahead.';
export const NOT_CAUGHT = "I didn't quite catch that.";

/** "No truck on the route": the server's words, and ways on. */
export function noTruck(T: TalkState): Asked {
  const d = T.av.data;
  const other = d?.otherMode && d.otherMode.carriers > 0 ? d.otherMode : null;
  const message = d?.message ?? 'No truck can be booked for this route with this method yet.';
  return {
    text: `${message} Would you like to try another way?`,
    chips: [
      actChip(T, 'Change route', 'changeRoute'),
      ...(other ? [actChip(T, other.mode === 'BROADCAST' ? 'Try broadcast' : 'Try contract', other.mode === 'BROADCAST' ? 'tryBroadcast' : 'tryContract')] : []),
      actChip(T, 'Change pickup', 'again', 'pickup'),
      actChip(T, 'Change drop', 'again', 'drop'),
      MENU_CHIP,
    ],
  };
}

/** Contract: nothing has a rate for that date. */
export function noRate(T: TalkState): Asked {
  const lane = T.lane.data;
  const hasBroadcast = !!lane?.modes.some((m) => m.mode === 'BROADCAST');
  if (lane && lane.modes.length === 0 && lane.message) {
    return {
      text: `${lane.message} Would you like to change something?`,
      chips: [actChip(T, 'Change route', 'changeRoute'), actChip(T, 'Change truck', 'again', 'truckType'), MENU_CHIP],
    };
  }
  return {
    text: "I couldn't find a contract rate for that date. Would you like to check another date?",
    chips: [
      actChip(T, 'Try the next day', 'nextDay'),
      actChip(T, 'Choose a date', 'again', 'pickupDate'),
      ...(hasBroadcast || !lane ? [actChip(T, 'Try broadcast', 'tryBroadcast')] : []),
      actChip(T, 'Change truck', 'again', 'truckType'),
      actChip(T, 'Change route', 'changeRoute'),
    ],
  };
}

/** A picker message (a date, a time or both). */
export function pickerAsked(T: TalkState, key: string, kind: 'date' | 'time' | 'datetime', day?: string): Asked {
  const text = kind === 'date' ? 'Pick the date you want.' : kind === 'time' ? 'Pick the time you want.' : 'Pick the date and time you want.';
  return { text, chips: [], picker: kind === 'date' ? datePicker(T, key, 'Date') : { key, talk: T.id, kind, day, label: kind === 'time' ? 'Time' : 'Date and time' } };
}

/** "Good news" style acknowledgement of an answer, varied. Empty when the next question speaks for itself. */
export function ack(T: TalkState, key: string, label: string, changed: boolean): string {
  const n = T.n++;
  const pick = (list: string[]) => list[n % list.length]!;
  if (changed) return `Okay, I've changed that to ${label}.`;
  switch (key) {
    case 'sourcingMode':
      return isContract(label) ? "Great, I'll use your contract rates." : "Okay, I'll ask carriers to quote.";
    case 'pickup':
      return pick([`Great, ${cityOf(label)} it is.`, `Got it, ${cityOf(label)}.`, 'Perfect.']);
    case 'truckType':
      return pick([`A ${label}, good.`, 'Got it.', '']);
    case 'material':
      return pick(['Noted.', `${label}, got it.`]);
    case 'pickupDate':
      return pick([`${friendlyDay(label)} works.`, 'Noted.']);
    case 'contracts':
      return 'Done.';
    default:
      return '';
  }
}

export const NUMBER_TEXT = (t: string) => parseNumber(t);
export { plusDays };
