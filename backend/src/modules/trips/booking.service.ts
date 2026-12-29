import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Validator } from '../../validation/validator';
import { HttpError } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { bodyTypeNames, truckTypeNames } from '../masters/vehicle-type.service';
import { istToday } from '../../utils/date.utils';
import { getPolicy } from '../policies/policy.service';
import { broadcastRows, contractRows, noContractRate, offerCandidates, offerRows } from '../tender/tender.service';
import {
  broadcastEligible,
  contractChoice,
  findLane,
  type BroadcastEligible,
  type ContractChoice,
  type ContractOption,
} from '../tender/sourcing.service';
import { notifyOfferToCarrier } from '../notifications/notification.service';
import { toCarrierOptions, toLaneRef } from './booking.mapper';
import { bookingTemplates } from './booking-templates.service';
import {
  checkPickupDate,
  parseBookingFields,
  parseReportingAt,
  parseSourcing,
  type BookingReadOptions,
} from './booking.validation';
import {
  addDays,
  bookingAvailability,
  freeCarriers,
  FREE_DAYS_AHEAD,
  FREE_DAYS_SHOWN,
  noFreeMessage,
  tooHeavyText,
  weightChecker,
} from './availability.service';
import { DAY_MS } from '../../constants/time.constants';
import { MAX_DAYS_AHEAD } from './booking.constants';
import { materialSummary, toMaterialCreates } from './material.mapper';
import { deliveryAfter, deliveryProblem, deliveryText, holdDays, parseDeliveryAt, suggestDeliveryAt, type Holds } from './delivery-time';
import { broadcastAskedIds } from '../tender/sourcing.service';
import { syncGoodsInvoices } from './goods-invoice.service';

/** A carrier left out of a booking because it has no free truck and driver that day (a chosen one that became busy). */
export interface LeftOut {
  id: string;
  name: string;
  rate: number | null;
  /** The shipper has worked with it: only then may the shipper hear it was left out. */
  usual: boolean;
}

type FreeQuery = { mode: 'CONTRACT' | 'BROADCAST'; origin: string; destination: string; truckType: string; day: string; weight: number | null; bodyType?: string | null; only?: string[]; reportingAt: Date | null; given: Date | null };

/** The days after `day` that a booking can still be made for, within FREE_DAYS_AHEAD. */
const daysAfter = (day: string) =>
  Array.from({ length: FREE_DAYS_AHEAD }, (_, i) => addDays(day, i + 1)).filter((d) => Date.parse(d) - Date.parse(istToday()) <= MAX_DAYS_AHEAD * DAY_MS);

/** The days each carrier asked on the pickup day would hold a truck for this load. */
async function holdsFor(companyId: string, q: FreeQuery): Promise<Holds> {
  const lines =
    q.mode === 'CONTRACT'
      ? (await contractChoice(companyId, q.origin, q.destination, q.truckType, q.day, null, { bodyType: q.bodyType ?? null })).carriers
          .filter((c) => !q.only || q.only.includes(c.id))
          .map((c) => ({ carrierId: c.id, transitDays: c.transitDays }))
      : (await broadcastEligible(companyId, q.origin, q.destination, q.truckType, q.day)).carriers;
  return holdDays({ ...q, shipperId: companyId }, lines, q.mode === 'CONTRACT');
}

/** The shipper's delivery day when holding a truck until then, not the pickup day itself, is why nobody is free. */
export async function longDeliveryDay(companyId: string, q: FreeQuery): Promise<string | undefined> {
  if (!q.given) return undefined;
  const [asked, holds] = await Promise.all([askedOn(companyId, q, q.day), holdsFor(companyId, q)]);
  if (!asked.some((id) => holds.end(q.day, id) > holds.usual(q.day, id))) return undefined;
  const free = await freeCarriers(companyId, asked, q.truckType, q.weight);
  return free.on(q.day, holds.usual).size ? deliveryText(q.given).slice(0, 10) : undefined;
}

/** The carriers a booking of the truck type would ask on the day. */
async function askedOn(companyId: string, q: Omit<FreeQuery, 'day' | 'weight' | 'reportingAt' | 'given'>, day: string): Promise<string[]> {
  if (q.mode === 'CONTRACT')
    return (await contractChoice(companyId, q.origin, q.destination, q.truckType, day, null, { bodyType: q.bodyType ?? null })).carriers.map((c) => c.id).filter((id) => !q.only || q.only.includes(id));
  return (await broadcastEligible(companyId, q.origin, q.destination, q.truckType, day)).carriers.map((c) => c.carrierId);
}

