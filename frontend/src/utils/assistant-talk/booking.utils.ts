/** Pure rules of the booking conversation: what is valid, what is sent. The single source of the booking's rules in the chat. */
import { DATE_RE, followDay, pickupDateOk, reportingOk } from '@/utils/assistant-schedule.utils';
import type { AssistantFormField, BookingCarriers } from '@/types/assistant.types';

export type Values = Record<string, string>;
export type Errors = Record<string, string>;

/** The server's field keys ("materials.0.name") as this form's keys. */
export function errorKey(k: string): string {
  const m = /^materials\.\d+\.(\w+)$/.exec(k);
  if (!m) return k === 'materials' ? 'material' : k;
  return m[1] === 'name' ? 'material' : m[1]!;
}

export const normalizeErrors = (raw: Record<string, string> | undefined): Errors =>
  Object.fromEntries(Object.entries(raw ?? {}).map(([k, v]) => [errorKey(k), v]));

const SEP_JOIN = ', ';
export const ALL_CARRIERS = 'All carriers';
export const isContract = (label: string) => /contract/i.test(label);
export const isBroadcast = (label: string) => /broadcast/i.test(label);

/** The stored answer for ticked options: all of them (more than one) is "All carriers", never a long list. */
export const storeTicked = (ticked: string[], options: string[]) =>
  ticked.length > 1 && ticked.length === options.length ? ALL_CARRIERS : ticked.join(SEP_JOIN);

/** The ticked contracts: carrier ids in one comma-joined answer (values.contracts), the one place they are kept. */
export const contractIds = (v: Values): string[] => (v.contracts ?? '').split(',').map((x) => x.trim()).filter(Boolean);
export const withContracts = (v: Values, ids: string[]): Values => ({ ...v, contracts: [...new Set(ids)].join(',') });

/** The `carriers` answer the server expects, derived from the ticked contracts and the lane's carriers ('' when not Contract). */
export function deriveCarriers(v: Values, data: BookingCarriers | null): string {
  if (!data || !isContract(v.sourcingMode ?? '')) return '';
  const ids = contractIds(v);
  const options = data.carriers.map((c) => c.option);
  const ticked = data.carriers.filter((c) => ids.includes(c.id)).map((c) => c.option);
  return storeTicked(options.filter((o) => ticked.includes(o)), options);
}

export const asText = (v: unknown) => (v === undefined || v === null ? '' : String(v));

/** One answer changed: a reporting time follows a new pickup date; nothing else moves. */
export function applyChange(values: Values, key: string, v: string): Values {
  const next = { ...values, [key]: v };
  if (key === 'pickupDate' && DATE_RE.test(v) && next.reportingAt) next.reportingAt = followDay(next.reportingAt, v);
  return next;
}

/** The route, truck and date the carrier choices belong to. */
export const laneSig = (v: Values) => [v.pickup, v.drop, v.truckType, v.pickupDate].map((x) => x ?? '').join('\u001f');
/** The method, route and truck the user confirmed. */
export const truckKey = (v: Values) => [v.sourcingMode, v.pickup, v.drop, v.truckType].map((x) => x ?? '').join('\u001f');

/** The booking's own limit (60 tonnes), said in the unit chosen; the same rule and words as the server's check. */
const MAX_TONNES = 60;
const TONNES_PER: Record<string, number> = { tonnes: 1, kg: 0.001, pounds: 0.00045359237 };
export function weightOverLimit(n: number, unit: string): string {
  const per = TONNES_PER[unit];
  if (!per || Math.round(n * per * 1000) / 1000 <= MAX_TONNES) return '';
  return `Weight must be more than 0 and at most ${Math.floor(MAX_TONNES / per).toLocaleString('en-IN')} ${unit}.`;
}

const positive = (s: string | undefined) => {
  const n = Number((s ?? '').trim());
  return Number.isFinite(n) && n > 0;
};

