/**
 * The short booking: five questions asked one at a time (pickup, drop, material, weight, date and time), with the
 * suggestions of the route's past bookings in between. The server suggests everything else. Pure helpers;
 * useAssistantTalk keeps the state and makes the calls.
 */
import { nextPickup } from '@/utils/booking-suggest.utils';
import type { AssistantForm, AssistantFormField } from '@/types/assistant.types';
import { validateBooking, type Values } from './booking.utils';
import { val, type RecentShipment, type TalkState } from './flow';
import { cleanPrefill } from './prefill';

/** What the booking asks. Everything else is suggested by the server. */
export const QUICK_KEYS = ['pickup', 'drop', 'material', 'weight', 'weightUnit', 'pickupDate', 'reportingAt'];
const AI_KEYS = ['pickup', 'drop', 'material', 'weight', 'weightUnit', 'pickupAt'];

/** The questions in the order they are asked. `route` is the past bookings of the chosen route (not an input). */
export const QUICK_ORDER = ['pickup', 'drop', 'route', 'material', 'weight', 'weightUnit', 'reportingAt'];

/** What belongs to the short booking of an open conversation. */
export interface QuickState {
  /** The next pickup times offered (server: guide/booking-form). */
  slots: { iso: string; label: string }[];
  /** Answers beyond the five that the user changed on the card: sent again, never suggested over. */
  own: string[];
  /** Carriers the user unticked: they stay unticked when the card is prepared again. */
  off: string[];
  /** The card made from the answers. */
  card: { messageId: string; actionId: string } | null;
  /** Answers beyond the five that a tapped past trip filled (packages, truck, body type): dropped again if the server refuses them. */
  fromCard: string[];
  /** The material of the card now: other goods are packed their own way. */
  lastMaterial: string;
  /** The route whose past bookings were asked for (`sig`), what came back, and the route the latest request is for. */
  route: { sig: string; recent: RecentShipment[]; want: string };
  /** The AI asked for these details: the answers go to it, not to the booking API. */
  aiForm: AssistantForm | null;
}

export const newQuickState = (slots: QuickState['slots'], aiForm: AssistantForm | null): QuickState => ({
  slots,
  own: [],
  off: [],
  fromCard: [],
  card: null,
  lastMaterial: '',
  route: { sig: '', recent: [], want: '' },
  aiForm,
});

/** The AI's request for booking details holds nothing but the five (its other forms stay one question at a time). */
export const isQuickForm = (form: AssistantForm): boolean => {
  const keys = form.fields.map((f) => f.key);
  return (
    !form.guided &&
    ['pickup', 'drop', 'material', 'weight'].every((k) => keys.includes(k)) &&
    form.fields.every((f) => !f.required || AI_KEYS.includes(f.key))
  );
};

/** The five answers of a past shipment, for the next valid day at its usual time. */
export function fillFrom(r: RecentShipment, fields: AssistantFormField[], usualTime?: string | null): Values {
  const { kept } = cleanPrefill(fields, r.values);
  const n = nextPickup(r.usualTime ?? usualTime);
  return {
    ...Object.fromEntries(Object.entries(kept).filter(([k]) => QUICK_KEYS.includes(k))),
    pickupDate: n.date,
    reportingAt: n.reportingAt,
  };
}

/** What a tapped past trip fills beyond the five. */
export const TRIP_EXTRAS = ['packageQty', 'packageUnit', 'truckType', 'bodyType'];

/** The chosen route, or '' until both places are chosen. */
export const routeSig = (v: Values): string => (v.pickup && v.drop ? `${v.pickup}\u001f${v.drop}` : '');

/** Does this question still need an answer? */
export function needsQuick(T: TalkState, key: string): boolean {
  const ok = (...keys: string[]) => Object.keys(validateBooking(T.values, T.form.fields, keys)).length === 0;
  switch (key) {
    case 'pickup':
    case 'drop':
    case 'material':
    case 'weight':
    case 'weightUnit':
      return !ok(key);
    case 'route': {
      const sig = routeSig({ pickup: ok('pickup') ? val(T, 'pickup') : '', drop: ok('drop') ? val(T, 'drop') : '' });
      return !!sig && sig !== T.quick?.route.sig;
    }
    case 'reportingAt':
      return !ok('pickupDate', 'reportingAt');
    default:
      return false;
  }
}

/** The first question that is not answered; null when the booking can be prepared. */
export const nextQuickKey = (T: TalkState): string | null => QUICK_ORDER.find((k) => needsQuick(T, k)) ?? null;

/** The question a server field belongs to, or `_` for the whole booking. */
export const quickKeyOf = (field: string): string =>
  field === 'pickupDate' || field === 'reportingAt' ? 'reportingAt' : field === 'weightUnit' ? 'weight' : ['pickup', 'drop', 'material', 'weight'].includes(field) ? field : '_';

/** The answers a question holds (cleared when the server refuses it). */
export const quickHolds = (key: string): string[] => (key === 'reportingAt' ? ['pickupDate', 'reportingAt'] : key === 'weight' ? ['weight', 'weightUnit'] : [key]);
