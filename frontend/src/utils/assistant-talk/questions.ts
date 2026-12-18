/**
 * The words and choices of each question: the question, what it says when the user does not know, and the choices
 * (as one ordered list; the chat shows two and puts the rest behind More options). Pure: state in, message out.
 */
import { REPORTING_TIMES, MAX_DAYS_AHEAD, quickDates, timePassed } from '@/utils/assistant-schedule.utils';
import { istDate, istDayOf } from '@/utils/date.utils';
import { onDay } from '@/utils/availability-text.utils';
import { rupees } from '@/utils/format.utils';
import { suggestTrucks, suggestedFleetText, type SuggestedTruck } from '@/utils/booking-trucks.utils';
import type { AssistantFormField, GroupField, GuideBlock, GuideChip, GuideGroup, GuideIntent } from '@/types/assistant.types';
import { contractIds, isBroadcast, isContract } from './booking.utils';
import type { Choice } from './parse';
import { CONTRACT_TEXT, BROADCAST_TEXT } from './phrases';
import { friendlyDay, parseNumber, plusDays, timeLabel, dayLabel, readable } from './parse';
import { fieldOf, isBooking, isOptional, optionalKeys, val, type RecentShipment, type TalkState } from './flow';
import { REPORTING_TIMES as SLOT_TIMES } from '@/utils/assistant-schedule.utils';
import { nextPickup, pickupWords } from '@/utils/booking-suggest.utils';

/** One message to say: its text and what it offers. */
export interface Asked {
  text: string;
  chips: GuideChip[];
  multi?: GuideBlock['multi'];
  picker?: GuideBlock['picker'];
  group?: GuideGroup;
  testid?: string;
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
  label: 'Skip for now',
  value: 'Skip for now',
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
        { label: 'Contract Booking', value: o.find(isContract) ?? 'Contract' },
        { label: 'Broadcast Booking', value: o.find(isBroadcast) ?? 'Broadcast' },
      ];
    }
    if (key === 'truckType') return suggestedTrucks(T).map((t) => ({ label: t.truckType, value: t.truckType, hint: truckHint(T, t), sub: truckSub(T, t) }));
    if (key === 'drop') return (f?.options ?? []).filter((o) => o !== val(T, 'pickup')).map((o) => ({ label: o, value: o }));
    if (key === 'pickup') return (f?.options ?? []).filter((o) => o !== val(T, 'drop')).map((o) => ({ label: o, value: o }));
  }
  const hints = f?.optionHints ?? {};
  return (f?.options ?? []).map((o) => ({ label: o, value: o, ...(hints[o] ? { hint: hints[o] } : {}) }));
}

/** The trucks the route offers, as the booking page suggests them (the server's route availability). */
export const suggestedTrucks = (T: TalkState): SuggestedTruck[] => suggestTrucks(T.av.data);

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

/** Saved places, the user's recent ones first. */
export function placeChips(T: TalkState, key: 'pickup' | 'drop'): GuideChip[] {
  const f = fieldOf(T, key);
  const all = choicesFor(T, key);
  const recent = (f?.recentOptions ?? []).filter((o) => all.some((c) => c.value === o));
  const ordered = [...recent.map((o) => all.find((c) => c.value === o)!), ...all.filter((c) => !recent.includes(c.value))];
  return [
    ...toChips(T, key, ordered),
    { kind: 'link', label: 'Add an address', value: 'Add an address', href: '/masters?tab=addresses' },
  ];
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
  switch (key) {
    case 'sourcingMode':
      return {
        text: 'How would you like to book your shipment?',
        chips: toChips(T, 'sourcingMode', choicesFor(T, 'sourcingMode')),
        testid: 'assistant-mode-choice',
      };
    case 'start':
      return startQuestion(T);
    case 'trip':
      return tripBlock(T);
    case 'template':
      return templateQuestion(T);
    case 'truckType': {
      // Only asked to change the truck the assistant assigned (or to pick one when none could be assigned).
      const d = T.av.data;
      const n = d ? [...d.carriers, ...d.otherContracts].length : 0;
      const route = d?.route ? `${d.route.origin} → ${d.route.destination}` : `${cityOf(val(T, 'pickup'))} → ${cityOf(val(T, 'drop'))}`;
      const good = n > 0 ? `Good news, ${plural(n, 'carrier')} ${n === 1 ? 'runs' : 'run'} ${route}. ` : '';
      const cur = val(T, 'truckType');
      return {
        text: `${good}${cur ? `The truck is ${cur} now. ` : ''}Which truck would you like?`,
        chips: toChips(T, 'truckType', choicesFor(T, 'truckType')),
      };
    }
    case 'contracts':
      return contractsQuestion(T);
    default:
      return null;
  }
}

