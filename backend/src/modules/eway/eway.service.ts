import { Prisma } from '@prisma/client';
import { gstStateCode } from '../../constants/eway.constants';
import { IST_OFFSET_MS } from '../../constants/time.constants';
import { audit } from '../../lib/audit';
import { prisma } from '../../lib/prisma';
import { HttpError, badRequest, notFound } from '../../errors/http-error';
import { istToday } from '../../utils/date.utils';
import { notifyShipper } from '../notifications/notification.service';
import type { Actor } from '../../types/auth.types';
import { buildPayload, type Missing, type PayloadInvoice } from './eway.payload';
import { env } from '../../config/env';
import { EwayProviderError, type EwayProvider, type ProviderCtx } from './eway.provider';
import { ownTripForEwb, type EwbTrip } from './eway.query';
import { toConsolidatedView, toEwbView } from './eway.mapper';
import { EWB_GENERATE_STATES, EWB_VEHICLE_STATES, EXPIRE_GRACE_MS, PENDING_STALE_MS, cancelWindowOpen, extendWindowOpen } from './eway.rules';
import { logged } from './log';
import { getProvider } from './provider.factory';

/** Carrier-side e-way bill actions (docs/carrier/eway-bill-design.md §4, §5). Ownership: every call is scoped to the carrier. */

type Who = Pick<Actor, 'id' | 'name'>;
const wrongState = (m: string) => new HttpError(409, 'WRONG_STATE', m);
const DAY = 24 * 3600 * 1000;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** A provider failure as the API reports it. */
function fail(e: unknown): never {
  if (!(e instanceof EwayProviderError)) throw e;
  const code = e.providerCode ? ` (code ${e.providerCode})` : '';
  switch (e.kind) {
    case 'AUTH':
      throw new HttpError(502, 'EWB_PROVIDER_AUTH', 'The e-way bill login was refused. Check the provider credentials.');
    case 'TIMEOUT':
      throw new HttpError(504, 'EWB_PROVIDER_TIMEOUT', 'The e-way bill system did not answer in time. Nothing was saved; try again.');
    case 'UNAVAILABLE':
      throw new HttpError(502, 'EWB_PROVIDER_ERROR', 'The e-way bill system is not available right now. Try again later.');
    case 'TOO_LATE':
      throw new HttpError(409, 'EWB_CANCEL_WINDOW_CLOSED', 'An e-way bill can be cancelled only within 24 hours of generation.');
    case 'VALIDATION': {
      const msg = e.message.slice(0, 200);
      throw new HttpError(422, 'EWB_PROVIDER_REJECTED', `The e-way bill system rejected this: ${msg}${code}`, { provider: msg });
    }
    default:
      throw new HttpError(422, 'EWB_PROVIDER_REJECTED', `The e-way bill system rejected this request${code}.`);
  }
}

function ctxOf(trip: EwbTrip, carrierId: string, actor: Who, mockFail?: string): ProviderCtx {
  return { carrierId, gstin: trip.carrier?.gstin ?? '', tripId: trip.id, actorId: actor.id, mockFail };
}

const endOfIstDay = (d: Date) => new Date(d.getTime() + DAY - 1000 - IST_OFFSET_MS);

async function view(tripId: string, ewbId: string) {
  const e = await prisma.ewayBill.findUniqueOrThrow({ where: { id: ewbId }, include: { invoice: { select: { number: true } }, vehicles: true } });
  return toEwbView(e, 'CARRIER');
}

function ewbOf(trip: EwbTrip, ewbId: string) {
  const e = trip.ewayBills.find((x) => x.id === ewbId);
  if (!e) throw notFound('That e-way bill no longer exists.');
  return e;
}

function invoiceOf(trip: EwbTrip, invoiceId: string | null | undefined) {
  const inv = trip.goodsInvoices.find((i) => i.id === invoiceId);
  if (!inv) throw notFound('That invoice no longer exists on this shipment.');
  return inv;
}

const missingFields = (m: Missing[]) =>
  Object.fromEntries(m.map((x) => [x.field, `${x.label}: ${x.owner === 'SHIPPER' ? 'the shipper has to enter this' : 'you have to enter this'}.`]));

