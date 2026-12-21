/**
 * Booking details the chat has to get right the way the booking page does: the weight unit (t, kg, lb) and how
 * to find a carrier (Contract or Broadcast). Pure helpers plus the lane lookup the page uses (laneInfo).
 * Mirrors frontend/src/constants/booking.constants.ts and utils/booking.utils.ts; keep both in step.
 */
import { prisma } from '../../lib/prisma';
import { inr } from '../../utils/format.utils';
import { laneInfo } from '../trips/booking.service';
import { MAX_WEIGHT_TONNES } from '../trips/booking.validation';
import type { ContractOption } from '../tender/sourcing.service';
import { matchAddress, str } from './tools/booking.tools';
import type { FormField, FormView } from './assistant.forms';
import type { ToolContext } from './assistant.types';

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
  CONTRACT: 'Contract - first to accept wins',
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
  // The form's own answer ("How to find a carrier: Contract - first to accept wins") is not the user saying it; line breaks may be flattened.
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
  const u = own.match(/(tonnes?|tons?|kgs?|kilos?|kilograms?|lbs?|pounds?)|ds*(t)/i);
  const unit = parseUnit(u?.[1] ?? u?.[2]);
  return { unit: unit ? unitOf(unit).label : undefined, mode: parseMode(own.match(/(contract|broadcast)/i)?.[1]) };
}

/**
 * A booking form the model built: the weight unit and carrier search are always asked, even when the model left them
 * out. A unit or mode the user wrote is prefilled; a bare number never is. Then only the possible modes are offered.
 */
export async function completeBookingForm(ctx: ToolContext, form: FormView): Promise<void> {
  const at = (k: string) => form.fields.findIndex((f) => f.key === k);
  if (at('weight') < 0 || at('pickup') < 0) return;
  const heard = said(ctx.userText);
  const unit: FormField = { key: 'weightUnit', label: 'Weight unit', kind: 'choice', options: WEIGHT_UNITS.map((u) => u.label), required: true };
  const mode: FormField = { key: 'sourcingMode', label: MODE_FORM_LABEL, kind: 'choice', options: Object.values(MODE_LABEL), required: true };
  if (at('weightUnit') < 0) form.fields.splice(at('weight') + 1, 0, unit);
  if (at('sourcingMode') < 0) {
    form.fields.unshift(mode);
  } else if (at('sourcingMode') > 0) {
    // The method is asked first: the route and the availability that follows depend on it.
    form.fields.unshift(...form.fields.splice(at('sourcingMode'), 1));
  }
  const wu = form.fields[at('weightUnit')];
  if (wu.value === undefined && heard.unit) wu.value = heard.unit;
  const sm = form.fields[at('sourcingMode')];
  if (sm.value === undefined && heard.mode) sm.value = MODE_LABEL[heard.mode];
  await narrowSourcing(ctx, form);
}