/**
 * The days after `day` (nearest first, at most FREE_DAYS_SHOWN within FREE_DAYS_AHEAD) on which at least one carrier that the
 * booking would ask is free. The carriers are listed again per day, so a contract that starts or ends is respected.
 */
export async function nearestFreeDays(companyId: string, q: FreeQuery): Promise<string[]> {
  const days = daysAfter(q.day);
  const lists = await Promise.all(days.map((d) => askedOn(companyId, q, d)));
  const [free, holds] = await Promise.all([freeCarriers(companyId, [...new Set(lists.flat())], q.truckType, q.weight), holdsFor(companyId, q)]);
  const out: string[] = [];
  for (const [i, d] of days.entries()) {
    const open = free.on(d, holds.end);
    if (lists[i]!.some((id) => open.has(id))) out.push(d);
    if (out.length === FREE_DAYS_SHOWN) break;
  }
  return out;
}

/**
 * For when nobody is free for the weight on the day or the nearest days: the sentence saying the weight is the problem, or
 * null when it is the date (nobody is free even with the weight ignored). `named`: the truck type chosen, null when it is
 * picked automatically. `types`: every truck type that could serve the route. `weight`: as the user gave it.
 */
export async function tooHeavyMessage(
  companyId: string,
  q: Omit<FreeQuery, 'truckType'>,
  named: string | null,
  types: string[],
  weight = `${q.weight} t`,
): Promise<string | null> {
  if (q.weight == null || q.weight <= 0) return null;
  const days = [q.day, ...daysAfter(q.day)];
  const every = [...new Set([...types, ...(named ? [named] : [])])];
  const broadcast = q.mode === 'BROADCAST' ? await broadcastAskedIds(companyId, q.origin, q.destination, every) : null;
  // Judged over the usual delivery days: a long delivery date must never read as too heavy. One truck type at a time, so
  // a route with many types does not take up every database connection.
  const options = new Map<string, { truckType: string; day: string; carrierIds: string[]; end: Holds['usual'] }[]>();
  for (const truckType of every) {
    const { usual } = await holdsFor(companyId, { ...q, truckType });
    const list = [];
    for (const day of days)
      list.push({ truckType, day, carrierIds: broadcast ? broadcast(truckType, day) : await askedOn(companyId, { ...q, truckType }, day), end: usual });
    options.set(truckType, list);
  }
  const weigh = await weightChecker(companyId, [...options.values()].flat().flatMap((o) => o.carrierIds));
  const check = (truckTypes: string[]) => weigh(truckTypes.flatMap((t) => options.get(t)!), q.weight!);
  const route = `${q.origin} → ${q.destination}`;
  const own = check(named ? [named] : types);
  if (own.fits) return null;
  if (!named) return own.anyWeight ? tooHeavyText(weight, route, own.limitKg, null) : null;
  // The chosen type alone does not decide it: another type may take the weight, or take more.
  const all = check(types);
  if (!all.anyWeight) return null;
  if (own.anyWeight && (all.fits || (all.limitKg ?? 0) > (own.limitKg ?? 0))) return tooHeavyText(weight, route, own.limitKg, named);
  return all.fits ? null : tooHeavyText(weight, route, all.limitKg, null);
}

/**
 * The refusal when nobody can take the load that day: the message (plain text) and the nearest free days as `freeDays`.
 * When the weight is the problem it is on the weight field and no day is suggested.
 */
export async function noFreeCarrier(companyId: string, q: FreeQuery) {
  const freeDays = await nearestFreeDays(companyId, q);
  const heavy = freeDays.length ? null : await tooHeavyMessage(companyId, q, q.truckType, truckTypeNames());
  if (heavy) return new HttpError(409, 'NO_FREE_CARRIER', heavy, { weightTonnes: heavy, freeDays: '' });
  const until = await longDeliveryDay(companyId, q);
  const message = noFreeMessage(q.truckType, q.day, freeDays, until);
  return new HttpError(409, 'NO_FREE_CARRIER', message, { pickupDate: message, ...(until ? { expectedDeliveryAt: message } : {}), freeDays: freeDays.join(',') });
}

/**
 * Validates a booking and finds who can carry it. The shipper types no price. With no sourcingMode
 * (older callers, bulk upload) every carrier with a valid contract line is a candidate, cheapest first,
 * offered one at a time. CONTRACT: the one chosen carrier (carrierIds, a list of one) is offered its contract
 * rate. BROADCAST: every eligible carrier is asked to quote.
 */
