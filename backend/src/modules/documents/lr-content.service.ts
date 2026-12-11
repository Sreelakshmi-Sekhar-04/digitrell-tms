import type { Address, Consignee, ConsigneeContact, Driver, LrDetail, LrItem } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { PACKAGE_TYPES } from '../../constants/lr.constants';
import type { TripFull } from '../tender/tender.service';

/**
 * The content of a lorry receipt, resolved from the trip, the masters and the carrier's working copy (LrDetail).
 * `buildPrefill` reads the live masters; `resolveLr` merges the working copy into the full LR that is frozen in
 * Document.snapshot when the number is issued. `missingOf` lists what is still needed before it can be issued.
 */

export type LrDetailRow = LrDetail & { items: LrItem[] };

const join = (...p: (string | null | undefined)[]) =>
  p
    .map((x) => (x ?? '').trim())
    .filter(Boolean)
    .join(', ');

export const addressText = (a: Address | null) =>
  a ? join(a.line1, a.line2, a.area, a.city, a.district, a.state, a.postalCode) : '';

const contactText = (name?: string | null, phone?: string | null) => join(name, phone) || null;

export async function buildPrefill(trip: TripFull, draft?: Pick<LrDetail, 'ewayValidUntil' | 'freightAmount'> | null) {
  const [shipper, carrier, consignee, contact, driver, truck] = await Promise.all([
    prisma.company.findUnique({ where: { id: trip.shipperId } }),
    trip.carrierId ? prisma.company.findUnique({ where: { id: trip.carrierId } }) : null,
    trip.consigneeId ? prisma.consignee.findUnique({ where: { id: trip.consigneeId } }) : null,
    trip.consigneeContactId ? prisma.consigneeContact.findUnique({ where: { id: trip.consigneeContactId } }) : null,
    trip.driverId ? prisma.driver.findUnique({ where: { id: trip.driverId } }) : null,
    trip.truckId ? prisma.truck.findUnique({ where: { id: trip.truckId } }) : null,
  ]);
  return prefillOf(trip, { shipper, carrier, consignee, contact, driver, truck }, draft);
}

type Parts = {
  shipper: { name: string; gstin: string | null; pan: string | null; address: string | null } | null;
  carrier: { name: string; gstin: string | null; pan: string | null; address: string | null } | null;
  consignee: Consignee | null;
  contact: ConsigneeContact | null;
  driver: Driver | null;
  truck: { truckType: string } | null;
};

function prefillOf(trip: TripFull, p: Parts, draft?: Pick<LrDetail, 'ewayValidUntil' | 'freightAmount'> | null) {
  const eway = trip.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
  const drop = trip.dropAddress;
  const c = p.consignee;
  const from = trip.pickupAddress?.city ?? trip.lane?.origin ?? '';
  const to = drop?.city ?? trip.lane?.destination ?? '';
  return {
    consignor: {
      name: p.shipper?.name ?? '',
      gstin: p.shipper?.gstin ?? null,
      pan: p.shipper?.pan ?? null,
      address: p.shipper?.address ?? '',
      pickupAddress: addressText(trip.pickupAddress),
      contact: contactText(trip.pickupAddress?.contactName, trip.pickupAddress?.contactPhone),
    },
    consignee: {
      name: c?.name ?? drop?.name ?? '',
      legalName: c?.legalName ?? c?.name ?? drop?.name ?? '',
      gstin: c?.gstin ?? 'Unregistered',
      pan: c?.pan ?? null,
      registeredAddress: c ? join(c.line1, c.line2, c.area, c.city, c.district, c.state, c.postalCode) : '',
      deliveryAddress: addressText(drop),
      contact:
        p.contact
          ? contactText(p.contact.name, p.contact.phone)
          : (trip.receiverContact ?? contactText(c?.contactName ?? drop?.contactName, c?.phone ?? drop?.contactPhone)),
    },
    route: { from, to, lane: from && to ? `${from} → ${to}` : '' },
    vehicle: {
      number: trip.truckNumber ?? '',
      truckType: p.truck?.truckType ?? trip.truckType ?? '',
      bodyType: trip.bodyType ?? '',
    },
    driver: { name: trip.driverName ?? '', phone: trip.driverPhone ?? '', licenceNumber: p.driver?.licenceNumber ?? '' },
    carrier: {
      name: p.carrier?.name ?? trip.carrier?.name ?? '',
      address: p.carrier?.address ?? '',
      gstin: p.carrier?.gstin ?? null,
      pan: p.carrier?.pan ?? null,
    },
    eway: { number: eway?.number ?? null, validUntil: isoDate(eway?.validUntil ?? draft?.ewayValidUntil ?? null) },
    freight: { agreed: toNumber(trip.awardedAmount), lr: toNumber(draft?.freightAmount) },
    refs: { shipmentNo: trip.number, bookingRef: trip.reference ?? null, deliveryOrderNo: trip.deliveryOrderNo ?? null },
  };
}
export type LrPrefill = ReturnType<typeof prefillOf>;

const num = (d: { toString(): string } | null | undefined) => toNumber(d);

