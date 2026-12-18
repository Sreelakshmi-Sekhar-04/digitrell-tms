/**
 * The shipper's side of the understanding layer. Every lookup is by the signed-in company with the same services the
 * shipper tools and screens use; consequential intents only PREPARE an existing action card (edit, cancel).
 */
import { HttpError } from '../../../errors/http-error';
import { istDateTime } from '../../../utils/date.utils';
import { TRIP_STATUSES } from '../../../constants/trip.constants';
import { CANCEL_REASONS, CANCEL_REASON_LABEL } from '../../trips/exception.service';
import { findTripIdByNumber, getTripDetail, listTrips } from '../../trips/trip.service';
import { listApprovals } from '../../approvals/approval.service';
import { savePendingAction } from '../assistant.actions';
import { cancelTripAction } from '../actions/cancel-trip.action';
import { editBookingAction } from '../actions/edit-booking.action';
import { extractDate } from './understand.rules';
import type {
  ConversationContext, Decision, Entities, EntityKey, IntentSpec, RoleHandler, TurnInput, Understanding, UnderstandOption, UnderstandRecord,
} from './understand.types';
import type { ActionDefinition, ToolContext } from '../assistant.types';

const PAGE = 6;
const MAX_PAGES = 5;
const label = (s: string) => {
  const w = s.toLowerCase().replace(/_/g, ' ');
  return w.charAt(0).toUpperCase() + w.slice(1);
};
export const STATUS_LABEL: Record<string, string> = Object.fromEntries(TRIP_STATUSES.map((s) => [s, label(s)]));
const FINISHED = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];
const ENDED = [...FINISHED, 'CANCELLED'];

const spec = (name: string, description: string, examples: string[], slots: EntityKey[], extra: Partial<IntentSpec> = {}): IntentSpec => ({
  name, description, examples, slots, required: [], consequential: false, ...extra,
});
const BOOK_SLOTS: EntityKey[] = ['pickup', 'drop', 'date', 'time', 'weight', 'weightUnit', 'material', 'packages', 'packageUnit', 'truckType', 'sourcingMode'];

const intents: IntentSpec[] = [
  spec('book_shipment', 'Book a new shipment (truck).', ['I want to send 5 tonnes of rice from Kochi to Thrissur tomorrow', 'book a truck', 'need a 20 ft container from Chennai to Bangalore on Friday'], BOOK_SLOTS, { consequential: true }),
  spec('repeat_shipment', 'Book again like a previous shipment.', ['repeat my last shipment', 'book the same as before', 'rebook SH-1043'], ['shipmentNumber', ...BOOK_SLOTS], { consequential: true }),
  spec('track_shipment', 'Where a shipment is and its status; with no number, the shipment in focus or the one on the road.', ['where is my shipment?', 'status of SH-1043', 'has the truck reached the destination?'], ['shipmentNumber', 'reference', 'status']),
  spec('list_shipments', 'List shipments, optionally by status, route or date.', ['show shipments in transit', 'any shipments from Kochi?', 'delayed shipments', 'shipments waiting for a carrier'], ['status', 'pickup', 'drop', 'date', 'material']),
  spec('view_exceptions', 'Shipments with problems: delayed, at risk, PODs to review.', ['any problems?', 'what is delayed?', 'show exceptions'], ['status', 'pickup', 'drop']),
  spec('find_carrier', "Look at the shipper's carriers.", ['show my carriers', 'which carriers do I have?'], ['note', 'pickup', 'drop']),
  spec('change_booking', 'Change a field of a placed booking (pickup date, weight, reference, notes, receiver contact).', ['change the pickup date of SH-1043 to Friday', 'make it 6 tonnes', 'update the reference to PO-77'], ['shipmentNumber', 'reference', 'field', 'value', 'date', 'weight', 'weightUnit'], { consequential: true }),
  spec('cancel_shipment', 'Cancel a placed shipment (needs a reason).', ['cancel SH-1043', 'cancel this shipment because the customer cancelled'], ['shipmentNumber', 'reference', 'note'], { consequential: true }),
  spec('view_approvals', "What is waiting for the shipper's decision.", ['any approvals waiting?', 'what do I need to approve?'], []),
];