export async function readBooking(body: Record<string, unknown>, companyId: string, opts: BookingReadOptions = {}) {
  const v = new Validator(body);
  const f = parseBookingFields(v, body, opts);
  const { pickupAddressId, dropAddressId, pickupDate, truckType, materials, oversized, weight } = f;
  const policy = await getPolicy(companyId);
  const sourcing = opts.sourcing
    ? parseSourcing(v, body)
    : { sourcingMode: null, carrierIds: [] as string[], quoteWindowHours: null, budget: null };

  checkPickupDate(v, pickupDate);
  const reportingAt = parseReportingAt(v, f.reportingRaw);
  // Bulk upload has no reporting time: the pickup day then counts from its start.
  const dayKnown = !!pickupDate && !Number.isNaN(Date.parse(pickupDate));
  const pickupAt = reportingAt ?? (dayKnown ? new Date(`${pickupDate}T00:00:00+05:30`) : null);
  const given = parseDeliveryAt(v, f.deliveryRaw);
  const late = given && pickupAt ? deliveryProblem(given, pickupAt) : null;
  if (late) v.fail('expectedDeliveryAt', late);
  const [pickup, drop] = await Promise.all([
    pickupAddressId ? prisma.address.findFirst({ where: { id: pickupAddressId, companyId, isActive: true } }) : null,
    dropAddressId ? prisma.address.findFirst({ where: { id: dropAddressId, companyId, isActive: true } }) : null,
  ]);
  if (pickupAddressId && (!pickup || pickup.kind === 'DROP'))
    v.fail('pickupAddressId', 'Choose a saved pickup address.');
  if (dropAddressId && (!drop || drop.kind === 'PICKUP')) v.fail('dropAddressId', 'Choose a saved drop address.');
  if (pickup && drop && pickup.id === drop.id) v.fail('dropAddressId', 'Drop must differ from pickup.');
  v.done();

  const mode = sourcing.sourcingMode;
  const budget = sourcing.budget;
  let candidates: Awaited<ReturnType<typeof offerCandidates>> = [];
  let chosen: ContractOption[] = [];
  let broadcast: BroadcastEligible | null = null;
  // Carriers with no free truck and driver that day are never asked; `leftOut` is what the shipper may be told about.
  let leftOut: LeftOut[] = [];
  let leftOutUsual = 0;
  // The delivery suggestion's transit days: a broadcast takes them from everyone eligible, free or not.
  let transitFrom: { transitDays: number | null }[] = [];
  const holdQuery = { shipperId: companyId, day: pickupDate!, reportingAt, origin: pickup!.city, destination: drop!.city, truckType: truckType!, given };
  if (mode === 'CONTRACT') {
    const choice = await contractChoice(companyId, pickup!.city, drop!.city, truckType!, pickupDate!, budget, {
      bodyType: f.bodyType,
    });
    const list = choice.carriers;
    if (!list.length && choice.full.length) throw new HttpError(400, 'NO_CAPACITY', capacityFullMessage(choice.full));
    if (!list.length) throw noContractRate(pickup!.city, drop!.city, truckType!);
    const ok = new Set(list.map((c) => c.id));
    const fullChosen = choice.full.filter((c) => sourcing.carrierIds.includes(c.id));
    if (fullChosen.length) v.fail('carrierIds', `${capacityFullMessage(fullChosen)} Refresh and choose again.`);
    else if (sourcing.carrierIds.some((id) => !ok.has(id)))
      v.fail('carrierIds', 'A chosen carrier has no valid contract rate for this load. Refresh and choose again.');
    v.done();
    const wanted = list.filter((c) => sourcing.carrierIds.includes(c.id));
    const holds = await holdDays(holdQuery, wanted.map((c) => ({ carrierId: c.id, transitDays: c.transitDays })), true);
    const free = await freeCarriers(companyId, wanted.map((c) => c.id), truckType!, f.weight);
    const open = free.on(pickupDate!, holds.end);
    chosen = wanted.filter((c) => open.has(c.id));
    leftOut = wanted.filter((c) => !open.has(c.id)).map((c) => ({ id: c.id, name: c.name, rate: c.rate, usual: free.usual.has(c.id) }));
    leftOutUsual = leftOut.filter((c) => c.usual).length;
    if (wanted.length && !chosen.length)
      throw await noFreeCarrier(companyId, { mode: 'CONTRACT', origin: pickup!.city, destination: drop!.city, truckType: truckType!, day: pickupDate!, weight: f.weight, bodyType: f.bodyType, only: wanted.map((c) => c.id), reportingAt, given });
  } else if (mode === 'BROADCAST') {
    broadcast = await broadcastEligible(companyId, pickup!.city, drop!.city, truckType!, pickupDate!);
    if (!broadcast.count)
      throw new HttpError(
        400,
        'NO_CARRIERS',
        `No carriers to ask for ${pickup!.city} → ${drop!.city}, ${truckType}.${broadcast.notJoined ? ` ${broadcast.notJoined} have not joined DigitRell yet.` : ''}`,
      );
    const holds = await holdDays(holdQuery, broadcast.carriers, false);
    const free = await freeCarriers(companyId, broadcast.carriers.map((c) => c.carrierId), truckType!, f.weight);
    const open = free.on(pickupDate!, holds.end);
    transitFrom = broadcast.carriers;
    const kept = broadcast.carriers.filter((c) => open.has(c.carrierId));
    leftOut = broadcast.carriers.filter((c) => !open.has(c.carrierId)).map((c) => ({ id: c.carrierId, name: c.carrierName, rate: c.rate, usual: free.usual.has(c.carrierId) }));
    leftOutUsual = leftOut.filter((c) => c.usual).length;
    if (!kept.length)
      throw await noFreeCarrier(companyId, { mode: 'BROADCAST', origin: pickup!.city, destination: drop!.city, truckType: truckType!, day: pickupDate!, weight: f.weight, reportingAt, given });
    broadcast = { ...broadcast, carriers: kept, count: kept.length, contractCount: kept.filter((c) => c.rateCardLineId).length };
  } else {
    candidates = await offerCandidates(companyId, pickup!.city, drop!.city, truckType!, pickupDate!);
    if (!candidates.length) throw noContractRate(pickup!.city, drop!.city, truckType!);
  }
  const lane = await findLane(companyId, pickup!.city, drop!.city, truckType!);
  const transitDays = [...chosen, ...transitFrom, ...candidates].find((c) => c.transitDays != null)?.transitDays;
  const expectedDeliveryAt =
    given ??
    (await suggestDeliveryAt({
      shipperId: companyId,
      base: reportingAt ?? new Date(`${pickupDate}T09:00:00+05:30`),
      origin: pickup!.city,
      destination: drop!.city,
      truckType: truckType!,
      transitDays,
    }));
  return {
    expectedDeliveryAt,
    deliverySuggested: !given,
    pickup: pickup!,
    drop: drop!,
    lane,
    candidates,
    sourcingMode: mode,
    chosen,
    broadcast,
    leftOut,
    leftOutUsual,
    budget,
    pickupDate: pickupDate!,
    truckType: truckType!,
    bodyType: f.bodyType,
    materials,
    invoices: f.invoices,
    oversized,
    weight,
    // Consignment terms for the LR: the booking's own choice, else the shipper's policy default.
    deliveryType: f.deliveryType ?? 'DOOR',
    freightTerms: f.freightTerms ?? policy.freightTerms,
    riskType: f.riskType ?? policy.riskType,
    insuranceNote: f.insuranceNote ?? policy.insuranceNote,
    receiverContact: f.receiverContact,
    reference: f.reference,
    notes: f.notes,
    reportingAt,
    deliveryOrderNo: f.deliveryOrderNo,
    respondHours: sourcing.quoteWindowHours ?? policy.quoteWindowHours,
  };
}