export const CONTRACT_HELP = `${CONTRACT_TEXT} ${BROADCAST_TEXT}`;

/** With real history: one message offers the latest shipment, a usual route or a new shipment (never a chain). */
function startQuestion(T: TalkState): Asked {
  const chips: GuideChip[] = [];
  const latest = T.recent[0];
  if (latest) chips.push(latest.card ? templateChip(T, latest) : actChip(T, `Repeat: ${latest.label}`, 'repeat', '0'));
  chips.push(actChip(T, 'New shipment', 'start', 'new'));
  const route = T.habits?.routes[0];
  const same = (a: string, b: string) => a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');
  if (route && !(latest?.card && (same(route.label, latest.card.lane) || same(route.label, latest.card.route)))) {
    chips.push(actChip(T, route.label, 'useRoute', '0', { hint: route.times > 1 ? `${route.times}×` : undefined, sub: route.truckType ?? undefined }));
  }
  return { text: 'Based on your previous shipments, would you like to repeat one of these?', chips };
}

const slotTimes = (extra?: string): string[] => [...new Set([...SLOT_TIMES, ...(extra ? [extra] : [])])].sort();

/** The saved places as suggestions in the input: the user's recent ones first, marked. */
function placeOptions(T: TalkState, key: 'pickup' | 'drop'): { value: string; hint?: string }[] {
  const f = fieldOf(T, key);
  const all = f?.options ?? [];
  const recent = (f?.recentOptions ?? []).filter((o) => all.includes(o));
  return [...recent.map((o) => ({ value: o, hint: 'Recent' })), ...all.filter((o) => !recent.includes(o)).map((o) => ({ value: o }))];
}

const draft = (T: TalkState, key: string) => T.draft[key] ?? val(T, key);

/**
 * The whole trip in one form: pickup and drop, date and slot, goods, packages and total weight, with one Continue. Everything
 * known is filled in (typed sentence, history, suggestions); a date suggested from history is filled in and can be changed.
 * The truck is not a field: it is assigned once the form is valid.
 */
