/**
 * Guided (click-first) booking in the chat. The chat's "Book a shipment" option shows a grouped form built from
 * the company's master data, and its answers are prepared by the same CREATE_BOOKING action the AI uses: same
 * validation, lane lookup, preview, stored card, Confirm, stale check and audit. Nothing is created here; the
 * user still presses Confirm booking on the card.
 */
import { prisma } from '../../lib/prisma';
import { badRequest, forbidden, notFound } from '../../errors/http-error';
import { laneInfo } from '../trips/booking.service';
import {
  bookingSuggestions,
  bookingTemplates,
  MAX_TEMPLATES,
  type BookingSuggestions,
  type BookingTemplate,
} from '../trips/booking-templates.service';
import { activeContracts, routeAvailability } from '../trips/availability.service';
import { getPolicy } from '../policies/policy.service';
import { bodyTypeNames, listVehicleTypes, truckTypeNames } from '../masters/vehicle-type.service';
import { capacityLeftText } from '../masters/capacity.service';
import { createBookingAction } from './actions/create-booking.action';
import { savePendingAction } from './assistant.actions';
import { GENERAL_CHAT_MARK } from './assistant.trips';
import { buildForm, MAX_PLACES, type FormField, type FormView } from './assistant.forms';
import {
  availableModes,
  bookingLead,
  carrierOption,
  MODE_LABEL,
  nextPickupSlots,
  type PickupSlot,
  noCarrierMessage,
  parseMode,
  parseUnit,
  QUOTE_WINDOWS,
  toTonnes,
  windowLabel,
  type Mode,
} from './assistant.booking';
import { TITLE_LENGTH } from './assistant.constants';
import { checkUsage } from './assistant.limits';
import { matchAddress, str, where } from './tools/booking.tools';
import type { ActionView, ToolContext } from './assistant.types';

export const GUIDED_BOOKING_TITLE = 'Book a shipment';
const MAX_VALUE = 200;
/** The ticked carriers travel as one ", "-joined value: room for every carrier a lane can list. */
const MAX_CARRIERS_VALUE = 4000;

/** The booking fields in the order the chat groups them (route, schedule, truck and cargo, carrier search). */
const REQUIRED_FIELDS = [
  { key: 'pickup', label: 'Pickup', kind: 'choice', source: 'pickupAddress' },
  { key: 'drop', label: 'Drop', kind: 'choice', source: 'dropAddress' },
  { key: 'pickupDate', label: 'Pickup date', kind: 'date' },
  { key: 'reportingAt', label: 'Reporting time', kind: 'datetime' },
  { key: 'truckType', label: 'Truck type', kind: 'choice', source: 'truckType' },
  { key: 'material', label: 'Material', kind: 'choice', source: 'material' },
  { key: 'packageQty', label: 'Packages', kind: 'number' },
  { key: 'packageUnit', label: 'Package unit', kind: 'choice', source: 'packageUnit' },
  { key: 'weight', label: 'Weight', kind: 'number' },
  // The booking page starts in tonnes too; the user can switch.
  { key: 'weightUnit', label: 'Weight unit', kind: 'choice', source: 'weightUnit', value: 'tonnes' },
  { key: 'sourcingMode', label: 'How to find a carrier', kind: 'choice', source: 'sourcingMode' },
];

/** Optional details, as on the booking page. Added after buildForm (which caps a model's form at 12 fields). */
const optionalFields = (): FormField[] => [
  // The BodyType master; left out when it has no rows.
  ...(bodyTypeNames().length
    ? [{ key: 'bodyType', label: 'Body type', kind: 'choice' as const, options: bodyTypeNames(), required: false }]
    : []),
  {
    key: 'quoteWindow',
    label: 'Carrier response time',
    kind: 'choice',
    options: QUOTE_WINDOWS.map(windowLabel),
    required: false,
  },
  { key: 'budget', label: 'Budget', kind: 'number', unit: '₹', required: false },
  { key: 'reference', label: 'Reference', kind: 'text', required: false },
  { key: 'deliveryOrderNo', label: 'Delivery order no.', kind: 'text', required: false },
  { key: 'receiverContact', label: 'Receiver contact', kind: 'text', required: false },
  { key: 'notes', label: 'Notes', kind: 'text', required: false },
];