/** What Generate would send, and what is missing (with who must fill it). Nothing is written. */
export async function preview(tripId: string, invoiceId: string, carrierId: string, o: { distanceKm: number | null; withVehicle: boolean }) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const inv = invoiceOf(trip, invoiceId);
  const { payload, missing, totalMismatch } = buildPayload(trip, inv as PayloadInvoice, trip.carrier!, o);
  return { payload, missing, totalMismatch, mock: env.ewayProvider === 'mock' };
}

async function activate(
  rowId: string,
  r: { number: string; generatedAt: Date; validUntil: Date | null },
  o: { source: 'GENERATED' | 'FETCHED'; provider: string; vehicleNo: string | null; distanceKm: number | null; vehicleType: string; transporterId: string | null; actorId: string; fromPlace: string | null; fromStateCode: string | null },
) {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.ewayBill.update({
        where: { id: rowId },
        data: {
          status: 'ACTIVE',
          source: o.source,
          provider: o.provider,
          number: r.number,
          generatedAt: r.generatedAt,
          validUntil: r.validUntil,
          vehicleNo: o.vehicleNo,
          distanceKm: o.distanceKm,
          vehicleType: o.vehicleType,
          transporterId: o.transporterId,
        },
      });
      if (o.vehicleNo)
        await tx.ewayBillVehicle.create({
          data: { ewayBillId: rowId, vehicleNo: o.vehicleNo, reasonCode: 'FIRST_TIME', fromPlace: o.fromPlace, fromStateCode: o.fromStateCode, validUntil: r.validUntil, changedById: o.actorId },
        });
    });
  } catch (e) {
    await prisma.ewayBill.delete({ where: { id: rowId } }).catch(() => undefined);
    if (isUnique(e)) throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'This e-way bill number is already recorded on one of your shipments.');
    throw e;
  }
}

/** A lost call: ask the provider whether the bill was made. Found: keep it. Not found: free the lock. */
async function recoverPending(trip: EwbTrip, rowId: string, docType: string, docNo: string, p: EwayProvider, c: ProviderCtx, by: Who, o: { vehicleNo: string | null; distanceKm: number | null; vehicleType: string; transporterId: string | null }) {
  const found = await logged('GET_BY_DOC', p.name, c, { docType, docNo }, rowId, () => p.getByDocument(c, docType, docNo)).catch(fail);
  if (!found) {
    await prisma.ewayBill.delete({ where: { id: rowId } }).catch(() => undefined);
    return null;
  }
  await activate(rowId, found, { source: 'GENERATED', provider: p.name, ...o, vehicleNo: found.vehicleNo ?? o.vehicleNo, distanceKm: found.distanceKm || o.distanceKm, actorId: by.id, fromPlace: trip.pickupAddress?.city ?? null, fromStateCode: null });
  await audit(by.id, 'EWB_RECOVERED', { number: found.number, invoice: docNo, by: by.name }, { tripId: trip.id });
  return found;
}

