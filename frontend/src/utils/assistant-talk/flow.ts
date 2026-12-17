/**
 * What the conversation asks next, and what each answer moves. Pure: the state in, the next question key out. The hook
 * (useAssistantTalk) keeps the state and does the API calls; questions.ts words each question.
 */
import { pickupDateOk, reportingOk } from '@/utils/assistant-schedule.utils';
import type { AssistantForm, AssistantFormField, BookingCarriers, GuideIntent } from '@/types/assistant.types';
import type { RouteAvailabilityData } from '@/types/booking.types';
import {
  contractIds,
  isBroadcast,
  isContract,
  laneSig,
  truckKey,
  validateBooking,
  type Values,
} from './booking.utils';

export type TalkType = 'booking' | 'form';

/** A recent shipment the booking can repeat (server: GET /assistant/guide/booking-form). */
export interface RecentShipment {
  label: string;
  values: Record<string, string | number>;
}

/** The truck as it was shown when chosen: kept to say so if its free state changes once the date is known. */
export interface PickedTruck {
  truckType: string;
  fleet: string;
  freeTrucks: number;
  text: string;
}

export interface TalkState {
  id: string;
  type: TalkType;
  epoch: number;
  form: AssistantForm;
  /** Answers by field key (booking: also `contracts`, the ticked carrier ids). */
  values: Values;
  /** Optional questions the user skipped. */
  skipped: string[];
  /** The questions asked so far, in order, for Back. */
  trail: string[];
  /** The question open now; null while nothing is asked (the review card, or the end). */
  current: string | null;
  phase: 'asking' | 'review' | 'ended' | 'done';
  /** A date typed without a time (or the other way round): the half still needed, by key. */
  partial: Record<string, { date?: string; time?: string }>;
  /** Notes to say before the next question ("Kaveri has no rate for that date"). */
  notes: string[];
  /** Counts acknowledgements so they vary. */
  n: number;
  // Booking only.
  recent: RecentShipment[];
  av: { key: string; data: RouteAvailabilityData | null; asked: string };
  lane: { key: string; data: BookingCarriers | null };
  /** The method, route and truck the user confirmed; a repeat's truck is only kept once the suggestions confirm it. */
  confirmed: string;
  picked: PickedTruck | null;
  /** Help me choose: the weight is kept for the availability call and the matching trucks are offered. */
  help: boolean;
  /** The user has been through the details question (skipped or entered). */
  detailsDone: boolean;
  /** The optional field being asked after "Enter details". */
  adding: string | null;
  /** A change after the summary: the new summary is prepared at once. */
  editing: boolean;
  /** Names of carriers seen, by id (to say a dropped one by name). */
  names: Record<string, string>;
  /** The truck lookup the latest request is waiting for (an older answer is ignored). */
  avWant: string;
  /** After a question that has no key ("Anything else?", "What would you like to change?"): what typed words mean. */
  sub: 'else' | 'edit' | null;
}

export const BOOKING_ORDER = [
  'sourcingMode',
  'pickup',
  'drop',
  'truckType',
  'material',
  'packageQty',
  'packageUnit',
  'weight',
  'weightUnit',
  'pickupDate',
  'reportingAt',
  'contracts',
  'details',
] as const;

/** The optional booking details, in the order they are listed under Enter details. */
export const BOOKING_OPTIONAL = ['budget', 'bodyType', 'quoteWindow', 'reference', 'deliveryOrderNo', 'receiverContact', 'notes'];

export const fieldOf = (T: TalkState, key: string): AssistantFormField | undefined => T.form.fields.find((f) => f.key === key);
export const val = (T: TalkState, key: string) => (T.values[key] ?? '').trim();
export const isBooking = (T: TalkState) => T.type === 'booking';
export const modeOf = (T: TalkState): 'CONTRACT' | 'BROADCAST' | null =>
  isContract(val(T, 'sourcingMode')) ? 'CONTRACT' : isBroadcast(val(T, 'sourcingMode')) ? 'BROADCAST' : null;

/** The fields asked after the required ones (booking: the optional details). */
export const optionalKeys = (T: TalkState): string[] =>
  isBooking(T)
    ? BOOKING_OPTIONAL.filter((k) => fieldOf(T, k) && (k !== 'quoteWindow' || modeOf(T) === 'BROADCAST'))
    : T.form.fields.filter((f) => !f.required).map((f) => f.key);

