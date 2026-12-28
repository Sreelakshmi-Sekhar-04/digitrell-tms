import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { env } from '../../config/env';
import { notFound } from '../../errors/http-error';
import { toNumber } from '../../utils/number.utils';
import type { Db } from '../trips/trip.tx';
import { ewbHtml, type EwbPrint } from './eway.html';
import { toConsolidatedView, toEwbView, toInvoiceView, type EwbRow } from './eway.mapper';
import { buildPayload, invoiceStates, type PayloadInvoice, type PayloadTrip } from './eway.payload';
import { EWB_GENERATE_STATES, EWB_VEHICLE_STATES, normaliseVehicle, requirementOf, type StateLimits } from './eway.rules';

/** Read side of e-way bills. The shipper routes import only this file. Nothing here calls the provider. */

export type EwbViewer = { kind: 'SHIPPER' | 'CARRIER'; companyId: string };

/** Per-invoice requirement: `required` is true or false, or null when it cannot be known (no value, no invoice). */
export interface InvoiceRequirement {
  invoiceId: string | null;
  invoiceNumber: string | null;
  required: boolean | null;
  limit: number;
  reason: string;
}
export interface TripRequirement {
  perInvoice: InvoiceRequirement[];
}

/** What requirementFor needs from a trip (a Prisma trip loaded with these relations fits). */
export interface RequirementTrip {
  pickupAddress: PayloadTrip['pickupAddress'];
  dropAddress: PayloadTrip['dropAddress'];
  goodsInvoices: { id: string; number: string; value: Prisma.Decimal | number | null; fromGstin: string | null; toGstin: string | null }[];
}

export async function loadStateLimits(db: Db | typeof prisma = prisma): Promise<StateLimits> {
  const rows = await db.ewbStateLimit.findMany();
  return new Map(rows.map((r) => [r.stateCode, toNumber(r.intrastateLimit) ?? 0]));
}

/** Is an e-way bill needed for each invoice of the trip? Pass `limits` to reuse one lookup across many trips. */
export async function requirementFor(trip: RequirementTrip, limits?: StateLimits): Promise<TripRequirement> {
  return requirementWith(trip, limits ?? (await loadStateLimits()));
}

/** Same, without a database call: the caller loaded the limits (loadStateLimits). */
export function requirementWith(trip: RequirementTrip, lim: StateLimits): TripRequirement {
  if (!trip.goodsInvoices.length)
    return {
      perInvoice: [
        { invoiceId: null, invoiceNumber: null, ...requirementOf({ value: null, fromStateCode: null, toStateCode: null }, lim), reason: 'No invoice is entered on this shipment.' },
      ],
    };
  return {
    perInvoice: trip.goodsInvoices.map((inv) => {
      const s = invoiceStates(trip, inv);
      return { invoiceId: inv.id, invoiceNumber: inv.number, ...requirementOf({ value: toNumber(inv.value as never), ...s }, lim) };
    }),
  };
}

/** The e-way bills to print on the LR: every ACTIVE one, oldest first. */
export function activeForLr(trip: { ewayBills: (Pick<EwbRow, 'status' | 'number' | 'validUntil' | 'vehicleNo' | 'generatedAt' | 'provider'> & { invoice?: { number: string } | null })[] }) {
  return trip.ewayBills
    .filter((e) => e.status === 'ACTIVE' && e.number)
    .map((e) => ({
      number: e.number!,
      validUntil: e.validUntil,
      vehicleNo: e.vehicleNo,
      invoiceNumber: e.invoice?.number ?? null,
      mock: e.provider === 'mock',
    }));
}

/** Ids of ACTIVE e-way bills whose vehicle differs from the trip's truck (the carrier must update Part-B). */
export function vehicleMismatchIds(trip: { truckNumber: string | null; ewayBills: Pick<EwbRow, 'id' | 'status' | 'vehicleNo'>[] }) {
  const truck = normaliseVehicle(trip.truckNumber);
  if (!truck) return [];
  return trip.ewayBills.filter((e) => e.status === 'ACTIVE' && e.vehicleNo !== truck).map((e) => e.id);
}

/** After a truck change: the ACTIVE e-way bills that no longer match the truck. No provider call is made. */
export async function ewbVehicleUpdateNeeded(tripId: string, db: Db | typeof prisma = prisma): Promise<string[]> {
  const t = await db.trip.findUnique({
    where: { id: tripId },
    select: { truckNumber: true, ewayBills: { select: { id: true, status: true, vehicleNo: true } } },
  });
  return t ? vehicleMismatchIds(t) : [];
}