/** Generate an e-way bill for one invoice. The PENDING row is the per-invoice lock; the provider is called outside any transaction. */
export async function generate(
  tripId: string,
  invoiceId: string,
  carrierId: string,
  by: Who,
  o: { distanceKm: number | null; withVehicle: boolean },
  mockFail?: string,
) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  if (!(EWB_GENERATE_STATES as readonly string[]).includes(trip.status))
    throw wrongState('An e-way bill can be generated after the award and before delivery.');
  const inv = invoiceOf(trip, invoiceId);
  const p = getProvider();
  const c = ctxOf(trip, carrierId, by, mockFail);
  const { payload, missing, totalMismatch } = buildPayload(trip, inv as PayloadInvoice, trip.carrier!, o);

  const live = trip.ewayBills.find((e) => e.invoiceId === inv.id && (e.status === 'PENDING' || e.status === 'ACTIVE'));
  if (live?.status === 'ACTIVE') throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'This invoice already has an active e-way bill.');
  if (live) {
    if (Date.now() - live.createdAt.getTime() <= PENDING_STALE_MS)
      throw new HttpError(409, 'EWB_IN_PROGRESS', 'An e-way bill for this invoice is being generated. Wait a moment.');
    const rec = await recoverPending(trip, live.id, payload.docType, payload.docNo, p, c, by, { vehicleNo: payload.vehicleNo, distanceKm: payload.distanceKm, vehicleType: payload.vehicleType, transporterId: payload.transporterId });
    if (rec) return view(trip.id, live.id);
  }
  if (missing.length) throw new HttpError(422, 'EWB_DATA_MISSING', 'Some details are missing for this e-way bill.', missingFields(missing));
  if (totalMismatch != null)
    throw new HttpError(422, 'EWB_TOTAL_MISMATCH', `The invoice value does not match its lines: lines and charges add up to Rs ${totalMismatch}.`, { 'invoice.value': 'Invoice value does not match the lines.' });

  let row;
  try {
    row = await prisma.ewayBill.create({
      data: { tripId: trip.id, carrierId, invoiceId: inv.id, status: 'PENDING', source: 'GENERATED', provider: p.name, vehicleType: payload.vehicleType, vehicleNo: payload.vehicleNo, distanceKm: payload.distanceKm, transporterId: payload.transporterId, generatedById: by.id },
    });
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'EWB_IN_PROGRESS', 'An e-way bill for this invoice is being generated. Wait a moment.');
    throw e;
  }
  const keep = { vehicleNo: payload.vehicleNo, distanceKm: payload.distanceKm, vehicleType: payload.vehicleType, transporterId: payload.transporterId };
  const place = { fromPlace: payload.from.place, fromStateCode: payload.from.stateCode };
  try {
    const r = await logged('GENERATE', p.name, c, payload, row.id, () => p.generate(c, payload));
    await activate(row.id, r, { source: 'GENERATED', provider: p.name, ...keep, actorId: by.id, ...place });
    await audit(by.id, 'EWB_GENERATED', { number: r.number, invoice: inv.number, vehicle: payload.vehicleNo, provider: p.name, by: by.name }, { tripId: trip.id });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    if (e instanceof EwayProviderError && e.kind === 'DUPLICATE' && e.existingNumber) {
      const d = await logged('GET', p.name, c, { number: e.existingNumber }, row.id, () => p.getByNumber(c, e.existingNumber!)).catch(async (x) => {
        await prisma.ewayBill.delete({ where: { id: row.id } }).catch(() => undefined);
        return fail(x);
      });
      await activate(row.id, d, { source: 'FETCHED', provider: p.name, ...keep, vehicleNo: d.vehicleNo ?? keep.vehicleNo, actorId: by.id, ...place });
      await audit(by.id, 'EWB_FETCHED', { number: d.number, invoice: inv.number, by: by.name, because: 'already generated' }, { tripId: trip.id });
    } else if (e instanceof EwayProviderError && e.kind === 'TIMEOUT') {
      const rec = await recoverPending(trip, row.id, payload.docType, payload.docNo, p, c, by, keep).catch(() => 'LOST' as const);
      if (!rec || rec === 'LOST') {
        await prisma.ewayBill.delete({ where: { id: row.id } }).catch(() => undefined);
        return fail(e);
      }
    } else {
      await prisma.ewayBill.delete({ where: { id: row.id } }).catch(() => undefined);
      return fail(e);
    }
  }
  return view(trip.id, row.id);
}