/** `question` also carries a few keywords of the topic (the rules match the user's words against it). */
const knowledge: RoleHandler['knowledge'] = {
  contract_booking: {
    question: 'What is Contract Booking? contract rate carriers offer',
    answer: 'Contract Booking offers your shipment to the contract carriers you pick, all at once, at their agreed rates. The first carrier to accept gets it at its contract rate. If nobody accepts, you can broadcast it for quotes, send it again or cancel.',
  },
  broadcast_booking: {
    question: 'What is Broadcast Booking? quotes quote window award',
    answer: 'Broadcast sends a request for quotes to the carriers you pick. They answer within the quote window, you compare the quotes and award one. Each carrier sees only its own quote, and an award needs your approval unless the lane is set to award the lowest quote within budget.',
  },
  status_meaning: {
    question: 'What do the shipment statuses mean? in transit delivered booked awarded on hold closed cancelled',
    answer: 'Booked: placed, carriers not answered yet. Quotes received: waiting for you to award. Awarded and Truck confirmed: a carrier and truck are set. Ready for pickup: the truck is reporting to load. In transit: loaded and on the road. On hold: a problem on the road is being handled. Delivered: goods dropped, waiting for the POD. POD received and Invoiced: billing. Closed: paid. Cancelled: stopped with a reason.',
  },
  reporting_time: {
    question: 'What is the reporting time? when the truck must report at the plant',
    answer: 'The reporting time is when the truck must be at your plant to load. A booking needs it and is rejected without it.',
  },
  pod: {
    question: 'What is POD proof of delivery? hard copy',
    answer: 'The POD is the proof of delivery: the photo of the signed LR the driver sends at the drop. Your POD rule is set in Policies: digital photo accepted, hard copy required, or both (photo to bill, hard copy before payment). A shipment is ready to bill only when the rule is met.',
  },
  approvals: {
    question: 'What are approvals? what needs my approval',
    answer: "Approvals lists what waits for your decision: carrier awards, payments above your approval limit, a carrier's proposed fix for a problem on the road, and claims. Nothing involving money above your limit happens without a person approving.",
  },
  cancel_rules: {
    question: 'Can I cancel a shipment? cancellation rules',
    answer: 'You can cancel a shipment until it is delivered, with a reason. Once the goods are on the truck only the logistics head can cancel. Carriers with open offers or an award are told, and any LR is marked void.',
  },
  edit_rules: {
    question: 'Can I edit a booking? change a booking',
    answer: 'You can edit the pickup date, weight, receiver contact, reference and notes. Date and weight can change only before a carrier is awarded, and a new pickup date restarts the carrier offers. For anything else, cancel and book again.',
  },
};

const capabilities =
  'I can book a truck (new, or repeating an earlier shipment), show where a shipment is, list shipments by status, route or date, show problems such as delays, show your carriers and approvals, and prepare an edit or cancellation of a placed booking for you to confirm.';
const limits = [
  'Awarding a quote or negotiating a rate is not done in the chat: open the shipment and compare the quotes there.',
  'Only the pickup date, weight, receiver contact, reference and notes of a booking can be edited; for the pickup, drop, truck type or material, open the shipment page or cancel and book again.',
  'Adding or removing carriers, rate cards, lanes, addresses and users is done under Masters.',
  'The chat records a payment on an invoice; it does not move money.',
];

// ---------- helpers ----------

const NOT_FOUND = (n: string) => `I couldn't find shipment ${n} in your account. Check the number and try again.`;
const ALL: UnderstandOption = { label: 'All shipments', run: { kind: 'shipmentList', label: 'All', tab: 'all' } };
const BOOK: UnderstandOption = { label: 'Book a shipment', run: { kind: 'book' } };
const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type ListRow = Awaited<ReturnType<typeof listTrips>>['trips'][number];
type Detail = Awaited<ReturnType<typeof getTripDetail>>['trip'];

const route = (t: { origin: string | null; destination: string | null }) => `${t.origin ?? '?'} → ${t.destination ?? '?'}`;
const toRecord = (t: ListRow): UnderstandRecord => {
  const sub = [t.material, t.carrier].filter(Boolean).join(' · ');
  return {
    id: t.id,
    number: t.number,
    title: route(t),
    ...(sub ? { subtitle: sub } : {}),
    ...(t.nextStep ? { meta: t.nextStep } : {}),
    badge: STATUS_LABEL[t.status] ?? label(t.status),
  };
};

