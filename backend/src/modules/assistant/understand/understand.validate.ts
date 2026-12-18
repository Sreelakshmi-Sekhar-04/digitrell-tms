/**
 * Checks and normalises what the model (or the rules) produced. Output is always safe to merge and act on:
 * unknown intents become 'unknown', unknown or mistyped entities are dropped, ids are never accepted.
 */
import { SHARED_INTENTS, type EntityKey, type Entities, type IntentSpec, type RoleHandler } from './understand.types';

export const ENTITY_KEYS: EntityKey[] = [
  'shipmentNumber', 'reference', 'pickup', 'drop', 'date', 'time', 'weight', 'weightUnit', 'material', 'packages',
  'packageUnit', 'truckType', 'sourcingMode', 'truckNumber', 'driverName', 'status', 'problemKind', 'field', 'value',
  'topic', 'lrNumber', 'note',
];

/** Entities each shared intent may carry (role intents use their IntentSpec.slots). */
const SHARED_SLOTS: Record<string, EntityKey[]> = {
  greeting: [],
  help: [],
  general_question: ['topic'],
  confirm: [],
  deny: [],
  correction: ENTITY_KEYS.filter((k) => k !== 'topic'),
  show_more: [],
  unsupported: ['note'],
  unknown: [],
};

export const MAX_TEXT = 120;
const REFERENCES = ['this', 'previous', 'first', 'second', 'third', 'last'] as const;
const WEIGHT_UNITS: Record<string, NonNullable<Entities['weightUnit']>> = {
  tonne: 'tonnes', tonnes: 'tonnes', ton: 'tonnes', tons: 'tonnes', t: 'tonnes', mt: 'tonnes',
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  pound: 'pounds', pounds: 'pounds', lb: 'pounds', lbs: 'pounds',
};
const PROBLEMS = ['BREAKDOWN', 'ACCIDENT', 'DELAY', 'OTHER'];
const STATE_CODES = new Set(
  'AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ NL OD OR PB PY RJ SK TN TR TS UK UP WB'.split(' '),
);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]+/g;
export const cleanText = (v: unknown, max = MAX_TEXT): string | undefined => {
  if (typeof v !== 'string' && typeof v !== 'number') return undefined;
  const s = String(v).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : undefined;
};

export function normShipmentNumber(v: unknown): string | undefined {
  const s = cleanText(v, 20);
  const m = s?.match(/^(?:sh)?[-\s#]*(\d{1,6})$/i);
  return m ? `SH-${m[1].padStart(4, '0')}` : undefined;
}

export function normTruckNumber(v: unknown): string | undefined {
  const s = cleanText(v, 20)?.toUpperCase().replace(/[\s-]/g, '');
  const m = s?.match(/^([A-Z]{2})\d{1,2}[A-Z]{1,3}\d{3,4}$/);
  return m && STATE_CODES.has(m[1]) ? s : undefined;
}

export function normDate(v: unknown): string | undefined {
  const s = cleanText(v, 12);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? undefined : s;
}

export function normTime(v: unknown): string | undefined {
  const m = cleanText(v, 8)?.match(/^(\d{1,2}):(\d{2})$/);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : undefined;
}

const positive = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 1e9 ? Math.round(n * 1000) / 1000 : undefined;
};

const lower = (v: unknown, max = 30) => cleanText(v, max)?.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** One entity, checked and normalised; undefined when it does not hold. */
export function normEntity(key: EntityKey, v: unknown, topics: string[] = []): Entities[EntityKey] | undefined {
  switch (key) {
    case 'shipmentNumber':
      return normShipmentNumber(v);
    case 'truckNumber':
      return normTruckNumber(v);
    case 'date':
      return normDate(v);
    case 'time':
      return normTime(v);
    case 'weight':
      return positive(v);
    case 'packages': {
      const n = positive(v);
      return n && Number.isInteger(n) ? n : undefined;
    }
    case 'reference': {
      const s = lower(v);
      return REFERENCES.find((r) => r === s);
    }
    case 'weightUnit':
      return WEIGHT_UNITS[lower(v) ?? ''];
    case 'sourcingMode': {
      const s = lower(v);
      return s === 'contract' || s === 'broadcast' ? s : undefined;
    }
    case 'problemKind': {
      const s = cleanText(v, 20)?.toUpperCase();
      return s && PROBLEMS.includes(s) ? s : undefined;
    }
    case 'status':
    case 'field':
      return lower(v);
    case 'topic': {
      const s = lower(v, 40);
      return s && topics.includes(s) ? s : undefined;
    }
    default:
      return cleanText(v);
  }
}

/** Keeps only the allowed keys of a raw object, each checked and normalised. Never accepts ids. */
export function normEntities(raw: unknown, allowed: readonly EntityKey[], topics: string[] = []): Entities {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out as Entities;
  for (const key of allowed) {
    const v = (raw as Record<string, unknown>)[key];
    if (v === undefined || v === null || v === '') continue;
    const n = normEntity(key, v, topics);
    if (n !== undefined) out[key] = n;
  }
  return out as Entities;
}

/** What one turn understood, before it is merged with the conversation. */
export interface Understood {
  intent: string;
  entities: Entities;
  confidence: number;
  /** True when the output was not usable (not an object, unknown intent): the caller falls back to the rules. */
  invalid?: boolean;
}

export const specOf = (handler: RoleHandler, intent: string): IntentSpec | undefined =>
  handler.intents.find((i) => i.name === intent);

export const isSharedIntent = (name: string) => (SHARED_INTENTS as readonly string[]).includes(name);

export const slotsOf = (handler: RoleHandler, intent: string): EntityKey[] =>
  specOf(handler, intent)?.slots ?? SHARED_SLOTS[intent] ?? [];

/** The model's parsed JSON to a safe Understood. */
export function validateUnderstanding(raw: unknown, handler: RoleHandler): Understood {
  const bad: Understood = { intent: 'unknown', entities: {}, confidence: 0, invalid: true };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad;
  const r = raw as Record<string, unknown>;
  const name = typeof r.intent === 'string' ? r.intent.trim().toLowerCase() : '';
  if (!specOf(handler, name) && !isSharedIntent(name)) return bad;
  const c = typeof r.confidence === 'number' ? r.confidence : Number(r.confidence);
  const confidence = Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5;
  return {
    intent: name,
    entities: normEntities(r.entities, slotsOf(handler, name), Object.keys(handler.knowledge)),
    confidence,
  };
}