export interface RecentPrefill {
  label: string;
  values: Record<string, string | number>;
  /** What the template card shows. */
  card?: {
    number: string;
    route: string;
    lane: string;
    bookedAt: string;
    carrier: string | null;
    method: string | null;
    goods: string;
    times: number;
  };
  /** The contract carrier of that shipment: ticked again only if it still has a rate for the new date. */
  carrierId?: string | null;
  /** Its usual reporting time (HH:mm, India), for the suggested date and time. */
  usualTime?: string | null;
}

/** "kochi → bengaluru" shown as "Kochi → Bengaluru": the label only, the booking values are untouched. */
const titleCase = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/(^|[\s(-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
const prettyLane = (lane: string | null | undefined) =>
  lane ? lane.split('→').map((part) => titleCase(part)).join(' → ') : lane;

const onlyShippers = (ctx: ToolContext) => {
  if (ctx.user.companyType !== 'SHIPPER') throw forbidden('Booking is for shipper users.');
};

/** The grouped booking form with this company's options, and its last few different shipments to prefill it. */
export async function guidedBookingForm(
  ctx: ToolContext,
): Promise<{ form: FormView; recent: RecentPrefill[]; suggestions: ChatSuggestions; slots: PickupSlot[] }> {
  onlyShippers(ctx);
  const built = await buildForm(ctx, { title: GUIDED_BOOKING_TITLE, fields: REQUIRED_FIELDS }, MAX_PLACES);
  if (!built) throw notFound('The booking form could not be prepared.');
  const form: FormView = { ...built, fields: [...built.fields, ...optionalFields()] };
  const field = (k: string) => form.fields.find((f) => f.key === k);

  // A truck's capacity next to its name.
  const truck = field('truckType');
  if (truck?.options) {
    const { truckTypes } = await listVehicleTypes();
    const hints = Object.fromEntries(
      truckTypes.filter((t) => t.capacity && truck.options!.includes(t.name)).map((t) => [t.name, t.capacity as string]),
    );
    if (Object.keys(hints).length) truck.optionHints = hints;
  }

  const [{ recent }, habits] = await Promise.all([
    bookingTemplates(ctx.companyId, { limit: CHAT_TEMPLATES }),
    bookingSuggestions(ctx.companyId),
  ]);
  // The places of the latest shipments, newest first, as one-tap choices (only ones the lists offer).
  for (const [key, side] of [['pickup', 'pickup'], ['drop', 'drop']] as const) {
    const f = field(key);
    const labels = recent.map((r) => placeLabel(r, side));
    const picks = [...new Set(labels)].filter((l) => f?.options?.includes(l)).slice(0, 3);
    if (f && picks.length) f.recentOptions = picks;
  }
  return { form, recent: recent.map(toPrefill), suggestions: chatSuggestions(habits), slots: nextPickupSlots() };
}

/** Templates matching typed words (reference, place, truck, goods, carrier), for the chat's "Repeat a previous shipment". */
export async function guidedBookingTemplates(ctx: ToolContext, q: string): Promise<{ recent: RecentPrefill[] }> {
  onlyShippers(ctx);
  const { recent } = await bookingTemplates(ctx.companyId, { q: q.slice(0, 80), limit: CHAT_TEMPLATES });
  return { recent: recent.map(toPrefill) };
}

/** How many past bookings of a route the chat offers once pickup and drop are chosen. */
const ROUTE_SUGGESTIONS = 3;

/**
 * Past bookings between the chosen pickup and drop (the form's own labels), newest first, one per goods and weight.
 * Empty when a place is not one of this company's addresses or nothing was booked there.
 */
export async function guidedRouteTemplates(ctx: ToolContext, pickupText: string, dropText: string): Promise<{ recent: RecentPrefill[] }> {
  onlyShippers(ctx);
  if (!pickupText.trim() || !dropText.trim()) return { recent: [] };
  const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const pickup = matchAddress(rows.filter((a) => a.kind !== 'DROP'), pickupText.slice(0, MAX_VALUE)).address;
  const drop = matchAddress(rows.filter((a) => a.kind !== 'PICKUP'), dropText.slice(0, MAX_VALUE)).address;
  if (!pickup || !drop) return { recent: [] };
  const { recent } = await bookingTemplates(ctx.companyId, {
    route: { pickupAddressId: pickup.id, dropAddressId: drop.id },
    limit: MAX_TEMPLATES,
  });
  const seen = new Set<string>();
  const different = recent.map(toPrefill).filter((r) => {
    const key = `${String(r.values.material).toLowerCase()}|${r.values.weight ?? ''}`;
    return !seen.has(key) && !!seen.add(key);
  });
  return { recent: different.slice(0, ROUTE_SUGGESTIONS) };
}

/** How many templates the chat lists (two shown, the rest under More options with a filter). */
const CHAT_TEMPLATES = 12;
const placeLabel = (t: BookingTemplate, side: 'pickup' | 'drop') =>
  side === 'pickup' ? `${t.pickupName}, ${t.pickupCity}` : `${t.dropName}, ${t.dropCity}`;
const MODE_WORD: Record<string, string> = { CONTRACT: 'Contract', BROADCAST: 'Broadcast' };

/** One template as the chat shows it (a compact card) and the values it fills. Date, time and notes are never copied. */
function toPrefill(t: BookingTemplate): RecentPrefill {
  const material = t.materials[0];
  const materialName = material?.name ?? t.material.split(',')[0]!.trim();
  // The truck and packages are booked again but never shown in the shipper's chat.
  const goods = [materialName, t.weightTonnes ? `${t.weightTonnes} t` : '']
    .filter(Boolean)
    .join(', ');
  return {
    label: [prettyLane(t.lane), materialName].filter(Boolean).join(' · '),
    values: {
      pickup: placeLabel(t, 'pickup'),
      drop: placeLabel(t, 'drop'),
      truckType: t.truckType,
      material: materialName,
      ...(material ? { packageUnit: material.packageUnit, packageQty: material.packageQty } : {}),
      ...(t.weightTonnes ? { weight: t.weightTonnes, weightUnit: 'tonnes' } : {}),
      ...(t.bodyType && bodyTypeNames().includes(t.bodyType) ? { bodyType: t.bodyType } : {}),
      ...(t.receiverContact ? { receiverContact: t.receiverContact } : {}),
    },
    card: {
      number: t.number,
      route: `${t.pickupName} → ${t.dropName}`,
      lane: prettyLane(t.lane) ?? t.lane,
      bookedAt: t.lastBooked.toISOString(),
      carrier: t.carrierName,
      method: t.sourcingMode ? MODE_WORD[t.sourcingMode]! : null,
      goods,
      times: t.times,
    },
    carrierId: t.sourcingMode === 'CONTRACT' ? t.carrierId : null,
    usualTime: t.usualTime,
  };
}

/** The user's usual goods and routes as chat choices, and the usual reporting time. */
function chatSuggestions(h: BookingSuggestions) {
  return {
    goods: h.goods.map((g) => ({
      label: [g.material, g.weightTonnes ? `${g.weightTonnes} t` : '']
        .filter(Boolean)
        .join(' · '),
      times: g.times,
      values: {
        material: g.material,
        ...(g.packageUnit ? { packageUnit: g.packageUnit } : {}),
        ...(g.packageQty ? { packageQty: g.packageQty } : {}),
        ...(g.weightTonnes ? { weight: g.weightTonnes, weightUnit: 'tonnes' } : {}),
      },
    })),
    routes: h.routes.map((r) => ({
      label: `${r.pickupName} → ${r.dropName}`,
      times: r.times,
      truckType: r.truckType,
      carrierId: r.carrierId,
      values: { pickup: `${r.pickupName}, ${r.pickupCity}`, drop: `${r.dropName}, ${r.dropCity}` },
    })),
    usualTime: h.usualTime,
  };
}
export type ChatSuggestions = ReturnType<typeof chatSuggestions>;

/** "Label: value" lines, as the chat shows the user's answers. */
function answerLines(values: Record<string, string>): string {
  const labels = new Map([...REQUIRED_FIELDS, ...optionalFields()].map((f) => [f.key, f.label]));
  labels.set('carriers', 'Contract carriers');
  labels.set('expectedDeliveryAt', 'Expected delivery');
  return Object.entries(values)
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${labels.get(k) ?? k}: ${v}${k === 'budget' ? ' ₹' : ''}`)
    .join('\n');
}

/** Only known keys, as trimmed strings (the action parses and validates each one). */
export function parseGuidedValues(body: unknown): Record<string, string> {
  const raw = (body as { values?: unknown } | null)?.values;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw badRequest('Send the booking details as values.');
  const keys = new Set([...REQUIRED_FIELDS, ...optionalFields()].map((f) => f.key).concat('carriers', 'expectedDeliveryAt'));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!keys.has(k) || (typeof v !== 'string' && typeof v !== 'number')) continue;
    // eslint-disable-next-line no-control-regex
    const s = String(v)
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .trim()
      .slice(0, k === 'carriers' ? MAX_CARRIERS_VALUE : MAX_VALUE);
    if (s) out[k] = s;
  }
  return out;
}

/** Which of the values came from a tapped past trip, not from the user (only what the card may leave out). */
const AUTO_KEYS = ['truckType', 'bodyType', 'packageQty', 'packageUnit'];
export function parseAutoFilled(body: unknown): string[] {
  const raw = (body as { autoFilled?: unknown } | null)?.autoFilled;
  return Array.isArray(raw) ? AUTO_KEYS.filter((k) => raw.includes(k)) : [];
}

export interface GuidedBookingResult {
  conversationId: string;
  reply: string;
  action?: ActionView;
  form?: FormView;
  error?: string;
  fields?: Record<string, string>;
  /** No carrier is free that day: the nearest days on which one is, to offer as taps. */
  freeDays?: { date: string; label: string }[];
  /** One-step booking: every answer of the card under the form's own keys and labels, and which the server filled in. */
  values?: Record<string, string>;
  suggested?: string[];
}

/** What a prepared one-step booking holds, as the booking form's own answers. */
function resolvedValues(given: Record<string, string>, payload: Record<string, unknown>) {
  const goods = (payload.materials as { packageQty: number; packageUnit: string }[])[0]!;
  const filled: Record<string, string> = {
    weightUnit: 'tonnes',
    truckType: String(payload.truckType),
    ...(payload.bodyType ? { bodyType: String(payload.bodyType) } : {}),
    packageQty: String(goods.packageQty),
    packageUnit: goods.packageUnit,
    sourcingMode: MODE_LABEL[payload.sourcingMode as Mode],
  };
  // The carrier search is what the card really uses, also when the one asked for has no carriers here.
  const values = { ...filled, ...given, sourcingMode: filled.sourcingMode! };
  return { values, suggested: Object.keys(filled).filter((k) => given[k] === undefined && k !== 'weightUnit') };
}

/**
 * Prepares the card for a guided booking. The answers and the reply are stored in the chat's conversation (a new
 * one when none is open), so the AI and Past chats see them like any other turn.
 */
export async function prepareGuidedBooking(
  ctx: ToolContext,
  input: { conversationId: string | null; values: Record<string, string>; quick?: boolean; autoFilled?: string[] },
): Promise<GuidedBookingResult> {
  onlyShippers(ctx);
  // Same per-user limits as a chat message.
  checkUsage(ctx.user.id);
  const lines = answerLines(input.values);
  if (!lines) throw badRequest('Choose the booking details first.');
  const conversation = input.conversationId
    ? await prisma.assistantConversation.findFirst({
        where: { id: input.conversationId, companyId: ctx.companyId, userId: ctx.user.id },
      })
    : await prisma.assistantConversation.create({
        data: { companyId: ctx.companyId, userId: ctx.user.id, title: GUIDED_BOOKING_TITLE.slice(0, TITLE_LENGTH) },
      });
  if (!conversation) throw notFound('That conversation no longer exists.');
  const conversationId = conversation.id;
  const save = (role: 'user' | 'assistant', content: string) =>
    prisma.assistantMessage.create({ data: { conversationId, role, content, ...(ctx.general ? { toolName: GENERAL_CHAT_MARK } : {}) } });
  await save('user', lines);

  const v = input.values;
  // userText is what the user chose: a unit or carrier search picked in the form counts as said. Free text
  // (notes, reference...) is left out so words in it are never read as a choice.
  // The body type is a master choice, not a unit or carrier search; it is left out too.
  const FREE = ['reference', 'deliveryOrderNo', 'receiverContact', 'notes', 'bodyType'];
  const chosen = answerLines(Object.fromEntries(Object.entries(input.values).filter(([k]) => !FREE.includes(k))));
  const run: ToolContext = { ...ctx, conversationId, userText: chosen, shown: { form: null }, quick: input.quick };
  const prepared = await createBookingAction.prepare(run, {
    pickup: v.pickup,
    drop: v.drop,
    pickupDate: v.pickupDate,
    reportingAt: v.reportingAt,
    expectedDeliveryAt: v.expectedDeliveryAt,
    truckType: v.truckType,
    bodyType: v.bodyType,
    // The step-by-step form does not ask about special handling, so nothing is inferred from the material there. The
    // one-step form does infer it: for the truck, and to remind the user on the card.
    ...(input.quick ? {} : { refrigerated: false, hazardous: false, oversized: false }),
    material: v.material,
    packageQty: v.packageQty !== undefined ? Number(v.packageQty) : undefined,
    packageUnit: v.packageUnit,
    weight: v.weight,
    weightUnit: v.weightUnit,
    sourcingMode: v.sourcingMode,
    carriers: v.carriers,
    quoteWindowHours: v.quoteWindow,
    budget: v.budget,
    reference: v.reference,
    deliveryOrderNo: v.deliveryOrderNo,
    receiverContact: v.receiverContact,
    notes: v.notes,
    // Values a tapped past trip brought along: used for the booking, not shown on the card.
    ...(input.autoFilled?.length ? { autoFilled: input.autoFilled } : {}),
  });

  if ('payload' in prepared) {
    const action = await savePendingAction(run, createBookingAction, prepared);
    const reply = bookingLead(prepared);
    const msg = await save('assistant', reply);
    await prisma.assistantAction.update({ where: { id: action.id }, data: { messageId: msg.id } });
    await touch(conversationId);
    return { conversationId, reply, action, ...(input.quick ? resolvedValues(v, prepared.payload) : {}) };
  }
  // The action asks for what is still missing (the carriers to offer to, or a carrier search this lane has).
  if (run.shown?.form) {
    const form = run.shown.form;
    const reply = form.title;
    await save('assistant', reply);
    await touch(conversationId);
    return { conversationId, reply, form };
  }
  const fields = prepared.fields;
  const problems = (prepared.problems ?? [])
    .map((p) =>
      typeof p.problem === 'string' ? p.problem.replace(/^Ask the user for /, 'Choose ').replace(/; ask .*$/, '.') : '',
    )
    .filter(Boolean);
  const error = prepared.error ?? (problems.join(' ') || 'Some details need a change.');
  if (prepared.freeDays) {
    // No carrier is free that day: the days are bold in the reply and come back as taps.
    const bold = error.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \d{1,2} [A-Z][a-z]{2}\b/g, (m) => `**${m}**`);
    await save('assistant', bold);
    await touch(conversationId);
    return { conversationId, reply: bold, error: bold, ...(fields ? { fields } : {}), freeDays: prepared.freeDays };
  }
  const reply = `I couldn't prepare that booking yet. ${error}`;
  await save('assistant', reply);
  await touch(conversationId);
  return { conversationId, reply, error, ...(fields ? { fields } : {}) };
}

const touch = (id: string) => prisma.assistantConversation.update({ where: { id }, data: { updatedAt: new Date() } });

export interface GuidedCarriers {
  ready: boolean;
  message: string | null;
  modes: { mode: Mode; label: string }[];
  carriers: {
    id: string;
    option: string;
    name: string;
    rate: number;
    transitDays: number | null;
    onTimePct: number | null;
    /** This shipper's own on-time record: "80% on time (4 of 5)" or "No history with you yet". */
    onTimeText: string;
    recommended: boolean;
    reason: string | null;
    overBudget: boolean;
  }[];
  broadcast: { count: number; notJoined: number };
  defaultWindowHours: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (d: string) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

/**
 * Which carrier searches this route, truck and date has, for the guided booking's carrier step. Labels are the form's
 * own; they resolve in this company's addresses only (pickup places and drop places as the booking does), then the
 * booking page's lane lookup (laneInfo) gives the carriers and their rates. Nothing is calculated here.
 */
export async function guidedBookingCarriers(ctx: ToolContext, query: Record<string, unknown>): Promise<GuidedCarriers> {
  onlyShippers(ctx);
  const text = (k: string) => str(Array.isArray(query[k]) ? (query[k] as unknown[])[0] : query[k]).slice(0, MAX_VALUE);
  const defaultWindowHours = (await getPolicy(ctx.companyId)).quoteWindowHours;
  const none = (message: string | null = null): GuidedCarriers => ({
    ready: false,
    message,
    modes: [],
    carriers: [],
    broadcast: { count: 0, notJoined: 0 },
    defaultWindowHours,
  });

  const pickupDate = text('pickupDate');
  const truckType = text('truckType');
  if (!text('pickup') || !text('drop') || !isRealDay(pickupDate) || !truckTypeNames().includes(truckType)) return none();
  const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const pickup = matchAddress(rows.filter((a) => a.kind !== 'DROP'), text('pickup')).address;
  const drop = matchAddress(rows.filter((a) => a.kind !== 'PICKUP'), text('drop')).address;
  if (!pickup || !drop) return none();
  if (pickup.id === drop.id) return none('Pickup and drop are the same address. Choose two different places.');

  const lane = await laneInfo(ctx.companyId, {
    pickupAddressId: pickup.id,
    dropAddressId: drop.id,
    truckType,
    pickupDate,
    budget: text('budget'),
  });
  if (!lane.ready) return none();
  const modes = availableModes(lane);
  if (!modes.length) return none(noCarrierMessage(`${pickup.city} → ${drop.city}, ${truckType}`));
  return {
    ready: true,
    message: null,
    modes: modes.map((mode) => ({ mode, label: MODE_LABEL[mode] })),
    carriers: lane.contract.carriers.map((c) => ({
      id: c.id,
      option: carrierOption(c),
      name: c.name,
      rate: c.rate,
      transitDays: c.transitDays,
      onTimePct: c.onTimePct,
      onTimeText: c.onTimeText,
      recommended: c.recommended,
      reason: c.reason,
      overBudget: c.overBudget,
      left: c.capacity ? capacityLeftText(c.capacity) : null,
      warning: c.history?.warnings[0]?.text ?? null,
    })),
    broadcast: { count: lane.broadcast.count, notJoined: lane.broadcast.notJoined },
    defaultWindowHours,
  };
}

/** The shipper's active contracts for the guided booking's method step: the same service as GET /bookings/contracts. */
export async function guidedBookingContracts(ctx: ToolContext) {
  onlyShippers(ctx);
  return activeContracts(ctx.companyId);
}

/**
 * Who runs this route and has a free truck, for the guided booking's route step. Labels (pickup, drop, weight and
 * weightUnit, mode, carrierIds, pickupDate, truckType, bodyType) resolve in this company's addresses like the carrier
 * step does; the answer is the web page's own service (routeAvailability).
 */
export async function guidedRouteAvailability(ctx: ToolContext, query: Record<string, unknown>) {
  onlyShippers(ctx);
  const text = (k: string) => str(Array.isArray(query[k]) ? (query[k] as unknown[])[0] : query[k]).slice(0, k === 'carrierIds' ? MAX_CARRIERS_VALUE : MAX_VALUE);
  const mode = parseMode(text('mode'));
  const rows = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
  const pickup = text('pickup') ? matchAddress(rows.filter((a) => a.kind !== 'DROP'), text('pickup')).address : undefined;
  const drop = text('drop') ? matchAddress(rows.filter((a) => a.kind !== 'PICKUP'), text('drop')).address : undefined;
  const unit = parseUnit(text('weightUnit')) ?? 't';
  const weight = Number(text('weight').replace(',', '.'));
  return routeAvailability(ctx.companyId, {
    mode: mode ?? text('mode'),
    pickupAddressId: pickup?.id,
    dropAddressId: drop?.id,
    carrierIds: text('carrierIds'),
    pickupDate: text('pickupDate'),
    truckType: text('truckType'),
    bodyType: text('bodyType'),
    expectedDeliveryAt: text('expectedDeliveryAt'),
    weightTonnes: Number.isFinite(weight) && weight > 0 ? String(toTonnes(weight, unit)) : undefined,
  });
}