function tripBlock(T: TalkState): Asked {
  const n = T.start !== null ? nextPickup(T.habits?.usualTime) : null;
  const date = draft(T, 'pickupDate') || (n && !val(T, 'pickupDate') ? n.date : '');
  const reporting = val(T, 'reportingAt') || (n && date === n.date ? n.reportingAt : '');
  const slot = reporting.slice(11, 16);
  const units = (k: string) => (fieldOf(T, k)?.options ?? []).map((o) => ({ value: o }));
  const weightUnits = units('weightUnit');
  const fields: GroupField[] = [
    { key: 'pickup', label: 'Pickup Location', kind: 'text', value: draft(T, 'pickup'), options: placeOptions(T, 'pickup'), placeholder: 'Search or enter pickup location', required: true, testid: 'assistant-route-pickup' },
    { key: 'drop', label: 'Drop Location', kind: 'text', value: draft(T, 'drop'), options: placeOptions(T, 'drop'), placeholder: 'Search or enter drop location', required: true, testid: 'assistant-route-drop' },
    { key: 'pickupDate', label: 'Pickup date', kind: 'date', value: date, min: istDate(0), max: istDate(MAX_DAYS_AHEAD), required: true, testid: 'assistant-date' },
    { key: 'reportingAt', label: 'Time slot', kind: 'slot', value: slot, dateKey: 'pickupDate', times: slotTimes(slot || undefined), required: true, testid: 'assistant-slot-group' },
    { key: 'material', label: 'Goods', kind: 'text', value: draft(T, 'material'), options: (fieldOf(T, 'material')?.options ?? []).map((o) => ({ value: o })), placeholder: 'What are you shipping?', required: true },
    { key: 'packageQty', label: 'Quantity', kind: 'number', value: draft(T, 'packageQty'), placeholder: 'e.g. 200', required: true, row: 'pk' },
    { key: 'packageUnit', label: 'Package type', kind: 'select', value: draft(T, 'packageUnit'), options: units('packageUnit'), placeholder: 'Choose', required: true, row: 'pk' },
    { key: 'weight', label: 'Total weight', kind: 'number', value: draft(T, 'weight'), placeholder: 'e.g. 12', required: true, row: 'wt' },
    { key: 'weightUnit', label: 'Unit', kind: 'select', value: draft(T, 'weightUnit') || weightUnits[0]?.value || '', options: weightUnits, required: true, row: 'wt' },
  ];
  const missing = [
    !(draft(T, 'pickup') && draft(T, 'drop')) && 'pickup and drop',
    !(draft(T, 'pickupDate') && val(T, 'reportingAt')) && 'date and time slot',
    !draft(T, 'material') && 'goods',
    !(draft(T, 'packageQty') && draft(T, 'packageUnit')) && 'packages',
    !draft(T, 'weight') && 'total weight',
  ].filter(Boolean) as string[];
  const hint = n && date === n.date && !val(T, 'pickupDate') ? ` I suggested ${pickupWords(n.date, n.time).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())} from your usual pickups.` : '';
  const text =
    missing.length === 5
      ? `Tell me about your shipment: where it goes, when to pick it up, and what it is. I will assign a truck.${hint}`
      : missing.length
        ? `Almost there. I still need the ${missing.join(', ')}.${hint}`
        : `Please check the shipment details. You can change anything.${hint}`;
  return {
    text,
    chips: [{ kind: 'link', label: 'Add an address', value: 'Add an address', href: '/masters?tab=addresses' }],
    group: { key: 'trip', talk: T.id, submit: 'Continue', fields },
  };
}

/** One past shipment as a compact card: reference, route, booked date, carrier, truck and body, method and goods. */
export function templateChip(T: TalkState, r: RecentShipment): GuideChip {
  const c = r.card!;
  return {
    kind: 'record',
    label: `${c.number} · ${c.lane}`,
    value: c.number,
    sub: [c.truck, c.method, c.goods].filter(Boolean).join(' · '),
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
        return mk(CONTRACT_HELP);
      case 'trip':
        return mk('Fill in the pickup and drop, the date and a time slot, and the goods, packages and total weight. I will assign a truck; you can change it before you confirm.');
      case 'pickup':
      case 'drop':
        return mk('Start typing a place and pick it from your saved addresses. If it is not there, add the address first.', [
          { kind: 'link', label: 'Add an address', value: 'Add an address', href: '/masters?tab=addresses' },
        ]);
      case 'truckType':
        return mk('Pick one of the trucks listed, or I can assign the first one for you.', [...q.chips, actChip(T, 'Assign one for me', 'autoTruck')]);
      case 'start':
        return mk('Repeat copies the route, truck and goods of a past shipment; you only check the date. New asks a few quick questions.');
      case 'template':
        return mk('Type a reference like SH-24101, a city or the goods, and I will look for it.');
      case 'what':
      case 'where':
        return mk('Pick one of your usual ones, or choose the other option to answer yourself.');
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