/** Fetch an e-way bill that already exists on the portal by its number and attach it to an invoice. */
export async function fetchExisting(tripId: string, carrierId: string, by: Who, i: { number: string; invoiceId: string }, mockFail?: string) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const inv = invoiceOf(trip, i.invoiceId);
  if (trip.ewayBills.some((e) => e.invoiceId === inv.id && (e.status === 'PENDING' || e.status === 'ACTIVE')))
    throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'This invoice already has an active e-way bill.');
  const p = getProvider();
  const c = ctxOf(trip, carrierId, by, mockFail);
  const d = await logged('GET', p.name, c, { number: i.number }, null, () => p.getByNumber(c, i.number)).catch(fail);
  if (d.status !== 'ACTIVE') throw new HttpError(422, 'EWB_PROVIDER_REJECTED', 'That e-way bill is cancelled, so it cannot be used.');
  let row;
  try {
    row = await prisma.ewayBill.create({
      data: { tripId: trip.id, carrierId, invoiceId: inv.id, status: 'PENDING', source: 'FETCHED', provider: p.name, generatedById: by.id },
    });
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'This invoice already has an active e-way bill.');
    throw e;
  }
  await activate(row.id, d, { source: 'FETCHED', provider: p.name, vehicleNo: d.vehicleNo, distanceKm: d.distanceKm, vehicleType: trip.oversized ? 'O' : 'R', transporterId: trip.carrier?.transporterId ?? null, actorId: by.id, fromPlace: trip.pickupAddress?.city ?? null, fromStateCode: null });
  await audit(by.id, 'EWB_FETCHED', { number: d.number, invoice: inv.number, by: by.name }, { tripId: trip.id });
  return view(trip.id, row.id);
}

/** Record a number made on the portal by hand (no provider call). The reason is kept. */
export async function recordManual(
  tripId: string,
  carrierId: string,
  by: Who,
  i: { number: string; validUntil: Date; invoiceId: string | null; reason: string },
  allowPast = false,
) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const inv = i.invoiceId ? invoiceOf(trip, i.invoiceId) : null;
  if (!allowPast && i.validUntil.toISOString().slice(0, 10) < istToday())
    throw badRequest('This e-way bill has expired. Check the date.', { validUntil: 'This e-way bill has expired. Check the date.' });
  if (inv && trip.ewayBills.some((e) => e.invoiceId === inv.id && (e.status === 'PENDING' || e.status === 'ACTIVE')))
    throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'This invoice already has an active e-way bill.');
  let row;
  try {
    row = await prisma.ewayBill.create({
      data: {
        tripId: trip.id, carrierId, invoiceId: inv?.id ?? null, number: i.number, status: 'ACTIVE', source: 'MANUAL', generatedAt: new Date(), validUntil: endOfIstDay(i.validUntil),
        vehicleNo: trip.truckNumber ? trip.truckNumber.replace(/[\s-]+/g, '').toUpperCase() : null, generatedById: by.id,
      },
    });
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'EWB_ALREADY_ACTIVE', 'That e-way bill number is already recorded or the invoice already has one.');
    throw e;
  }
  await audit(by.id, 'EWB_MANUAL_ENTERED', { number: i.number, invoice: inv?.number ?? null, by: by.name }, { tripId: trip.id, reason: i.reason });
  return view(trip.id, row.id);
}

/** Change Part-B (the vehicle). The provider is called for GENERATED and FETCHED bills; a MANUAL one is only updated here. */
export async function updateVehicle(
  tripId: string,
  ewbId: string,
  carrierId: string,
  by: Who,
  i: { vehicleNo: string; reasonCode: string; remark?: string; fromPlace: string; fromStateCode: string },
  mockFail?: string,
) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const e = ewbOf(trip, ewbId);
  if (e.status !== 'ACTIVE' || !e.number) throw wrongState('Only an active e-way bill can get a new vehicle.');
  if (!(EWB_VEHICLE_STATES as readonly string[]).includes(trip.status))
    throw wrongState('The vehicle can be changed from truck confirmed until delivery.');
  let validUntil = e.validUntil;
  if (e.source !== 'MANUAL') {
    const p = getProvider();
    const c = ctxOf(trip, carrierId, by, mockFail);
    const req = { number: e.number, vehicleNo: i.vehicleNo, reasonCode: i.reasonCode, remark: i.remark, fromPlace: i.fromPlace, fromStateCode: i.fromStateCode };
    const r = await logged('UPDATE_VEHICLE', p.name, c, req, e.id, () => p.updateVehicle(c, req)).catch(fail);
    validUntil = r.validUntil ?? validUntil;
  }
  const reason = e.vehicleNo ? i.reasonCode : 'FIRST_TIME';
  await prisma.$transaction([
    prisma.ewayBill.update({ where: { id: e.id }, data: { vehicleNo: i.vehicleNo, validUntil } }),
    prisma.ewayBillVehicle.create({
      data: { ewayBillId: e.id, vehicleNo: i.vehicleNo, reasonCode: reason, remark: i.remark ?? null, fromPlace: i.fromPlace, fromStateCode: i.fromStateCode, validUntil, changedById: by.id },
    }),
  ]);
  await audit(by.id, 'EWB_VEHICLE_UPDATED', { number: e.number, from: e.vehicleNo, to: i.vehicleNo, reasonCode: reason, by: by.name }, { tripId: trip.id, reason: i.remark });
  return view(trip.id, e.id);
}