const PERIOD_WORD: Record<string, string> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly' };

/** "Ravi Roadlines has used its weekly capacity commitment (5 of 5 trucks, 2026-12-14 to 2026-12-20)." */
function capacityFullMessage(full: ContractChoice['full']) {
  return full
    .map((c) =>
      c.capacity.source === 'TOTAL'
        ? `${c.name} has used its monthly shipment limit (${c.capacity.allocated} of ${c.capacity.committed} shipments, ${c.capacity.from} to ${c.capacity.to}).`
        : `${c.name} has used its ${PERIOD_WORD[c.capacity.period] ?? ''} capacity commitment (${c.capacity.allocated} of ${c.capacity.committed} ${c.capacity.unit === 'SHIPMENTS' ? 'shipments' : 'trucks'}, ${c.capacity.from === c.capacity.to ? c.capacity.from : `${c.capacity.from} to ${c.capacity.to}`}).`,
    )
    .join(' ');
}

/** "YYYY-MM-DDTHH:mm" India time, or null. */
const readIst = (s?: string) => {
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s ?? '') ? new Date(`${s}:00+05:30`) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};

/** The query values of GET /lane-info, as sent by the form. */
export interface LaneInfoQuery {
  pickupAddressId: string;
  dropAddressId: string;
  truckType: string;
  pickupDate: string;
  budget?: string;
  /** Tonnes: a truck too small for it does not count as free. */
  weightTonnes?: string | number;
  /** Body type chosen on the form; capacity commitments for a body type only count that body type. */
  bodyType?: string;
  /** "YYYY-MM-DDTHH:mm" India time, for the delivery suggestion; 09:00 on the pickup day without it. */
  reportingAt?: string;
  /** The shipper's delivery time, when set: carriers must be free until then. */
  expectedDeliveryAt?: string;
}