async function ownTrip(ctx: ToolContext, number: string): Promise<Detail | null> {
  try {
    const id = await findTripIdByNumber(ctx.companyId, number);
    return (await getTripDetail(ctx.companyId, ctx.user.role, id)).trip;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

/** The context after this turn: pending is dropped unless the decision sets it again. */
const withContext = (turn: TurnInput, intent: string, patch: Partial<ConversationContext> = {}): ConversationContext => {
  const { pending: _dropped, ...rest } = turn.context;
  return { ...rest, ...patch, lastIntent: intent };
};
const pendingOf = (intent: string, entities: Entities, missing: EntityKey[]) => ({ intent, entities, missing });

/** A booking sentence the guided booking can read, rebuilt from merged details (after a correction). */
export function bookText(e: Entities): string {
  const parts = ['Book a truck'];
  if (e.weight) parts.push(`for ${e.weight} ${e.weightUnit ?? 'tonnes'}${e.material ? ` of ${e.material}` : ''}`);
  else if (e.material) parts.push(`for ${e.material}`);
  if (e.packages) parts.push(`${e.packages} ${e.packageUnit ?? 'Cartons'}`);
  if (e.pickup) parts.push(`from ${e.pickup}`);
  if (e.drop) parts.push(`to ${e.drop}`);
  if (e.date) parts.push(`on ${e.date}`);
  if (e.time) parts.push(`reporting at ${e.time}`);
  if (e.truckType) parts.push(`in a ${e.truckType}`);
  if (e.sourcingMode) parts.push(e.sourcingMode);
  return parts.join(' ');
}

// ---------- decisions ----------

/** The trip list filters for a status word: a Home view or a tab of the Shipments page. */
function filterFor(status?: string): { tab?: string; view?: string; name: string } {
  switch (status) {
    case 'in_transit': return { tab: 'transit', name: 'in transit' };
    case 'delayed': return { view: 'delayed', name: 'delayed' };
    case 'at_risk': return { view: 'at_risk', name: 'at risk' };
    case 'arriving_today': return { view: 'arriving_today', name: 'arriving today' };
    case 'pods_pending': return { view: 'pods_pending', name: 'with a POD to review' };
    case 'exceptions': return { view: 'exceptions', name: 'with problems' };
    case 'waiting': return { tab: 'waiting', name: 'waiting for a carrier' };
    case 'needs_action': return { tab: 'action', name: 'needing your action' };
    case 'delivered': return { tab: 'delivered', name: 'delivered' };
    case 'closed': return { tab: 'closed', name: 'closed or cancelled' };
    default: return { tab: 'all', name: '' };
  }
}

/** Pages of the company's trips until `need` rows are in hand (or the list ends); route and date filters apply to what was fetched. */
async function fetchTrips(companyId: string, f: { tab?: string; view?: string }, e: Entities, need: number) {
  const q = e.pickup ?? e.drop ?? e.material ?? '';
  const post = !!(e.date || (e.pickup && e.drop));
  const rows: ListRow[] = [];
  let total = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const r = await listTrips(companyId, { tab: f.tab ?? 'all', q, laneId: '', days: 0, page, view: f.view ?? '' });
    rows.push(...r.trips);
    total = r.total;
    if (!r.trips.length || rows.length >= total || (!post && rows.length >= need)) break;
  }
  if (!post) return { rows, total };
  const has = (v: string | null, w?: string) => !w || (v ?? '').toLowerCase().includes(w.toLowerCase());
  const kept = rows.filter((t) => has(t.origin, e.pickup) && has(t.destination, e.drop) && (!e.date || t.pickupDate === e.date));
  return { rows: kept, total: kept.length };
}

async function listDecision(turn: TurnInput, u: Understanding, offset: number): Promise<Decision> {
  const e = u.entities;
  const isExc = u.intent === 'view_exceptions';
  const f = filterFor(e.status ?? (isExc ? 'exceptions' : undefined));
  const { rows, total } = await fetchTrips(turn.ctx.companyId, f, e, offset + PAGE);
  const bits = [f.name, e.pickup ? `from ${e.pickup}` : '', e.drop ? `to ${e.drop}` : '', e.date ? `picking up on ${e.date}` : '', e.material ? `of ${e.material}` : ''].filter(Boolean);
  const desc = bits.length ? ` ${bits.join(' ')}` : '';
  const slice = rows.slice(offset, offset + PAGE);
  if (!slice.length) {
    const none = offset ? 'That is all of them.' : isExc && !e.status ? 'No shipments have problems right now.' : `You have no shipments${desc}.`;
    return { next: 'answer', reply: none, options: [ALL, BOOK], context: withContext(turn, u.intent) };
  }
  const left = total - offset - slice.length;
  const reply = `${offset ? 'More shipments' : count(total, 'shipment')}${desc}:${left > 0 ? ` ${left} more after these.` : ''}`.trim();
  const options: UnderstandOption[] = [];
  if (left > 0) options.push({ label: 'Show more', say: 'show more' });
  options.push({ label: 'Open the full list', run: { kind: 'shipmentList', label: f.name ? label(f.name) : 'All', ...(f.view ? { view: f.view } : { tab: f.tab ?? 'all' }) } });
  return {
    next: 'retrieve',
    reply,
    records: slice.map(toRecord),
    options: options.slice(0, 2),
    context: withContext(turn, u.intent, { lastList: { intent: u.intent, numbers: slice.map((t) => t.number), offset: offset + slice.length, entities: e } }),
  };
}

function lineFor(t: Detail, asked?: string): string {
  const state = (STATUS_LABEL[t.status] ?? label(t.status)).toLowerCase();
  const parts: string[] = [];
  if (asked === 'reached_drop')
    parts.push(FINISHED.includes(t.status) ? `Yes, ${t.number} (${route(t)}) has reached the drop and shows as ${state}.` : `Not yet. ${t.number} (${route(t)}) is ${state}.`);
  else parts.push(`${t.number} (${route(t)}) is ${state}${t.carrier ? ` with ${t.carrier}` : ''}.`);
  if (t.truck?.number) parts.push(`Truck ${t.truck.number}.`);
  if (t.status === 'IN_TRANSIT' || t.status === 'READY_FOR_PICKUP') {
    if (t.lastLocation) parts.push(`Last location: ${t.lastLocation}.`);
    if (t.eta) parts.push(`ETA ${istDateTime(t.eta)}.`);
  } else if (t.nextStep && t.nextStep !== '—') parts.push(`Next: ${t.nextStep}.`);
  return parts.join(' ');
}

async function trackDecision(turn: TurnInput, u: Understanding): Promise<Decision> {
  const n = u.entities.shipmentNumber ?? turn.context.focus?.number;
  const found = async (num: string): Promise<Decision> => {
    const t = await ownTrip(turn.ctx, num);
    if (!t) return { next: 'answer', reply: NOT_FOUND(num), options: [ALL, BOOK], context: withContext(turn, u.intent, { focus: undefined }) };
    return { next: 'workflow', reply: lineFor(t, u.entities.status), run: { kind: 'shipment', id: t.id }, context: withContext(turn, u.intent, { focus: { number: t.number } }) };
  };
  if (n) return found(n);
  // The trucks on the road first; with none, the shipments on their way to pickup.
  const road = (await fetchTrips(turn.ctx.companyId, { view: 'in_transit' }, {}, PAGE + 1)).rows;
  const rows = road.length ? road : (await fetchTrips(turn.ctx.companyId, { tab: 'transit' }, {}, PAGE + 1)).rows;
  if (rows.length === 1) return found(rows[0].number);
  if (rows.length > 1) {
    const shown = rows.slice(0, PAGE);
    return {
      next: 'clarify',
      reply: 'Which shipment?',
      records: shown.map(toRecord),
      ambiguous: true,
      context: withContext(turn, u.intent, {
        pending: pendingOf('track_shipment', u.entities, ['shipmentNumber']),
        lastList: { intent: 'track_shipment', numbers: shown.map((t) => t.number), offset: 0, entities: {} },
      }),
    };
  }
  return { next: 'answer', reply: 'You have no shipments on the road right now.', options: [ALL, BOOK], context: withContext(turn, u.intent) };
}

/** "Which shipment?" as a clarify with the shipper's own recent open shipments. */
async function whichShipment(turn: TurnInput, u: Understanding, verb: string): Promise<Decision> {
  const { rows } = await fetchTrips(turn.ctx.companyId, { tab: 'all' }, {}, PAGE * 2);
  const open = rows.filter((t) => !ENDED.includes(t.status)).slice(0, PAGE);
  if (!open.length) return { next: 'answer', reply: `You have no open shipments to ${verb}.`, options: [ALL, BOOK], context: withContext(turn, u.intent) };
  return {
    next: 'clarify',
    reply: `Which shipment do you want to ${verb}?`,
    records: open.map(toRecord),
    ambiguous: true,
    context: withContext(turn, u.intent, {
      pending: pendingOf(u.intent, u.entities, ['shipmentNumber']),
      lastList: { intent: u.intent, numbers: open.map((t) => t.number), offset: 0, entities: {} },
    }),
  };
}

/** The actions' messages are written for the AI; say them to the user. */
const forUser = (m: string) => m.replace(/\bAsk the user to /gi, 'Please ').replace(/\bAsk the user for /gi, 'Please give ').replace(/;?\s*ask (the user )?[^.]*$/i, '.');

async function prepareCard(turn: TurnInput, u: Understanding, def: ActionDefinition, args: Record<string, unknown>, number: string, said: string): Promise<Decision> {
  const run: ToolContext = { ...turn.ctx, trips: new Map(), conversationId: turn.conversationId, userText: turn.message };
  const focus = { focus: { number } };
  let prepared: Awaited<ReturnType<ActionDefinition['prepare']>>;
  try {
    prepared = await def.prepare(run, args);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    if (e.status === 404) return { next: 'answer', reply: NOT_FOUND(number), options: [ALL], context: withContext(turn, u.intent) };
    return { next: 'answer', reply: forUser(e.message), options: [ALL], context: withContext(turn, u.intent, focus) };
  }
  if ('payload' in prepared) {
    const action = await savePendingAction(run, def, prepared);
    return { next: 'confirm', reply: said, action, needsConfirmation: true, context: withContext(turn, u.intent, focus) };
  }
  const why = prepared.error ?? (prepared.problems ?? []).map((p) => (typeof p.problem === 'string' ? p.problem : '')).filter(Boolean).join(' ');
  return { next: 'answer', reply: `I couldn't prepare that. ${forUser(why || 'Something is missing.')}`, context: withContext(turn, u.intent, focus) };
}

const EDIT_FIELDS: Record<string, 'pickupDate' | 'weightTonnes' | 'reference' | 'notes' | 'receiverContact'> = {
  date: 'pickupDate', pickupdate: 'pickupDate', weight: 'weightTonnes', reference: 'reference', ref: 'reference',
  notes: 'notes', note: 'notes', receiver: 'receiverContact', receivercontact: 'receiverContact', contact: 'receiverContact',
};

async function changeDecision(turn: TurnInput, u: Understanding): Promise<Decision> {
  const e = u.entities;
  const number = e.shipmentNumber ?? turn.context.focus?.number;
  if (!number) return whichShipment(turn, u, 'change');
  const trip = await ownTrip(turn.ctx, number);
  if (!trip) return { next: 'answer', reply: NOT_FOUND(number), options: [ALL], context: withContext(turn, u.intent) };
  const focus = { focus: { number: trip.number } };
  const fieldKey = e.field ? EDIT_FIELDS[e.field.replace(/_/g, '')] : undefined;
  if (e.field && !fieldKey && !e.date && !e.weight) {
    return {
      next: 'answer',
      reply: `I can't change the ${e.field.replace(/_/g, ' ')} of a placed booking here. Only the pickup date, weight, receiver contact, reference and notes can be edited. You can open the shipment, or cancel it and book again.`,
      href: `/shipments/${trip.id}`,
      options: [{ label: 'Open the shipment', run: { kind: 'shipment', id: trip.id } }],
      context: withContext(turn, u.intent, focus),
    };
  }
  const args: Record<string, unknown> = { trip: number };
  const tonnes = e.weight ? (e.weightUnit === 'kg' ? e.weight / 1000 : e.weightUnit === 'pounds' ? e.weight * 0.000453592 : e.weight) : undefined;
  const date = e.date ?? (fieldKey === 'pickupDate' && e.value ? extractDate(e.value) : undefined);
  if (date) args.pickupDate = date;
  if (tonnes) args.weightTonnes = Math.round(tonnes * 1000) / 1000;
  else if (fieldKey === 'weightTonnes' && e.value && Number.isFinite(Number(e.value))) args.weightTonnes = Number(e.value);
  if (e.value && (fieldKey === 'reference' || fieldKey === 'notes' || fieldKey === 'receiverContact')) args[fieldKey] = e.value;
  if (Object.keys(args).length === 1) {
    return {
      next: 'clarify',
      reply: `What should I change on ${trip.number}: the pickup date or the weight? The reference and notes can change too.`,
      options: [{ label: 'Pickup date', say: 'change the pickup date' }, { label: 'Weight', say: 'change the weight' }],
      context: withContext(turn, u.intent, { ...focus, pending: pendingOf(u.intent, { ...e, shipmentNumber: trip.number }, ['value']) }),
    };
  }
  return prepareCard(turn, u, editBookingAction, args, trip.number, `Here is the change for ${trip.number}. Check the card and press Save changes; nothing changes until then.`);
}

/** Maps what the user said about why to one of the app's cancel reasons. */
function reasonFrom(text?: string): { reason: string; note?: string } | null {
  if (!text) return null;
  const t = text.toLowerCase();
  if (/quote/.test(t)) return { reason: 'NO_SUITABLE_QUOTE' };
  if (/wrong|mistake|rebook|error/.test(t)) return { reason: 'WRONG_DETAILS' };
  if (/customer|order (was )?cancel/.test(t)) return { reason: 'ORDER_CANCELLED' };
  if (/another mode|other mode|vendor|moved/.test(t)) return { reason: 'OTHER_MODE' };
  return { reason: 'OTHER', note: text };
}

async function cancelDecision(turn: TurnInput, u: Understanding): Promise<Decision> {
  const e = u.entities;
  const number = e.shipmentNumber ?? turn.context.focus?.number;
  if (!number) return whichShipment(turn, u, 'cancel');
  const trip = await ownTrip(turn.ctx, number);
  if (!trip) return { next: 'answer', reply: NOT_FOUND(number), options: [ALL], context: withContext(turn, u.intent) };
  const r = reasonFrom(e.note);
  if (!r) {
    return {
      next: 'clarify',
      reply: `Why are you cancelling ${trip.number}? Pick a reason or tell me.`,
      options: [CANCEL_REASONS[0], CANCEL_REASONS[3]].map((c) => ({ label: CANCEL_REASON_LABEL[c], say: CANCEL_REASON_LABEL[c] })),
      context: withContext(turn, u.intent, { focus: { number: trip.number }, pending: pendingOf(u.intent, { ...e, shipmentNumber: trip.number }, ['note']) }),
    };
  }
  return prepareCard(turn, u, cancelTripAction, { trip: number, reason: r.reason, ...(r.note ? { note: r.note } : {}) }, trip.number, `Here is the cancellation for ${trip.number}. Check the card and press Cancel shipment; it cannot be undone.`);
}

async function approvalsDecision(turn: TurnInput, u: Understanding): Promise<Decision> {
  const items = await listApprovals(turn.ctx.companyId);
  if (!items.length) return { next: 'answer', reply: 'Nothing is waiting for your approval.', options: [ALL], context: withContext(turn, u.intent) };
  const top = items.slice(0, 3).map((a) => `${a.kindLabel} for ${a.ref}`).join('; ');
  return { next: 'retrieve', reply: `${count(items.length, 'item')} waiting for your decision: ${top}${items.length > 3 ? ' and more' : ''}.`, href: '/approvals', context: withContext(turn, u.intent) };
}

const CORRECTING = /instead|change|make it|use |it'?s|i meant|should be/i;

async function decide(turn: TurnInput, u0: Understanding): Promise<Decision> {
  let u = u0;
  // "show more" continues the last list; "yes" continues the pending workflow (a pending card is confirmed by its button).
  if (u.intent === 'show_more') {
    const l = turn.context.lastList;
    if (!l || (l.intent !== 'list_shipments' && l.intent !== 'view_exceptions'))
      return { next: 'answer', reply: 'There is no list to continue. Ask for your shipments or problems first.', options: [ALL], context: withContext(turn, 'show_more') };
    return listDecision(turn, { ...u, intent: l.intent, entities: l.entities }, l.offset);
  }
  if (u.intent === 'confirm') {
    const p = turn.context.pending;
    if (!p) return { next: 'chat', reply: '' };
    u = { ...u, intent: p.intent, entities: { ...p.entities, ...u.entities } };
  }
  switch (u.intent) {
    case 'book_shipment':
    case 'repeat_shipment': {
      // After a correction the sentence is rebuilt from the merged details; a fresh request passes the user's own words.
      const corrected = turn.context.pending?.intent === u.intent && CORRECTING.test(turn.message);
      return {
        next: 'workflow',
        reply: u.intent === 'repeat_shipment' ? "Sure, let's repeat an earlier shipment." : "Sure, I'll start that booking with what you told me.",
        run: { kind: 'book', text: corrected ? bookText(u.entities) : turn.message, ...(u.intent === 'repeat_shipment' ? { start: 'repeat' as const } : {}) },
        context: withContext(turn, u.intent, { pending: pendingOf(u.intent, u.entities, []) }),
      };
    }
    case 'track_shipment': return trackDecision(turn, u);
    case 'list_shipments':
    case 'view_exceptions': return listDecision(turn, u, 0);
    case 'find_carrier':
      return { next: 'retrieve', reply: 'Here are your carriers.', run: u.entities.note ? { kind: 'carrierList', q: u.entities.note } : { kind: 'carriers' }, context: withContext(turn, u.intent) };
    case 'change_booking': return changeDecision(turn, u);
    case 'cancel_shipment': return cancelDecision(turn, u);
    case 'view_approvals': return approvalsDecision(turn, u);
    default: return { next: 'chat', reply: '' };
  }
}

/** The text rules for the shipper's intents (the model path does not use these). */
function classify(text: string, e: Entities, ctx: ConversationContext): string | null {
  const t = text.toLowerCase();
  const hasNo = !!(e.shipmentNumber || e.reference);
  const many = /\b(shipments|bookings|loads|trips|deliveries|orders)\b/.test(t);
  const bookVerb = /\b(book|send|ship|move|transport|carry|dispatch|need|want|require|arrange|get)\b/.test(t);
  if (/\b(negotiat\w*|haggle|bargain|refund|add (a |an )?(new )?(carrier|user|lane|address)|remove (a )?carrier|rate card|(change|lower|reduce) (the )?(price|rate|amount))\b/.test(t)) return 'unsupported';
  if (/\bcancel\b/.test(t) && (hasNo || ctx.focus || /\b(shipment|booking|trip|load|order)\b/.test(t))) return 'cancel_shipment';
  if (/\b(change|edit|update|modify|reschedule|postpone|prepone)\b/.test(t) && (hasNo || /\b(booking|shipment|date|weight|reference|notes?|receiver|pick ?up|drop)\b/.test(t))) return 'change_booking';
  if (/\b(repeat|rebook|same as|same shipment|same again|book again|again like|like (the )?last)\b/.test(t)) return 'repeat_shipment';
  if (/\bapprovals?\b|\bwaiting for (my )?(approval|decision)|\bto approve\b/.test(t)) return 'view_approvals';
  if (bookVerb && !hasNo && !/\b(show|list|see|view|which|how many)\b/.test(t) && !/\bshipments? (from|to)\b/.test(t) && (e.weight || e.material || (e.pickup && e.drop) || (e.pickup && !many))) return 'book_shipment';
  if (/\b(exceptions?|problems?|issues?|trouble|at risk)\b/.test(t) || (/\bdelays?\b/.test(t) && !many)) return 'view_exceptions';
  if (!hasNo && /\b(carriers?|transporters?)\b/.test(t)) return 'find_carrier';
  const trackWords = /\b(track|where('?s| is| are)?|status|location|eta|reached|arrive[ds]?|how far|has the truck|has it|is it|when will|which truck|is the truck)\b/.test(t);
  if ((hasNo || trackWords) && !many) return 'track_shipment';
  if ((/\b(show|list|see|view|display|give|get|find|check|any|are there|which|how many|my)\b/.test(t) && many) || (e.status && many) || /\bshipments? (from|to|on|for)\b/.test(t) || trackWords) return 'list_shipments';
  if (bookVerb && /\b(truck|lorry|vehicle|shipment|load|consignment)\b/.test(t)) return 'book_shipment';
  return null;
}

export const shipperHandler: RoleHandler = { role: 'SHIPPER', intents, capabilities, limits, knowledge, classify, decide };