/** Cancel within 24 hours of generation. MANUAL bills are only marked void here: the carrier cancels them on the portal. */
export async function cancel(tripId: string, ewbId: string, carrierId: string, by: Who, i: { reasonCode: string; remark: string }, mockFail?: string) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const e = ewbOf(trip, ewbId);
  if (e.status !== 'ACTIVE') throw wrongState('Only an active e-way bill can be cancelled.');
  if (!cancelWindowOpen(e.generatedAt))
    throw new HttpError(409, 'EWB_CANCEL_WINDOW_CLOSED', 'An e-way bill can be cancelled only within 24 hours of generation. It will expire on its own.');
  const manual = e.source === 'MANUAL';
  if (!manual) {
    const p = getProvider();
    const c = ctxOf(trip, carrierId, by, mockFail);
    await logged('CANCEL', p.name, c, { number: e.number, ...i }, e.id, () => p.cancel(c, { number: e.number!, ...i })).catch(fail);
  }
  await prisma.ewayBill.update({
    where: { id: e.id },
    data: { status: manual ? 'VOID' : 'CANCELLED', cancelReasonCode: i.reasonCode, cancelRemark: i.remark, cancelledById: by.id, cancelledAt: new Date() },
  });
  await audit(by.id, manual ? 'EWB_VOIDED' : 'EWB_CANCELLED', { number: e.number, by: by.name }, { tripId: trip.id, reason: `${i.reasonCode}: ${i.remark}` });
  return view(trip.id, e.id);
}

/** Extend validity: from 8 hours before expiry to 8 hours after, with a vehicle on the bill. */
export async function extend(
  tripId: string,
  ewbId: string,
  carrierId: string,
  by: Who,
  i: { reasonCode: string; remark: string; remainingKm: number; fromPlace: string; fromPincode: string; fromStateCode: string },
  mockFail?: string,
) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const e = ewbOf(trip, ewbId);
  if (e.status !== 'ACTIVE' || !e.number) throw wrongState('Only an active e-way bill can be extended.');
  if (e.source === 'MANUAL') throw wrongState('This number was entered by hand. Extend it on the e-way bill portal.');
  if (!e.vehicleNo) throw wrongState('Give the vehicle number before extending.');
  if (!extendWindowOpen(e.validUntil))
    throw new HttpError(409, 'EWB_EXTEND_WINDOW', 'Validity can be extended only from 8 hours before it ends until 8 hours after.');
  const p = getProvider();
  const c = ctxOf(trip, carrierId, by, mockFail);
  const req = { number: e.number, vehicleNo: e.vehicleNo, ...i };
  const r = await logged('EXTEND', p.name, c, req, e.id, () => p.extend(c, req)).catch(fail);
  await prisma.ewayBill.update({ where: { id: e.id }, data: { validUntil: r.validUntil, extendCount: { increment: 1 } } });
  await audit(by.id, 'EWB_EXTENDED', { number: e.number, validUntil: r.validUntil.toISOString(), by: by.name }, { tripId: trip.id, reason: `${i.reasonCode}: ${i.remark}` });
  return view(trip.id, e.id);
}