/**
 * While the form is filled in. `contract`: the carriers on contract for this pickup, drop, truck type
 * and day with rate, score, a recommendation and an over-budget flag. `broadcast`: how many carriers a
 * broadcast would reach, how many of those are on contract, and how many have not joined yet.
 * `ready: false` until the form has enough to look up; `noContractRate: true` when nobody has a valid line.
 */
export async function laneInfo(companyId: string, q: LaneInfoQuery) {
  const [pickup, drop] = await Promise.all([
    prisma.address.findFirst({ where: { id: q.pickupAddressId, companyId, isActive: true } }),
    prisma.address.findFirst({ where: { id: q.dropAddressId, companyId, isActive: true } }),
  ]);
  const truckType = q.truckType;
  if (!pickup || !drop || !truckTypeNames().includes(truckType))
    return {
      ready: false,
      lane: null,
      contract: { carriers: [] as never[], full: [] as ContractChoice['full'], unfree: [] as string[], away: [] as string[] },
      broadcast: { count: 0, contractCount: 0, notJoined: 0 },
      noContractRate: false,
      noCapacity: false,
      leftOut: 0,
      suggestedDeliveryAt: null as Date | null,
      unavailable: null as null | { message: string; freeDays: string[]; field?: 'weightTonnes' },
    };
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.pickupDate) ? q.pickupDate : istToday();
  const n = Number(String(q.budget ?? '').replace(/[,₹\s]/g, ''));
  const budget = q.budget && Number.isFinite(n) && n > 0 ? n : null;
  const bodyType = q.bodyType && bodyTypeNames().includes(q.bodyType) ? q.bodyType : null;
  // `choice.full` is left out first (capacity commitment used up); the rest must also have a free truck and driver.
  const [choice, all, lane] = await Promise.all([
    contractChoice(companyId, pickup.city, drop.city, truckType, day, budget, { bodyType }),
    broadcastEligible(companyId, pickup.city, drop.city, truckType, day),
    findLane(companyId, pickup.city, drop.city, truckType),
  ]);
  const everyone = choice.carriers;
  // Only carriers with a free truck and driver that day; what is shown is the carriers, never their trucks or drivers.
  const w = Number(q.weightTonnes);
  const free = await freeCarriers(companyId, all.carriers.map((c) => c.carrierId), truckType, Number.isFinite(w) && w > 0 ? w : null);
  const reporting = readIst(q.reportingAt);
  const typed = readIst(q.expectedDeliveryAt);
  const given = typed && !deliveryProblem(typed, reporting ?? new Date(`${day}T00:00:00+05:30`)) ? typed : null;
  const holdQuery = { shipperId: companyId, day, reportingAt: reporting, origin: pickup.city, destination: drop.city, truckType, given };
  const [own, shared] = await Promise.all([
    holdDays(holdQuery, everyone.map((c) => ({ carrierId: c.id, transitDays: c.transitDays })), true),
    holdDays(holdQuery, all.carriers, false),
  ]);
  const openContract = free.on(day, own.end);
  const open = free.on(day, shared.end);
  const carriers = everyone.filter((c) => openContract.has(c.id));
  const asked = all.carriers.filter((c) => open.has(c.carrierId));
  const bc = { count: asked.length, contractCount: asked.filter((c) => c.rateCardLineId).length, notJoined: all.notJoined };
  const leftOut = all.carriers.filter((c) => !open.has(c.carrierId) && free.usual.has(c.carrierId)).length;
  let unavailable: null | { message: string; freeDays: string[]; field?: 'weightTonnes' } = null;
  if (all.count && !asked.length) {
    const q = { mode: 'BROADCAST' as const, origin: pickup.city, destination: drop.city, truckType, day, weight: Number.isFinite(w) && w > 0 ? w : null, reportingAt: reporting, given };
    const freeDays = await nearestFreeDays(companyId, q);
    const heavy = freeDays.length ? null : await tooHeavyMessage(companyId, q, truckType, truckTypeNames());
    unavailable = heavy
      ? { message: heavy, freeDays, field: 'weightTonnes' }
      : { message: noFreeMessage(truckType, day, freeDays, await longDeliveryDay(companyId, q)), freeDays };
  }
  const suggestedDeliveryAt = await suggestDeliveryAt({
    shipperId: companyId,
    base: reporting ?? new Date(`${day}T09:00:00+05:30`),
    origin: pickup.city,
    destination: drop.city,
    truckType,
    transitDays: (carriers.find((c) => c.recommended) ?? carriers[0])?.transitDays ?? all.carriers.find((c) => c.transitDays != null)?.transitDays,
  });
  // As a booking would suggest it: by the chosen carrier's transit days in Contract, by the first eligible one's in Broadcast.
  const suggestedFor = (transitDays: number | null | undefined) =>
    transitDays == null ? suggestedDeliveryAt : deliveryAfter(reporting ?? new Date(`${day}T09:00:00+05:30`), transitDays);
  return {
    ready: true,
    suggestedDeliveryAt,
    lane: toLaneRef(lane),
    route: { origin: pickup.city, destination: drop.city, truckType },
    // `unfree` (with the reason) only for carriers this shipper has worked with; any other is `away`, no reason given.
    // `full`: carriers whose capacity commitment for the period is used up.
    contract: {
      carriers: carriers.map((c) => ({ ...c, suggestedDeliveryAt: suggestedFor(c.transitDays) })),
      full: choice.full.map((c) => ({ id: c.id, name: c.name, capacity: c.capacity })),
      unfree: everyone.filter((c) => !openContract.has(c.id) && free.usual.has(c.id)).map((c) => c.id),
      unfreeNames: everyone.filter((c) => !openContract.has(c.id) && free.usual.has(c.id)).map((c) => c.name),
      away: everyone.filter((c) => !openContract.has(c.id) && !free.usual.has(c.id)).map((c) => c.id),
    },
    broadcast: { count: bc.count, contractCount: bc.contractCount, notJoined: bc.notJoined, suggestedDeliveryAt: suggestedFor(all.carriers.find((c) => c.transitDays != null)?.transitDays) },
    noContractRate: everyone.length === 0 && choice.full.length === 0,
    noCapacity: everyone.length === 0 && choice.full.length > 0,
    leftOut,
    unavailable,
    message: everyone.length
      ? unavailable?.message ?? null
      : choice.full.length
        ? `${capacityFullMessage(choice.full)} Use Broadcast to ask other carriers.`
        : noContractRate(pickup.city, drop.city, truckType).message,
  };
}