/** The rules of the booking, per answer. With `only`, just those keys. */
export function validateBooking(v: Values, fields: AssistantFormField[], only?: string[]): Errors {
  const e: Errors = {};
  const get = (k: string) => (v[k] ?? '').trim();
  const options = (k: string) => fields.find((f) => f.key === k)?.options ?? [];
  const want = (k: string) => !only || only.includes(k);
  if (want('sourcingMode')) {
    if (!get('sourcingMode')) e.sourcingMode = 'Choose how you would like to book.';
    else if (options('sourcingMode').length && !options('sourcingMode').includes(get('sourcingMode'))) e.sourcingMode = 'Choose Contract or Broadcast.';
  }
  if (want('pickup')) {
    if (!get('pickup')) e.pickup = 'Choose the pickup address.';
    else if (options('pickup').length && !options('pickup').includes(get('pickup'))) e.pickup = 'Choose a saved pickup address.';
  }
  if (want('drop')) {
    if (!get('drop')) e.drop = 'Choose the drop address.';
    else if (options('drop').length && !options('drop').includes(get('drop'))) e.drop = 'Choose a saved drop address.';
    else if (get('pickup') && get('pickup') === get('drop')) e.drop = 'Drop must differ from pickup.';
  }
  if (want('truckType')) {
    if (!get('truckType')) e.truckType = 'Choose a truck.';
    else if (options('truckType').length && !options('truckType').includes(get('truckType'))) e.truckType = 'Choose one of the suggested trucks.';
  }
  if (want('material') && !get('material')) e.material = 'Enter or choose the material.';
  if (want('packageQty')) {
    if (!get('packageQty')) e.packageQty = 'Enter the number of packages.';
    else if (!/^\d+$/.test(get('packageQty')) || Number(get('packageQty')) < 1) e.packageQty = 'Packages must be a whole number.';
  }
  if (want('packageUnit') && !get('packageUnit')) e.packageUnit = 'Choose the package unit.';
  if (want('weight')) {
    if (!get('weight')) e.weight = 'Enter the total shipment weight.';
    else if (!positive(get('weight'))) e.weight = 'Weight must be more than zero.';
    else {
      const over = weightOverLimit(Number(get('weight')), get('weightUnit'));
      if (over) e.weight = over;
    }
  }
  if (want('weightUnit') && !get('weightUnit')) e.weightUnit = 'Choose the weight unit.';
  if (want('pickupDate')) {
    if (!get('pickupDate')) e.pickupDate = 'Choose the pickup date.';
    else if (!pickupDateOk(get('pickupDate'))) e.pickupDate = 'Pickup date must be today or within 60 days.';
  }
  if (want('reportingAt')) {
    if (!get('reportingAt')) e.reportingAt = 'Choose the reporting time.';
    else if (!reportingOk(get('reportingAt'))) e.reportingAt = 'Reporting time must be in the future.';
  }
  if (want('budget') && get('budget') && !positive(get('budget'))) e.budget = 'Budget must be more than zero.';
  return e;
}

/** What is sent: only filled answers; the carriers only for Contract, the quote window only for Broadcast. */
export function outValues(v: Values, fields: AssistantFormField[]): Values {
  const out: Values = {};
  const contract = isContract(v.sourcingMode ?? '');
  const broadcast = isBroadcast(v.sourcingMode ?? '');
  const keys = [...fields.map((f) => f.key), 'carriers'];
  for (const k of [...new Set(keys)]) {
    const x = (v[k] ?? '').trim();
    if (!x) continue;
    if (k === 'carriers' && !contract) continue;
    if (k === 'quoteWindow' && !broadcast) continue;
    out[k] = x;
  }
  return out;
}

/** The "Label: value" lines of the answers so far (a spoken answer to the AI carries them). */
export function answerLines(v: Values, fields: AssistantFormField[]): string {
  const labels = new Map(fields.map((f) => [f.key, f]));
  return Object.entries(outValues(v, fields))
    .map(([k, x]) => {
      const f = labels.get(k);
      const label = k === 'carriers' ? 'Contract carriers' : (f?.label ?? k);
      return `${label}: ${x}${f?.unit ? ' ' + f.unit : ''}`;
    })
    .join('\n');
}
