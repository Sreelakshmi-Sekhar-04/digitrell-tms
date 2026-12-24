import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError, notFound } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { toNumber } from '../../utils/number.utils';
import { notifyCarrier } from '../notifications/notification.service';
import { auditWith, inTxValue, type AuditMeta, type Db } from './trip.tx';
import type { ShipperActor } from './trip.types';
import {
  invoiceKey,
  readInvoiceHeader,
  readTaxFields,
  withTaxAmounts,
  type InvoiceHeaderInput,
} from './invoice.validation';
import { taxOf } from './material.mapper';

/*
 * Goods invoices (docs/carrier/eway-bill-design.md §1, §5): the shipper's invoice behind each e-way bill.
 * Cargo lines are recreated on every booking edit, so an invoice is rebuilt from the lines' invoice number
 * (syncGoodsInvoices) and the lines point at it. After award only the narrow PATCH below changes tax data.
 */

const day = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00.000Z`) : null);
const dec = (n: number | null | undefined) => (n == null ? null : new Prisma.Decimal(n));
/** An invoice with a pending or active e-way bill cannot change: the government copy would disagree. */
const LIVE_EWB = ['PENDING', 'ACTIVE'];

/**
 * Makes the trip's GoodsInvoice rows match its cargo lines: one per distinct invoice number (case and
 * spaces ignored), upserted, with each line pointing at its invoice. `headers` carries the optional
 * header fields from the booking; fields not given are left as they are. Invoices no line carries any
 * more are removed unless an e-way bill hangs on them. The lines keep invoiceNo/Date/Value this release.
 */
export async function syncGoodsInvoices(db: Db, tripId: string, headers: InvoiceHeaderInput[] = []) {
  const lines = await db.tripMaterial.findMany({ where: { tripId }, orderBy: { position: 'asc' } });
  const header = new Map(headers.map((h) => [invoiceKey(h.number), h]));
  const groups = new Map<string, typeof lines>();
  for (const l of lines) {
    if (!l.invoiceNo) continue;
    const key = invoiceKey(l.invoiceNo);
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  for (const [numberKey, group] of groups) {
    const h = header.get(numberKey);
    const first = group[0]!;
    const date = h?.date !== undefined ? day(h.date) : (group.find((l) => l.invoiceDate)?.invoiceDate ?? undefined);
    const value =
      h?.value !== undefined ? dec(h.value) : (group.find((l) => l.invoiceValue != null)?.invoiceValue ?? undefined);
    const fields = {
      date,
      value,
      otherValue: h?.otherValue === undefined ? undefined : dec(h.otherValue),
      docType: h?.docType,
      supplyType: h?.supplyType ?? undefined,
      subSupplyType: h?.subSupplyType,
      transactionType: h?.transactionType,
      fromGstin: h?.fromGstin,
      toGstin: h?.toGstin,
    };
    const inv = await db.goodsInvoice.upsert({
      where: { tripId_numberKey: { tripId, numberKey } },
      create: { tripId, number: first.invoiceNo!, numberKey, ...fields, date: date ?? null, value: value ?? null },
      update: { number: first.invoiceNo!, ...fields },
    });
    await db.tripMaterial.updateMany({ where: { id: { in: group.map((l) => l.id) } }, data: { invoiceId: inv.id } });
  }
  await db.goodsInvoice.deleteMany({
    where: { tripId, numberKey: { notIn: [...groups.keys()] }, ewayBills: { none: {} } },
  });
}

// ---------- shipper read and post-award edit ----------

async function loadInvoices(db: Db, tripId: string) {
  return db.goodsInvoice.findMany({
    where: { tripId },
    orderBy: { createdAt: 'asc' },
    include: {
      materials: { orderBy: { position: 'asc' } },
      ewayBills: { where: { status: { in: LIVE_EWB } }, select: { id: true } },
    },
  });
}

type InvoiceRow = Awaited<ReturnType<typeof loadInvoices>>[number];

const toDto = (i: InvoiceRow) => ({
  id: i.id,
  number: i.number,
  date: i.date ? i.date.toISOString().slice(0, 10) : null,
  value: toNumber(i.value),
  otherValue: toNumber(i.otherValue),
  docType: i.docType,
  supplyType: i.supplyType,
  subSupplyType: i.subSupplyType,
  transactionType: i.transactionType,
  fromGstin: i.fromGstin,
  toGstin: i.toGstin,
  /** True while a pending or active e-way bill hangs on this invoice: the data can no longer change. */
  locked: i.ewayBills.length > 0,
  materials: i.materials.map((m) => ({
    id: m.id,
    name: m.name,
    packageQty: m.packageQty,
    packageUnit: m.packageUnit,
    weightKg: toNumber(m.weightKg),
    ...taxOf(m),
  })),
});

async function ownTrip(db: Db, tripId: string, shipperId: string) {
  const trip = await db.trip.findFirst({
    where: { id: tripId, shipperId },
    select: {
      id: true,
      number: true,
      status: true,
      carrierId: true,
      pickupAddress: { select: { gstin: true } },
      dropAddress: { select: { gstin: true } },
    },
  });
  if (!trip) throw notFound('No such shipment.');
  return trip;
}

/** GET /trips/:id/goods-invoices: the invoices with their lines' tax data, plus the GSTINs used when none is set. */
export async function listGoodsInvoices(tripId: string, shipperId: string) {
  const trip = await ownTrip(prisma, tripId, shipperId);
  const invoices = await loadInvoices(prisma, tripId);
  return {
    pickupGstin: trip.pickupAddress?.gstin ?? null,
    dropGstin: trip.dropAddress?.gstin ?? null,
    editable: !['CLOSED', 'CANCELLED'].includes(trip.status),
    invoices: invoices.map(toDto),
  };
}

/**
 * PATCH /trips/:id/goods-invoices/:invoiceId. Header keys present are changed (empty clears). `materials`
 * lists lines by id; each line sent replaces that line's tax fields. Name, quantity of packages and weight
 * are never touched. 409 EWB_ACTIVE while a pending or active e-way bill exists for the invoice.
 */
export async function patchGoodsInvoice(
  tripId: string,
  invoiceId: string,
  shipperId: string,
  actor: ShipperActor,
  body: Record<string, unknown>,
) {
  return inTxValue(async (db) => {
    const trip = await ownTrip(db, tripId, shipperId);
    if (['CLOSED', 'CANCELLED'].includes(trip.status))
      throw new HttpError(409, 'WRONG_STATE', 'This shipment is closed, so its invoices cannot change.');
    const inv = (await loadInvoices(db, tripId)).find((i) => i.id === invoiceId);
    if (!inv) throw notFound('No such invoice on this shipment.');
    if (inv.ewayBills.length)
      throw new HttpError(
        409,
        'EWB_ACTIVE',
        'An e-way bill is already made for this invoice. Ask the carrier to cancel it before changing the data.',
      );

    const v = new Validator(body);
    const header = readInvoiceHeader(v, body, (f) => f);
    const lines: { id: string; tax: ReturnType<typeof readTaxFields> }[] = [];
    if (body.materials != null && !Array.isArray(body.materials)) v.fail('materials', 'Send the lines as a list.');
    else
      ((body.materials as unknown[]) ?? []).forEach((item, i) => {
        const m = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const id = String(m.id ?? '');
        if (!inv.materials.some((l) => l.id === id)) return v.fail(`materials.${i}.id`, 'This line is not on this invoice.');
        lines.push({ id, tax: readTaxFields(v, m, (f) => `materials.${i}.${f}`) });
      });
    v.done();

    const data: Prisma.GoodsInvoiceUpdateInput = {
      ...(header.date !== undefined && { date: day(header.date) }),
      ...(header.value !== undefined && { value: dec(header.value) }),
      ...(header.otherValue !== undefined && { otherValue: dec(header.otherValue) }),
      ...(header.docType !== undefined && { docType: header.docType }),
      ...(header.supplyType !== undefined && { supplyType: header.supplyType ?? 'O' }),
      ...(header.subSupplyType !== undefined && { subSupplyType: header.subSupplyType }),
      ...(header.transactionType !== undefined && { transactionType: header.transactionType }),
      ...(header.fromGstin !== undefined && { fromGstin: header.fromGstin }),
      ...(header.toGstin !== undefined && { toGstin: header.toGstin }),
    };
    // Always touch the invoice, even for a lines-only edit: open carrier data requests close on its updatedAt.
    if (Object.keys(data).length || lines.length) await db.goodsInvoice.update({ where: { id: inv.id }, data: { ...data, updatedAt: new Date() } });
    for (const l of lines) await db.tripMaterial.update({ where: { id: l.id }, data: withTaxAmounts(l.tax) });
    const changes = [...Object.keys(header), ...(lines.length ? ['materials'] : [])];

    return {
      invoice: toDto((await loadInvoices(db, tripId)).find((i) => i.id === invoiceId)!),
      after: async (meta?: AuditMeta) => {
        await auditWith(meta)(
          actor.id,
          'GOODS_INVOICE_UPDATED',
          { invoice: inv.number, changes },
          { tripId: trip.id },
        );
        await notifyCarrier(trip.carrierId, {
          kind: 'INVOICE_DATA_UPDATED',
          tripId: trip.id,
          title: `${trip.number}: invoice ${inv.number} data was updated`,
          body: 'The shipper changed the invoice or tax details. Check them before you generate the e-way bill.',
        });
      },
    };
  });
}