/** A generic form's value is good: its kind's own rule (today's validation, 0 allowed for an optional number). */
export function formValueOk(f: AssistantFormField, raw: string): boolean {
  const v = raw.trim();
  if (!v) return false;
  if (f.kind === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(v) && (!FUTURE_ONLY.has(f.key) || pickupDateOk(v));
  if (f.kind === 'datetime') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) && (!FUTURE_ONLY.has(f.key) || reportingOk(v));
  if (f.kind === 'number') return Number.isFinite(Number(v)) && (f.required ? Number(v) > 0 : Number(v) >= 0);
  return true;
}
export const FUTURE_ONLY = new Set(['pickupDate', 'reportingAt']);

/** Does this booking question still need an answer? */
export function needsAnswer(T: TalkState, key: string): boolean {
  const v = T.values;
  const ok = (k: string) => Object.keys(validateBooking(v, T.form.fields, [k])).length === 0;
  switch (key) {
    case 'sourcingMode':
      return !ok('sourcingMode');
    case 'pickup':
    case 'drop':
    case 'material':
    case 'packageQty':
    case 'packageUnit':
    case 'weight':
    case 'weightUnit':
    case 'pickupDate':
    case 'reportingAt':
      return !ok(key);
    case 'truckType':
      return !ok('truckType') || T.confirmed !== truckKey(v);
    case 'contracts':
      return isContract(val(T, 'sourcingMode')) && !(contractIds(v).length > 0 && T.lane.key === laneSig(v) && !!T.lane.data);
    case 'details':
      return !T.detailsDone;
    default:
      return false;
  }
}

/** The first question that is not answered; null when the booking can be reviewed. */
export function nextKey(T: TalkState): string | null {
  if (isBooking(T)) {
    if (T.editing && T.phase === 'review') return BOOKING_ORDER.find((k) => k !== 'details' && needsAnswer(T, k)) ?? null;
    return BOOKING_ORDER.find((k) => needsAnswer(T, k)) ?? null;
  }
  // A generic form: required fields in order, then the optional ones (one directly, several as a group).
  for (const f of T.form.fields) if (f.required && !formValueOk(f, T.values[f.key] ?? '')) return f.key;
  const opt = optionalKeys(T).filter((k) => !T.skipped.includes(k) && !(T.values[k] ?? '').trim());
  if (T.detailsDone || opt.length === 0) return null;
  return opt.length === 1 ? opt[0]! : 'details';
}

/** True when the user can pass this question by. */
export const isOptional = (T: TalkState, key: string): boolean => {
  if (key === 'details') return true;
  const f = fieldOf(T, key);
  if (isBooking(T)) return BOOKING_OPTIONAL.includes(key);
  return !!f && !f.required;
};

/** Which question a server field key belongs to (the answer it refused). */
export function questionOfField(k: string): string {
  const key = k.replace(/^materials\.\d+\.name$/, 'material').replace(/^materials\.\d+\.(\w+)$/, '$1');
  if (key === 'materials') return 'material';
  if (key === 'carriers') return 'contracts';
  if (key === 'quoteWindowHours') return 'quoteWindow';
  return key;
}

/** Everything a typed or tapped answer to a key may set. */
export const keysOf = (key: string): string[] =>
  key === 'packageQty' ? ['packageQty', 'packageUnit'] : key === 'weight' ? ['weight', 'weightUnit'] : [key];

export const newTalk = (
  id: string,
  type: TalkType,
  form: AssistantForm,
  epoch: number,
  values: Values,
  recent: RecentShipment[] = [],
): TalkState => ({
  id,
  type,
  epoch,
  form,
  values,
  skipped: [],
  trail: [],
  current: null,
  phase: 'asking',
  partial: {},
  notes: [],
  n: 0,
  recent,
  av: { key: '', data: null, asked: '' },
  lane: { key: '', data: null },
  confirmed: '',
  picked: null,
  help: false,
  detailsDone: false,
  adding: null,
  editing: false,
  names: {},
  avWant: '',
  sub: null,
});

export const talkIntent = (T: TalkState, kind: 'resume' | 'stop'): GuideIntent => ({ kind, talk: T.id });