/** One consolidated e-way bill for 2 or more ACTIVE bills of this trip on the same vehicle. */
export async function consolidate(tripId: string, carrierId: string, by: Who, i: { ewbIds: string[]; fromPlace: string | null; fromStateCode: string | null }, mockFail?: string) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const list = i.ewbIds.map((id) => ewbOf(trip, id));
  if (list.some((e) => e.status !== 'ACTIVE' || !e.number)) throw wrongState('Only active e-way bills can be consolidated.');
  const vehicle = list[0].vehicleNo;
  if (!vehicle || list.some((e) => e.vehicleNo !== vehicle)) throw wrongState('The e-way bills must all be on the same vehicle.');
  const fromPlace = i.fromPlace ?? trip.pickupAddress?.city ?? '';
  const fromStateCode = i.fromStateCode ?? gstStateCode(trip.pickupAddress?.state) ?? '';
  const p = getProvider();
  const c = ctxOf(trip, carrierId, by, mockFail);
  const req = { vehicleNo: vehicle, fromPlace, fromStateCode, numbers: list.map((e) => e.number!) };
  const r = await logged('CONSOLIDATE', p.name, c, req, null, () => p.consolidate(c, req)).catch(fail);
  const created = await prisma.$transaction(async (tx) => {
    await tx.consolidatedEwayBill.updateMany({
      where: { tripId: trip.id, status: 'ACTIVE', ewayBills: { some: { id: { in: list.map((e) => e.id) } } } },
      data: { status: 'SUPERSEDED' },
    });
    const cons = await tx.consolidatedEwayBill.create({ data: { tripId: trip.id, carrierId, number: r.number, vehicleNo: vehicle, generatedAt: r.generatedAt, createdById: by.id } });
    await tx.ewayBill.updateMany({ where: { id: { in: list.map((e) => e.id) } }, data: { consolidatedId: cons.id } });
    return tx.consolidatedEwayBill.findUniqueOrThrow({ where: { id: cons.id }, include: { ewayBills: { select: { id: true, number: true } } } });
  });
  await audit(by.id, 'EWB_CONSOLIDATED', { number: r.number, bills: list.map((e) => e.number), by: by.name }, { tripId: trip.id });
  return toConsolidatedView(created);
}

/** Ask the shipper to fill in missing invoice data: a bell notice plus an audit row (the shipper's open requests are read from it). */
export async function requestData(tripId: string, carrierId: string, by: Who, i: { invoiceId: string | null; fields: string[]; note: string | null }) {
  const trip = await ownTripForEwb(tripId, { kind: 'CARRIER', companyId: carrierId });
  const inv = i.invoiceId ? invoiceOf(trip, i.invoiceId) : null;
  await audit(by.id, 'EWB_DATA_REQUESTED', { invoiceId: inv?.id ?? null, invoice: inv?.number ?? null, fields: i.fields, note: i.note, by: by.name }, { tripId: trip.id });
  await notifyShipper(trip.shipperId, {
    kind: 'EWB_DATA_REQUEST',
    tripId: trip.id,
    title: `${trip.carrier?.name ?? 'The carrier'} needs invoice details for the e-way bill on ${trip.number}`,
    body: `${inv ? `Invoice ${inv.number}: ` : ''}${i.fields.join(', ')}${i.note ? `. ${i.note}` : ''}`,
  });
  return { ok: true };
}

/** Hourly: ACTIVE bills more than 8 hours past validity become EXPIRED (until then the screen says "Expired, extend now"). */
export async function expireEwbs(now = new Date()) {
  const due = await prisma.ewayBill.findMany({
    where: { status: 'ACTIVE', validUntil: { lt: new Date(now.getTime() - EXPIRE_GRACE_MS) } },
    select: { id: true, number: true, tripId: true },
  });
  for (const e of due) {
    const done = await prisma.ewayBill.updateMany({ where: { id: e.id, status: 'ACTIVE' }, data: { status: 'EXPIRED' } });
    if (done.count) await audit('system', 'EWB_EXPIRED', { number: e.number }, { tripId: e.tripId });
  }
  return due.length;
}

const HOUR_MS = 3600 * 1000;
let timer: NodeJS.Timeout | null = null;
/** Starts the hourly expiry job once (call from server start-up). */
export function startEwbJobs() {
  if (timer) return;
  timer = setInterval(() => void expireEwbs().catch(() => undefined), HOUR_MS);
  timer.unref();
}