/** Everyone a broadcast would ask for this load that day: carriers with no free truck and driver are left out. */
export async function broadcastFree(
  companyId: string,
  origin: string,
  destination: string,
  truckType: string,
  day: string,
  weightTonnes: number | null,
  deliveryAt: Date,
): Promise<BroadcastEligible> {
  const all = await broadcastEligible(companyId, origin, destination, truckType, day);
  const { end } = await holdDays({ shipperId: companyId, day, reportingAt: null, origin, destination, truckType, given: deliveryAt }, all.carriers, false);
  const open = (await freeCarriers(companyId, all.carriers.map((c) => c.carrierId), truckType, weightTonnes)).on(day, end);
  const carriers = all.carriers.filter((c) => open.has(c.carrierId));
  return { ...all, carriers, count: carriers.length, contractCount: carriers.filter((c) => c.rateCardLineId).length };
}

/** A validated booking (from readBooking). */
export type ReadBooking = Awaited<ReturnType<typeof readBooking>>;

/** Over-budget warning for the carriers on offer: a warning only, never a block. */
function budgetWarnings(b: ReadBooking) {
  if (b.budget == null) return [];
  const rates =
    b.sourcingMode === 'CONTRACT'
      ? b.chosen.map((c) => ({ name: c.name, rate: c.rate }))
      : b.sourcingMode === 'BROADCAST'
        ? b.broadcast!.carriers.filter((c) => c.rate != null).map((c) => ({ name: c.carrierName, rate: c.rate! }))
        : b.candidates.map((c) => ({ name: c.carrierName, rate: c.rate }));
  const over = rates.filter((r) => r.rate > b.budget!).map((r) => r.name);
  return over.length ? [{ code: 'OVER_BUDGET', budget: b.budget, carriers: over }] : [];
}