/** The full LR: every section as printed. Money and weights are plain numbers. */
export function resolveLr(trip: TripFull, d: LrDetailRow, pre: LrPrefill) {
  const items = [...d.items]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      packages: i.packages,
      packageType: i.packageType,
      packingType: i.packingType,
      description: i.description,
      actualWeight: num(i.actualWeight) ?? 0,
      chargedWeight: num(i.chargedWeight),
      weightUnit: i.weightUnit,
      invoiceNo: i.invoiceNo,
      invoiceValue: num(i.invoiceValue),
      remarks: i.remarks,
    }));
  return {
    version: 1,
    header: {
      carrier: pre.carrier,
      bookingBranch: d.bookingBranch,
      deliveryBranch: d.deliveryBranch,
      ...pre.refs,
    },
    consignor: pre.consignor,
    consignee: pre.consignee,
    route: { ...pre.route, distanceKm: d.distanceKm },
    vehicle: pre.vehicle,
    driver: pre.driver,
    eway: { number: pre.eway.number, validUntil: pre.eway.validUntil ?? isoDate(d.ewayValidUntil) },
    items,
    totals: {
      packages: items.reduce((a, i) => a + i.packages, 0),
      actualWeight: Math.round(items.reduce((a, i) => a + i.actualWeight, 0) * 100) / 100,
      chargedWeight: Math.round(items.reduce((a, i) => a + (i.chargedWeight ?? i.actualWeight), 0) * 100) / 100,
    },
    freight: {
      agreed: pre.freight.agreed,
      amount: num(d.freightAmount),
      type: d.freightType,
      paymentStatus: d.paymentStatus,
      gstPayer: d.gstPayer,
      gstRatePct: num(d.gstRatePct),
      gstAmount: num(d.gstAmount),
      remarks: d.freightRemarks,
    },
    terms: {
      riskType: d.riskType,
      insurer: d.insurer,
      policyNo: d.policyNo,
      insuredValue: num(d.insuredValue),
      specialHandling: d.specialHandling,
      conditions: d.terms,
      remarks: d.remarks,
    },
    signatures: {
      consignorAckName: d.consignorAckName,
      consignorAckAt: d.consignorAckAt,
      carrierRepName: d.carrierRepName,
    },
    copyLabels: d.copyLabels,
  };
}
export type LrContent = ReturnType<typeof resolveLr>;

/** What must be filled in before the LR number can be issued (human labels). */
export function missingOf(c: LrContent): string[] {
  const m: string[] = [];
  if (!c.consignor.name) m.push('Consignor name');
  if (!c.consignor.address && !c.consignor.pickupAddress) m.push('Consignor address');
  if (!c.consignee.name) m.push('Consignee name');
  if (!c.consignee.deliveryAddress) m.push('Consignee delivery address');
  if (!c.route.from) m.push('From (pickup city)');
  if (!c.route.to) m.push('To (delivery city)');
  if (!c.vehicle.number) m.push('Vehicle number');
  if (!c.driver.name) m.push('Driver name');
  if (!c.items.length) m.push('At least one goods line');
  c.items.forEach((i, n) => {
    const at = `Goods line ${n + 1}`;
    if (!(i.packages > 0)) m.push(`${at}: packages`);
    if (!i.description) m.push(`${at}: description`);
    if (!(i.actualWeight > 0)) m.push(`${at}: actual weight`);
  });
  if (!c.freight.type) m.push('Freight payment type');
  return m;
}

/** The LrDetail for a trip, created from the trip, its materials and the carrier's LR series on first use. */
export async function ensureDraft(trip: TripFull, carrierId: string): Promise<LrDetailRow> {
  const existing = await prisma.lrDetail.findUnique({ where: { tripId: trip.id }, include: { items: true } });
  if (existing) return existing;
  const series = await prisma.lrSeries.findUnique({ where: { carrierId } });
  const weight = num(trip.weightKg) ?? 0;
  const lines = trip.materials.length
    ? trip.materials.map((m) => ({
        packages: m.packageQty,
        packageType: packageTypeOf(m.packageUnit),
        description: m.name,
      }))
    : [{ packages: 1, packageType: 'OTHER', description: trip.material ?? '' }];
  try {
    return await prisma.lrDetail.create({
      data: {
        tripId: trip.id,
        bookingBranch: series?.bookingBranch ?? null,
        terms: series?.terms ?? null,
        riskType: series?.defaultRisk ?? null,
        freightAmount: trip.awardedAmount,
        items: {
          create: lines.map((l, i) => ({ position: i + 1, ...l, actualWeight: i === 0 ? weight : 0, weightUnit: 'KG' })),
        },
      },
      include: { items: true },
    });
  } catch (err) {
    // Two first requests at once: the other one created it.
    const again = await prisma.lrDetail.findUnique({ where: { tripId: trip.id }, include: { items: true } });
    if (again) return again;
    throw err;
  }
}

/** Maps a booking's package unit ("Cartons", "pallet") to an LR package type; anything else is OTHER. */
export function packageTypeOf(unit: string | null | undefined): (typeof PACKAGE_TYPES)[number] {
  const u = (unit ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  return (
    PACKAGE_TYPES.find((t) => t !== 'OTHER' && (u === t || u === t.slice(0, -1) || u.startsWith(t.slice(0, -1)))) ?? 'OTHER'
  );
}
