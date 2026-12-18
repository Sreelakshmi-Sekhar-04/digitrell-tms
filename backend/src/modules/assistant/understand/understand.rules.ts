/**
 * Deterministic understanding: the same output shape as the model ({ intent, entities, confidence }).
 * Used when the model is off, fails, times out or returns invalid JSON, and by the fake model in tests.
 * Shared intents and entities live here; each role handler adds its own intents through classify().
 */
import { istToday } from '../../../utils/date.utils';
import { normDate, normShipmentNumber, normTruckNumber, cleanText, type Understood } from './understand.validate';
import type { ConversationContext, Entities, RoleHandler } from './understand.types';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const PLACE_END = String.raw`(?=\s+(?:on|by|at|for|with|using|in|tomorrow|today|next|this|day after|and|contract|broadcast|reporting|please|asap|before|after)\b|[,.;?!]|\s+\d|\s*$)`;
const GOODS_END = String.raw`(?=\s+(?:from|to|on|by|at|for|with|using|in|tomorrow|today|next|this|day after|and|contract|broadcast|please)\b|[,.;?!]|\s*$)`;

export const addDays = (iso: string, n: number) => new Date(new Date(`${iso}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The next date (after `today`) falling on weekday `wd`. */
function nextWeekday(today: string, wd: number): string {
  const diff = (wd - weekdayOf(today) + 7) % 7 || 7;
  return addDays(today, diff);
}

/** A day and month (and maybe a year) to YYYY-MM-DD: the next such day when the year is not given. */
function dayMonth(today: string, d: number, m: number, y?: number): string | undefined {
  const year = y ? (y < 100 ? 2000 + y : y) : Number(today.slice(0, 4));
  let iso = normDate(`${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  if (iso && !y && iso < today) iso = normDate(`${year + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  return iso;
}

export function extractDate(text: string, today = istToday()): string | undefined {
  const t = text.toLowerCase();
  let m: RegExpMatchArray | null;
  if ((m = t.match(/\b(\d{4}-\d{2}-\d{2})\b/))) return normDate(m[1]);
  if (/\bday after tomorrow\b|\bparso\b/.test(t)) return addDays(today, 2);
  if (/\btomorrow\b|\btmrw\b|\btmr\b|\bkal\b/.test(t)) return addDays(today, 1);
  if (/\btoday\b|\baaj\b/.test(t)) return today;
  if ((m = t.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\b(?:\\s*,?\\s*(\\d{4}))?`))))
    return dayMonth(today, Number(m[1]), MONTHS.indexOf(m[2].slice(0, 3)) + 1, m[3] ? Number(m[3]) : undefined);
  if ((m = t.match(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:\\s*,?\\s*(\\d{4}))?`))))
    return dayMonth(today, Number(m[2]), MONTHS.indexOf(m[1].slice(0, 3)) + 1, m[3] ? Number(m[3]) : undefined);
  if ((m = t.match(/(?<![\w./-])(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?![\w./-])/)) && Number(m[2]) <= 12)
    return dayMonth(today, Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  const wd = t.match(new RegExp(`\\b(${WEEKDAYS.join('|')})\\b`));
  if (wd) return nextWeekday(today, WEEKDAYS.indexOf(wd[1]));
  return undefined;
}

export function extractTime(text: string): string | undefined {
  const t = text.toLowerCase();
  const m = t.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/) ?? t.match(/\b(\d{1,2})()\s*(am|pm)\b/);
  if (!m) return undefined;
  let h = Number(m[1]);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  const min = m[2] || '00';
  return h < 24 && Number(min) < 60 ? `${String(h).padStart(2, '0')}:${min}` : undefined;
}

const PACKAGE_WORDS: Record<string, string> = {
  carton: 'Cartons', box: 'Boxes', boxe: 'Boxes', case: 'Cases', bag: 'Bags', sack: 'Sacks', pallet: 'Pallets', drum: 'Drums',
  barrel: 'Barrels', bundle: 'Bundles', piece: 'Pieces', pc: 'Pieces', pcs: 'Pieces', roll: 'Rolls', reel: 'Reels', crate: 'Crates', coil: 'Coils',
  package: 'Cartons', packet: 'Cartons',
};
const PKG_RE = '(cartons?|boxes|box|cases?|bags?|sacks?|pallets?|drums?|barrels?|bundles?|pieces?|pcs|rolls?|reels?|crates?|coils?|packages?|packets?)';
const STATUS_WORDS: [RegExp, string][] = [
  [/\bat risk\b/, 'at_risk'],
  [/\barriving today\b/, 'arriving_today'],
  [/\bpods? (?:pending|to review|waiting)\b/, 'pods_pending'],
  [/\b(?:in transit|on the road|on the way|running|moving)\b/, 'in_transit'],
  [/\b(?:delayed|late|running late|overdue)\b/, 'delayed'],
  [/\b(?:waiting for (?:a )?carrier|finding a carrier|awaiting carrier|waiting for quotes?|not yet (?:awarded|accepted))\b/, 'waiting'],
  [/\b(?:needs? (?:my )?action|needs? attention|pending (?:my )?action|waiting for me|action needed|action required)\b/, 'needs_action'],
  [/\b(?:reached (?:the )?pick ?up|arrived at pick ?up)\b/, 'reached_pickup'],
  [/\b(?:reached (?:the )?(?:drop|destination)|arrived at (?:drop|destination))\b/, 'reached_drop'],
  [/\b(?:loaded|loading done)\b/, 'loaded'],
  [/\b(?:delivered|delivery done)\b/, 'delivered'],
  [/\b(?:cancelled|canceled|closed)\b/, 'closed'],
];

/** Everything shared that can be read from words alone. */
export function extractEntities(text: string, today = istToday()): Entities {
  const e: Record<string, unknown> = {};
  const t = text.replace(/\s+/g, ' ').trim();
  const lower = t.toLowerCase();
  let m: RegExpMatchArray | null;

  const sh = t.match(/\bSH\s*-?\s*(\d{1,6})\b/i) ?? t.match(/\b(?:shipment|trip|load|booking)\s*(?:no\.?|number|#)?\s*(\d{3,6})\b/i);
  if (sh) e.shipmentNumber = normShipmentNumber(sh[1]);

  const truck = t.match(/\b([A-Za-z]{2})[\s-]?(\d{1,2})[\s-]?([A-Za-z]{1,3})[\s-]?(\d{3,4})\b/);
  if (truck) e.truckNumber = normTruckNumber(truck.slice(1, 5).join(''));

  // "with driver Ravi Kumar", "change the driver to Ravi": a capitalised name after the word driver.
  const driver = t.match(/\b[Dd]river\s+(?:(?:is|to|named)\s+)?([A-Z][a-z]+(?:\s+(?:[A-Z][a-z]+|[A-Z]\.?(?=\s|$)|\d+))*)/);
  if (driver) e.driverName = driver[1];

  e.date = extractDate(t, today);
  e.time = extractTime(t);

  if ((m = lower.match(/(\d+(?:[.,]\d+)*)\s*(tonnes?|tons?|mt|kgs?|kilograms?|kilos?|pounds?|lbs?|t)\b/))) {
    const raw = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.');
    e.weight = Number(raw);
    e.weightUnit = /^(kg|kilo)/.test(m[2]) ? 'kg' : /^(pound|lb)/.test(m[2]) ? 'pounds' : 'tonnes';
  }
  if ((m = lower.match(new RegExp(`(\\d+)\\s*${PKG_RE}\\b`)))) {
    e.packages = Number(m[1]);
    e.packageUnit = PACKAGE_WORDS[m[2].replace(/s$/, '')] ?? PACKAGE_WORDS[m[2]] ?? cleanText(m[2]);
  }
  const material =
    t.match(new RegExp(`(?:tonnes?|tons?|kgs?|kg|lbs?|pounds?|${PKG_RE})\\s+of\\s+([A-Za-z][A-Za-z ]{1,40}?)${GOODS_END}`, 'i'))?.pop() ??
    t.match(new RegExp(`\\b(?:send|ship|move|transport|carry|dispatch)\\s+(?:some\\s+)?([A-Za-z][A-Za-z ]{1,30}?)\\s+(?=from\\b)`, 'i'))?.[1];
  if (material && !/^(a|an|the|my|this|that|it|one|shipment|truck|goods|load|something)\b/i.test(material.trim())) e.material = material.trim();

  if ((m = t.match(new RegExp(`\\bfrom\\s+(.+?)\\s+to\\s+(.+?)${PLACE_END}`, 'i')))) {
    e.pickup = m[1];
    e.drop = m[2];
  } else if ((m = t.match(new RegExp(`\\bfrom\\s+([A-Za-z][A-Za-z .]*?)${PLACE_END}`, 'i')))) e.pickup = m[1];
  else if ((m = t.match(new RegExp(`\\b(?:going to|headed to|heading to|deliver(?:ed|ing)? to|shipments? to|towards)\\s+([A-Za-z][A-Za-z .]*?)${PLACE_END}`, 'i')))) e.drop = m[1];

  if ((m = lower.match(/\b(\d{1,2})\s*(?:ft|feet|foot)\b(?:\s*(open|closed|container|reefer|trailer|flatbed|tipper))?/)))
    e.truckType = `${m[1]} ft${m[2] ? ` ${m[2]}` : ''}`;
  else if ((m = lower.match(/\b(tata ace|container|trailer|reefer|flatbed|tipper|open truck|closed truck)\b/))) e.truckType = m[1];

  if (/\bcontract\b/.test(lower)) e.sourcingMode = 'contract';
  else if (/\bbroadcast\b|\bask (?:all )?carriers? (?:for )?quotes?\b/.test(lower)) e.sourcingMode = 'broadcast';

  if (/\b(break ?down|broke down|flat tyre|tire|engine|puncture)\b/.test(lower)) e.problemKind = 'BREAKDOWN';
  else if (/\baccident\b|\bcrash/.test(lower)) e.problemKind = 'ACCIDENT';
  else if (/\bdelay(?:ed)?\b|\bstuck\b|\btraffic\b/.test(lower) && /\b(truck|driver|stuck|problem|issue|report)/.test(lower)) e.problemKind = 'DELAY';

  for (const [re, status] of STATUS_WORDS) if (re.test(lower)) {
    e.status = status;
    break;
  }

  if (/\b(this|that)\s+(?:shipment|one|load|booking|trip)\b|\bthis one\b|\bthat one\b/.test(lower)) e.reference = 'this';
  else if (/\bprevious\b|\bearlier one\b|\bone before\b/.test(lower)) e.reference = 'previous';
  else if (/\b(?:the\s+(?:first|1st)\b(?!\s+(?!one|shipment|request|load|trip)\w)|(?:first|1st)\s+(?:one|shipment|request|load|trip)\b)/.test(lower)) e.reference = 'first';
  else if (/\b(?:the\s+(?:second|2nd)\b(?!\s+(?!one|shipment|request|load|trip)\w)|(?:second|2nd)\s+(?:one|shipment|request|load|trip)\b)/.test(lower)) e.reference = 'second';
  else if (/\b(?:the\s+(?:third|3rd)\b(?!\s+(?!one|shipment|request|load|trip)\w)|(?:third|3rd)\s+(?:one|shipment|request|load|trip)\b)/.test(lower)) e.reference = 'third';
  else if (/\b(?:the\s+)?last\s+(?:one|shipment)\b/.test(lower)) e.reference = 'last';

  if ((m = t.match(/\b(?:because|reason(?: is| was)?\s*[:,-]?|since)\s+(.{3,100}?)[.!?]*$/i))) e.note = m[1];

  if ((m = t.match(/\bLR\s*(?:no\.?|number|#)?\s*[:-]?\s*([A-Z0-9][A-Z0-9/-]{3,20})\b/))) e.lrNumber = m[1];

  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    const c = typeof v === 'string' ? cleanText(v) : v;
    if (c !== undefined && c !== '') cleaned[k] = c;
  }
  return cleaned as Entities;
}

// ---------- shared intents ----------

const WORDS = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(Boolean);
const GREETING = /^(?:hi+|hello+|hey+|hola|namaste|namaskar|good (?:morning|afternoon|evening)|yo)(?:\s+(?:there|assistant|team|bot))?[\s!.]*$/i;
const HELP = /^(?:help|help me|what can you do|what do you do|how can you help(?: me)?|what can i ask|what are you|options|menu|commands)[\s?!.]*$/i;
const CONFIRM = /^(?:yes|yeah|yep|yup|ok(?:ay)?|sure|go ahead|confirm|do it|proceed|please do|correct|right|sounds good|that'?s right|haan|ha)(?:\s+please)?[\s!.]*$/i;
const DENY = /^(?:no+|nope|nah|not now|never ?mind|forget it|leave it|stop|cancel that|don'?t|drop it|skip|nahi)(?:\s+thanks)?[\s!.]*$/i;
const SHOW_MORE = /^(?:show |see |give |get )?(?:me )?(?:more|the rest|next|next page|others|any more)(?: please)?(?: shipments?| ones?| results?)?[\s!.?]*$/i;
const QUESTION_START = /^(?:what|what's|whats|how|why|explain|tell me about|can you explain|meaning of|define|what does|what do)\b/i;
const CORRECTION =
  /\b(?:instead|rather than|actually|change (?:it|that|this|them)? ?to|make it|no,? ?(?:it'?s|its|it is|i meant|make it|use)|i meant|it should be|should be|not that|use (?:the )?(?:truck|driver|[A-Za-z]{2}\s?-?\d))|^(?:use|take|switch to|set it to)\s+\S+/i;

const STOP = new Set('what is a an the are does do how why of in to for my me i you it this that mean means work works about tell explain define meaning can'.split(' '));
const stem = (w: string) => w.replace(/(?:ing|ed|es|s)$/, '');

/** The knowledge topic whose question text overlaps the message best (two or more shared words), else undefined. */
export function matchTopic(text: string, handler: RoleHandler): string | undefined {
  // A comparison is about two things: one topic's stock answer would not answer it, so the AI chat does.
  if (/\b(?:difference|compare|compared|versus|vs)\b/i.test(text)) return undefined;
  const words = new Set(WORDS(text).filter((w) => !STOP.has(w)).map(stem));
  if (!words.size) return undefined;
  let best: string | undefined;
  let bestScore = 0;
  let tie = false;
  for (const [key, k] of Object.entries(handler.knowledge)) {
    const q = new Set([...WORDS(k.question), ...key.split('_')].filter((w) => !STOP.has(w)).map(stem));
    const score = [...words].filter((w) => q.has(w)).length;
    if (score > bestScore) (best = key), (bestScore = score), (tie = false);
    else if (score === bestScore && score > 0) tie = true;
  }
  if (tie) return undefined;
  return bestScore >= 2 || (bestScore === 1 && words.size === 1) ? best : undefined;
}

/** Splits "<value> instead" and "change the <field> to <value>" into field and value (as said). */
function fieldValue(text: string, entities: Entities): Pick<Entities, 'field' | 'value'> {
  const fieldWords: [RegExp, string][] = [
    [/\bpick ?up(?: date| point| place| location)?\b/, 'pickup'],
    [/\b(?:drop|destination|delivery)(?: point| place| location)?\b/, 'drop'],
    [/\bdate\b|\bday\b/, 'date'],
    [/\btime\b/, 'time'],
    [/\btruck type\b|\bvehicle\b/, 'truckType'],
    [/\bweight\b/, 'weight'],
    [/\bmaterial\b|\bgoods\b/, 'material'],
    [/\btruck\b/, 'truck'],
    [/\bdriver\b/, 'driver'],
  ];
  const lower = text.toLowerCase();
  const m = lower.match(/\bchange (?:the |its |my )?([a-z ]{3,25}?) (?:to|as|into)\s+(.+)$/) ?? lower.match(/\b(?:make|set) (?:the |its )?([a-z ]{3,25}?) (?:to|as)\s+(.+)$/);
  let field: string | undefined;
  let value: string | undefined;
  if (m) {
    for (const [re, f] of fieldWords) if (re.test(m[1])) field = f;
    value = text.slice(text.length - m[2].length).replace(/[.!?]+$/, '');
  } else {
    const v = text.match(/^(?:no,?\s*)?(?:it'?s|its|it is|i meant|it should be|should be|use|take|make it|change it to|switch to)\s+(.+?)[.!?]*$/i)?.[1] ?? text.match(/^(.+?)\s+instead[.!?]*$/i)?.[1];
    value = v;
  }
  if (!field) field = entities.truckNumber ? 'truck' : entities.shipmentNumber ? 'shipment' : entities.date ? 'date' : entities.time ? 'time' : entities.weight ? 'weight' : entities.truckType ? 'truckType' : undefined;
  return { ...(field ? { field } : {}), ...(value ? { value: cleanText(value) } : {}) };
}

const out = (intent: string, entities: Entities, confidence = 0.6): Understood => ({ intent, entities, confidence });

/**
 * The rules' answer for one message. Shared intents first (greeting, help, yes/no, correction cues, show more,
 * "what is X" with a known topic), then the role's own classify().
 */
export function understandByRules(text: string, handler: RoleHandler, context: ConversationContext = {}, today = istToday()): Understood {
  const t = text.replace(/\s+/g, ' ').trim();
  const entities = extractEntities(t, today);
  if (GREETING.test(t)) return out('greeting', {});
  if (HELP.test(t)) return out('help', {});
  if (CONFIRM.test(t)) return out('confirm', {});
  if (DENY.test(t)) return out('deny', {});
  if (SHOW_MORE.test(t)) return out('show_more', {});

  if (QUESTION_START.test(t) && !entities.shipmentNumber && !entities.reference) {
    const topic = matchTopic(t, handler);
    if (topic) return out('general_question', { topic });
  }

  const corrects = CORRECTION.test(t) && !entities.shipmentNumber;
  if (corrects && context.pending) return out('correction', { ...entities, ...fieldValue(t, entities) });

  const role = handler.classify(t, entities, context);
  if (role === 'change_booking') return out(role, { ...entities, ...fieldValue(t, entities) });
  if (role) return out(role, entities);
  if (corrects) return out('correction', { ...entities, ...fieldValue(t, entities) }, 0.5);
  if (QUESTION_START.test(t) && !entities.shipmentNumber) return out('general_question', {}, 0.4);
  return out('unknown', entities, 0.3);
}