const respondByOf = (hours: number) => new Date(Date.now() + hours * 3600_000);

/** Confirm step: shows exactly what will happen before anything is created. */
export async function previewBooking(companyId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId, { reportingRequired: true, sourcing: true });
  // Fresh fleet picture of the carriers being asked; informs the review, never blocks.
  const asked =
    b.sourcingMode === 'CONTRACT'
      ? b.chosen.map((c) => ({ id: c.id, name: c.name }))
      : b.sourcingMode === 'BROADCAST'
        ? b.broadcast!.carriers.map((c) => ({ id: c.carrierId, name: c.carrierName }))
        : b.candidates.map((c) => ({ id: c.carrierId, name: c.carrierName }));
  const availability = await bookingAvailability(companyId, asked, b.truckType, b.pickupDate, b.weight, b.expectedDeliveryAt);
  const base = {
    availability,
    lane: b.lane ? { id: b.lane.id, origin: b.lane.origin, destination: b.lane.destination } : null,
    route: { origin: b.pickup.city, destination: b.drop.city, truckType: b.truckType },
    bodyType: b.bodyType,
    expectedDeliveryAt: b.expectedDeliveryAt,
    deliverySuggested: b.deliverySuggested,
    mode: b.sourcingMode,
    budget: b.budget,
    respondHours: b.respondHours,
    respondBy: respondByOf(b.respondHours),
    warnings: budgetWarnings(b),
    // Usual carriers left out because they have no free truck and driver that day (a count only; others are never mentioned).
    leftOut: b.leftOutUsual,
    leftOutNames: b.leftOut.filter((c) => c.usual).map((c) => c.name),
    consignment: {
      deliveryType: b.deliveryType,
      freightTerms: b.freightTerms,
      riskType: b.riskType,
      insuranceNote: b.insuranceNote,
    },
  };
  if (b.sourcingMode === 'CONTRACT')
    return {
      ...base,
      offeredTo: b.chosen.map((c) => ({ id: c.id, name: c.name, rate: c.rate, transitDays: c.transitDays })),
    };
  if (b.sourcingMode === 'BROADCAST')
    return {
      ...base,
      broadcastCount: b.broadcast!.count,
      contractCount: b.broadcast!.contractCount,
      notJoined: b.broadcast!.notJoined,
    };
  const carriers = toCarrierOptions(b.candidates);
  return { ...base, carriers, offeredFirst: carriers[0] };
}

/**
 * Inserts the trip with its offers (waterfall line, ticked contract carriers, or broadcast). `db` lets a
 * caller do this inside its own transaction. Bulk upload is always the waterfall (sourcingMode null).
 */
export async function insertTrip(
  b: ReadBooking,
  user: { id: string; companyId: string },
  db: Prisma.TransactionClient = prisma,
) {
  const mode = b.sourcingMode;
  const { rows, respondBy } =
    mode === 'CONTRACT'
      ? contractRows(
          b.chosen.map((c) => ({ carrierId: c.id, rate: c.rate, rateCardLineId: c.rateCardLineId })),
          b.respondHours,
        )
      : mode === 'BROADCAST'
        ? broadcastRows(b.broadcast!.carriers, b.respondHours)
        : offerRows(b.candidates, b.respondHours);
  const trip = await db.trip.create({
    data: {
      shipperId: user.companyId,
      laneId: b.lane?.id ?? null,
      pickupAddressId: b.pickup.id,
      dropAddressId: b.drop.id,
      pickupDate: new Date(`${b.pickupDate}T00:00:00.000Z`),
      truckType: b.truckType,
      bodyType: b.bodyType,
      material: materialSummary(b.materials),
      oversized: b.oversized,
      materials: { create: toMaterialCreates(b.materials) },
      weightKg: new Prisma.Decimal(Math.round(b.weight * 1000)),
      deliveryType: b.deliveryType,
      freightTerms: b.freightTerms,
      riskType: b.riskType,
      insuranceNote: b.insuranceNote,
      receiverContact: b.receiverContact,
      reference: b.reference,
      notes: b.notes,
      reportingAt: b.reportingAt,
      promisedEta: b.expectedDeliveryAt,
      deliveryOrderNo: b.deliveryOrderNo,
      budget: b.budget != null ? new Prisma.Decimal(b.budget) : null,
      sourcingMode: mode,
      status: 'QUOTES_REQUESTED',
      quoteDeadline: respondBy,
      createdById: user.id,
      quotes: { create: rows },
    },
  });
  await syncGoodsInvoices(db, trip.id, b.invoices);
  return trip;
}