export const ewbTripInclude = {
  pickupAddress: true,
  dropAddress: true,
  lane: true,
  carrier: { select: { id: true, name: true, gstin: true, transporterId: true } },
  goodsInvoices: { include: { materials: { orderBy: { position: 'asc' as const } } }, orderBy: { createdAt: 'asc' as const } },
  ewayBills: { include: { invoice: { select: { number: true } }, vehicles: true }, orderBy: { createdAt: 'asc' as const } },
  consolidatedEwbs: { include: { ewayBills: { select: { id: true, number: true } } }, orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.TripInclude;
export type EwbTrip = Prisma.TripGetPayload<{ include: typeof ewbTripInclude }>;

async function tripFor(tripId: string, viewer: EwbViewer, db: Db | typeof prisma = prisma): Promise<EwbTrip> {
  const t = await db.trip.findFirst({
    where: { id: tripId, ...(viewer.kind === 'SHIPPER' ? { shipperId: viewer.companyId } : { carrierId: viewer.companyId }) },
    include: ewbTripInclude,
  });
  if (!t) throw notFound('That shipment no longer exists.');
  return t;
}
export const ownTripForEwb = tripFor;

/**
 * The e-way bills of a trip for one side. Carrier: requirement, invoices, bills with history and what can be done.
 * Shipper: the plain facts and the open data requests, never provider, logs or credentials.
 */
export async function listForTrip(tripId: string, viewer: EwbViewer) {
  const trip = await tripFor(tripId, viewer);
  const now = new Date();
  const requirement = await requirementFor(trip);
  const bills = trip.ewayBills.filter((e) => e.status !== 'PENDING' || viewer.kind === 'CARRIER');
  if (viewer.kind === 'SHIPPER') {
    const reqs = await prisma.auditLog.findMany({ where: { tripId, action: 'EWB_DATA_REQUESTED' }, orderBy: { createdAt: 'desc' }, take: 20 });
    const open = reqs.filter((r) => {
      const d = (r.data ?? {}) as { invoiceId?: string };
      const inv = d.invoiceId ? trip.goodsInvoices.find((i) => i.id === d.invoiceId) : null;
      const since = inv ? inv.updatedAt : trip.goodsInvoices.reduce<Date | null>((m, i) => (!m || i.updatedAt > m ? i.updatedAt : m), null);
      return !since || r.createdAt > since;
    });
    return {
      requirement,
      ewayBills: bills.map((e) => toEwbView(e, 'SHIPPER', now)),
      dataRequests: open.map((r) => ({ at: r.createdAt, ...((r.data ?? {}) as object) })),
    };
  }
  return {
    requirement,
    invoices: trip.goodsInvoices.map((i) => ({ ...toInvoiceView(i), lines: i.materials.length })),
    ewayBills: bills.map((e) => toEwbView(e, 'CARRIER', now)),
    consolidated: trip.consolidatedEwbs.map(toConsolidatedView),
    actions: {
      canGenerate: (EWB_GENERATE_STATES as readonly string[]).includes(trip.status),
      canUpdateVehicle: (EWB_VEHICLE_STATES as readonly string[]).includes(trip.status),
      vehicleMismatch: vehicleMismatchIds(trip),
      truckNumber: trip.truckNumber,
      override: trip.ewbOverrideAt ? { reason: trip.ewbOverrideReason, at: trip.ewbOverrideAt } : null,
    },
  };
}

/** The printable e-way bill page, for the shipper of the trip or the carrier that owns it. */
export async function printEwb(tripId: string, ewbId: string, viewer: EwbViewer): Promise<{ contentType: 'text/html'; body: string }> {
  const trip = await tripFor(tripId, viewer);
  const e = trip.ewayBills.find((x) => x.id === ewbId && x.status !== 'PENDING');
  if (!e || !e.number) throw notFound('That e-way bill no longer exists.');
  const inv = trip.goodsInvoices.find((i) => i.id === e.invoiceId);
  const built = inv
    ? buildPayload(trip, inv as PayloadInvoice, trip.carrier ?? { name: '', gstin: null, transporterId: null }, { distanceKm: e.distanceKm, withVehicle: false }).payload
    : null;
  const empty = { gstin: '', name: '', addr1: '', place: '', pincode: '', stateCode: '' };
  const data: EwbPrint = {
    number: e.number,
    status: e.status,
    generatedAt: e.generatedAt,
    validUntil: e.validUntil,
    docType: built?.docType ?? 'INV',
    docNo: inv?.number ?? '',
    docDate: built?.docDate ?? '',
    from: built?.from ?? empty,
    to: built?.to ?? empty,
    items: built?.items ?? [],
    invoiceValue: built?.totals.invoiceValue ?? 0,
    vehicleNo: e.vehicleNo,
    distanceKm: e.distanceKm,
    transporterName: trip.carrier?.name ?? '',
    provider: e.provider,
  };
  return { contentType: 'text/html', body: ewbHtml(data) };
}

/** Printable consolidated e-way bill (carrier only). */
export async function printConsolidated(tripId: string, cid: string, carrierId: string) {
  const trip = await tripFor(tripId, { kind: 'CARRIER', companyId: carrierId });
  const c = trip.consolidatedEwbs.find((x) => x.id === cid);
  if (!c) throw notFound('That consolidated e-way bill no longer exists.');
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);
  const list = c.ewayBills.map((e) => `<li>${esc(e.number)}</li>`).join('');
  return {
    contentType: 'text/html' as const,
    body: `<!doctype html><meta charset="utf-8"><title>Consolidated e-way bill ${esc(c.number)}</title><body style="font-family:Arial;margin:24px">${env.ewayProvider === 'mock' ? '<p style="background:#b42318;color:#fff;font-weight:700;text-align:center;padding:8px">MOCK &ndash; NOT A VALID E-WAY BILL</p>' : ''}<h1>Consolidated e-way bill ${esc(c.number)}</h1><p>Vehicle ${esc(c.vehicleNo)}. Status ${esc(c.status)}.</p><ul>${list}</ul>${env.ewayProvider === 'mock' ? '<p style="background:#b42318;color:#fff;font-weight:700;text-align:center;padding:8px">MOCK &ndash; NOT A VALID E-WAY BILL</p>' : ''}</body>`,
  };
}
