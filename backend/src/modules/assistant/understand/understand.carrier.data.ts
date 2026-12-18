/**
 * Carrier handler helpers: the carrier's own loads (same company-scoped services the screens and tools use), filters,
 * records, target resolution and preparing an existing carrier action as a card. Nothing here executes an action.
 */
import { HttpError } from '../../../errors/http-error';
import { tripHealth, type TripHealth } from '../../insights/trip-health';
import { RANK } from '../../carrier/loads/load.constants';
import { summary } from '../../carrier/loads/load.mapper';
import { loadExtras, myTrips, syncOpen, type CarrierTrip } from '../../carrier/loads/load.service';
import { savePendingAction } from '../assistant.actions';
import type { ToolContext } from '../assistant.types';
import { CARRIER_ACTIONS } from '../actions/carrier.index';
import type {
  ConversationContext,
  Decision,
  Entities,
  EntityKey,
  TurnInput,
  UnderstandOption,
  UnderstandRecord,
} from './understand.types';

export const PAGE = 6;
const DONE = ['CLOSED', 'CANCELLED'];

export type Row = { s: ReturnType<typeof summary>; t: CarrierTrip; health: TripHealth | null };

const toRow = (t: CarrierTrip, companyId: string, extras: Awaited<ReturnType<typeof loadExtras>>): Row => ({
  t,
  s: summary(t, companyId, extras),
  health: t.carrierId === companyId && !DONE.includes(t.status) ? tripHealth(t).health : null,
});

/** The carrier's loads (offered to it or won), most urgent first. */
export async function myRows(companyId: string): Promise<Row[]> {
  await syncOpen();
  const trips = await myTrips(companyId, {}, 200);
  const extras = await loadExtras(trips.map((t) => t.id));
  return trips.map((t) => toRow(t, companyId, extras)).sort((a, b) => RANK[a.s.group] - RANK[b.s.group]);
}

/** One load by number, when it is the company's own (offered to it or won). Else undefined: "not found". */
export async function rowByNumber(companyId: string, rows: Row[], number: string): Promise<Row | undefined> {
  const n = number.trim().toLowerCase();
  const hit = rows.find((r) => r.s.number.toLowerCase() === n);
  if (hit) return hit;
  const [t] = await myTrips(companyId, { number: { equals: number.trim(), mode: 'insensitive' } });
  return t ? toRow(t, companyId, await loadExtras([t.id])) : undefined;
}

const norm = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function applyFilters(rows: Row[], e: Entities): Row[] {
  return rows.filter(
    ({ s }) =>
      (!e.pickup || norm(s.origin).includes(norm(e.pickup))) &&
      (!e.drop || norm(s.destination).includes(norm(e.drop))) &&
      (!e.date || s.pickupDate === e.date) &&
      (!e.truckType || norm(s.truckType).includes(norm(e.truckType))),
  );
}

export const hasFilter = (e: Entities) => !!(e.pickup || e.drop || e.date || e.truckType);

export const routeOf = (s: Row['s']) => `${s.origin ?? '?'} to ${s.destination ?? '?'}`;

export function toRecord(r: Row): UnderstandRecord {
  // The truck is the carrier's own, shown only once the shipment is won (a trip row has it only then).
  const truck = ['offer', 'quoted', 'accepted', 'closedRequest'].includes(r.s.panel) ? null : r.t.truckNumber;
  return {
    id: r.s.id,
    number: r.s.number,
    title: routeOf(r.s),
    subtitle: [r.s.shipper, r.s.pickupDate, truck].filter(Boolean).join(' · '),
    badge: r.s.label,
  };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The context after a turn: pending cleared unless given, focus and last list updated. */
export function nextContext(
  turn: TurnInput,
  intent: string,
  patch: Partial<ConversationContext> = {},
): ConversationContext {
  return { ...turn.context, pending: undefined, ...patch, lastIntent: intent };
}

export const pendingFor = (intent: string, entities: Entities, missing: EntityKey[]) => ({ intent, entities, missing });

/** A page of records (≤6) with lastList kept so "show more" and "the first one" work. */
export function listDecision(
  turn: TurnInput,
  intent: string,
  entities: Entities,
  rows: Row[],
  offset: number,
  header: string,
  extraOptions: UnderstandOption[] = [],
): Decision {
  const page = rows.slice(offset, offset + PAGE);
  const end = offset + page.length;
  const more = rows.length - end;
  const options: UnderstandOption[] = [...extraOptions];
  if (more > 0) options.unshift({ label: `Show ${more} more`, say: 'show more' });
  return {
    next: 'retrieve',
    reply: more > 0 ? `${header} Showing ${end} of ${rows.length}.` : header,
    records: page.map(toRecord),
    options: options.slice(0, 2),
    context: nextContext(turn, intent, {
      lastList: { intent, numbers: page.map((r) => r.s.number), offset: end, entities },
    }),
  };
}

/** The actions' messages are written for the AI ("Ask the user for..."); the chat says them to the user. */
export const forUser = (m: string) =>
  m
    .replace(/\bAsk the user to /gi, 'Please ')
    .replace(/\bAsk the user for /gi, 'Please give ')
    .replace(/;?\s*(ask|offer) (the user )?[^.]*$/i, '.')
    .replace(/\.\.$/, '.');

/**
 * Prepares an existing carrier action as a card (never confirms). A refused role, a wrong stage or a missing
 * detail comes back as the action's own words.
 */
export async function prepareCard(
  turn: TurnInput,
  intent: string,
  kind: string,
  args: Record<string, string | number | boolean>,
  focusNumber: string,
  retry?: { entities: Entities; missing: EntityKey[] },
): Promise<Decision> {
  const def = CARRIER_ACTIONS.find((a) => a.kind === kind);
  if (!def) return { next: 'answer', reply: 'That is not available in the chat.' };
  const run: ToolContext = {
    ...turn.ctx,
    conversationId: turn.conversationId,
    trips: new Map(),
    attachments: turn.ctx.attachments ?? [],
    userText: turn.message,
  };
  const keep = nextContext(turn, intent, { focus: { number: focusNumber } });
  let prepared: Awaited<ReturnType<typeof def.prepare>>;
  try {
    prepared = await def.prepare(run, args);
  } catch (e) {
    if (e instanceof HttpError && e.status !== 401) return { next: 'answer', reply: forUser(e.message), context: keep };
    throw e;
  }
  if ('payload' in prepared) {
    const action = await savePendingAction(run, def, prepared);
    return {
      next: 'confirm',
      reply: `Here is the card for ${focusNumber}. Press ${def.confirmLabel} to confirm. Nothing changes until then.`,
      action,
      needsConfirmation: true,
      context: keep,
    };
  }
  const problems = prepared.problems ?? [];
  const choices = problems.flatMap((p) => (Array.isArray(p.options) ? p.options.map(String) : []));
  const said = problems
    .map((p) => (typeof p.problem === 'string' ? forUser(p.problem) : ''))
    .filter(Boolean)
    .join(' ');
  const text = forUser(prepared.error ?? (said || 'That could not be prepared.'));
  return {
    next: choices.length ? 'clarify' : 'answer',
    reply: text,
    options: choices.slice(0, 2).map((label) => ({ label, say: label })),
    ambiguous: choices.length > 0,
    context: retry
      ? { ...keep, pending: pendingFor(intent, retry.entities, retry.missing) }
      : keep,
  };
}

export const NOT_FOUND = (n: string) => `No shipment ${n} found for your company.`;