/** After the trip exists: the audit entries and the notifications to the carriers asked. */
export async function recordNewTrip(
  trip: { id: string },
  b: ReadBooking,
  userId: string,
  channel = 'web',
  auditExtra: Record<string, string> = {},
) {
  const mode = b.sourcingMode;
  const warnings = budgetWarnings(b);
  await audit(
    userId,
    'BOOKED',
    {
      lane: `${b.pickup.city} → ${b.drop.city}`,
      channel,
      expectedDeliveryAt: b.expectedDeliveryAt.toISOString(),
      ...(b.deliverySuggested ? { deliverySuggested: true } : {}),
      ...(mode ? { mode } : {}),
      ...(b.budget != null ? { budget: b.budget } : {}),
      ...(warnings.length ? { overBudget: warnings[0].carriers } : {}),
      ...auditExtra,
    },
    { tripId: trip.id },
  );
  if (mode) {
    const names = mode === 'CONTRACT' ? b.chosen.map((c) => c.name) : b.broadcast!.carriers.map((c) => c.carrierName);
    await audit(
      'tender-agent',
      'QUOTES_REQUESTED',
      { mode, carriers: names, hours: b.respondHours },
      { tripId: trip.id },
    );
    const ids = mode === 'CONTRACT' ? b.chosen.map((c) => c.id) : b.broadcast!.carriers.map((c) => c.carrierId);
    for (const id of ids) await notifyOfferToCarrier(trip.id, id);
    return;
  }
  const first = b.candidates[0];
  await audit(
    'tender-agent',
    'OFFER_SENT',
    { carrier: first.carrierName, amount: first.rate, sequence: 1, of: b.candidates.length },
    { tripId: trip.id },
  );
  await notifyOfferToCarrier(trip.id, first.carrierId);
}

/**
 * Creates the trip with its offers, writes the audit entries and tells the carriers asked. Shared by
 * the booking form and bulk upload. `first` is the waterfall's first carrier (null in a sourcing mode).
 */
export async function createTrip(b: ReadBooking, user: { id: string; companyId: string }, channel = 'web') {
  const trip = await insertTrip(b, user);
  await recordNewTrip(trip, b, user.id, channel);
  return { trip, first: b.sourcingMode ? null : b.candidates[0] };
}

/**
 * Creates the booking. No mode: offered to the lowest contract rate first (one at a time). CONTRACT:
 * offered to the one chosen carrier at its contract rate. BROADCAST: every
 * eligible carrier is asked to quote.
 */
export async function createBooking(companyId: string, userId: string, body: Record<string, unknown>) {
  const b = await readBooking(body, companyId, { reportingRequired: true, sourcing: true });
  const { trip, first } = await createTrip(b, { id: userId, companyId });
  const common = {
    id: trip.id,
    number: trip.number,
    sourcingMode: trip.sourcingMode,
    quoteDeadline: trip.quoteDeadline,
    expectedDeliveryAt: trip.promisedEta,
  };
  if (b.sourcingMode === 'CONTRACT')
    return {
      trip: { ...common, offeredTo: b.chosen.map((c) => ({ id: c.id, name: c.name, rate: c.rate })), leftOut: b.leftOutUsual },
    };
  if (b.sourcingMode === 'BROADCAST')
    return { trip: { ...common, carriersInvited: b.broadcast!.count, notJoined: b.broadcast!.notJoined, leftOut: b.leftOutUsual } };
  return {
    trip: {
      ...common,
      carriersInLine: b.candidates.length,
      offeredTo: { id: first!.carrierId, name: first!.carrierName, rate: first!.rate },
    },
  };
}

/** Last distinct shipments, for "Repeat a previous shipment" (cancelled and rejected ones never). */
export const recentBookings = (companyId: string, opts: { q?: string; limit?: number } = {}) =>
  bookingTemplates(companyId, opts);
