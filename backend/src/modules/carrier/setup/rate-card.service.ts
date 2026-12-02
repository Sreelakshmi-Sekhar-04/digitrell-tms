import { Prisma, type CarrierRate } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { conflict, notFound } from '../../../errors/http-error';
import { isoDate } from '../../../utils/format.utils';
import { RATE_STATUS_ORDER } from './setup.constants';
import { rateView } from './rate-card.mapper';

// ---------- Shippers this carrier works for ----------

/** Shippers that approved this carrier on at least one lane (choices for a shipper-specific rate). */
export async function myShippers(carrierId: string) {
  const rows = await prisma.laneCarrier.findMany({
    where: { carrierId },
    select: { lane: { select: { shipper: { select: { id: true, name: true } } } } },
  });
  const map = new Map(rows.map((r) => [r.lane.shipper.id, r.lane.shipper.name]));
  return [...map].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

const shipperMap = async (carrierId: string) => new Map((await myShippers(carrierId)).map((s) => [s.id, s.name]));

export async function worksWithShipper(carrierId: string, shipperId: string) {
  return (await myShippers(carrierId)).some((s) => s.id === shipperId);
}

// ---------- Rate cards ----------

/** Two active lines for the same shipper, lane and truck type may not cover the same dates. */
async function assertNoOverlap(
  carrierId: string,
  r: {
    shipperId: string | null;
    origin: string;
    destination: string;
    truckType: string;
    validFrom: Date;
    validTo: Date;
    isActive: boolean;
  },
  exceptId?: string,
) {
  if (!r.isActive) return;
  const clash = await prisma.carrierRate.findFirst({
    where: {
      carrierId,
      isActive: true,
      shipperId: r.shipperId,
      truckType: r.truckType,
      origin: { equals: r.origin, mode: 'insensitive' },
      destination: { equals: r.destination, mode: 'insensitive' },
      validFrom: { lte: r.validTo },
      validTo: { gte: r.validFrom },
      NOT: exceptId ? { id: exceptId } : undefined,
    },
  });
  if (clash) {
    throw conflict(
      `You already have a rate for this lane and truck from ${isoDate(clash.validFrom)} to ${isoDate(clash.validTo)}.`,
      {
        validFrom: 'These dates overlap another rate. End the old rate first or change the dates.',
      },
    );
  }
}

export async function listRateCards(carrierId: string, includeInactive: boolean) {
  const [rows, shippers] = await Promise.all([
    prisma.carrierRate.findMany({
      where: { carrierId, ...(includeInactive ? {} : { isActive: true }) },
      orderBy: [{ origin: 'asc' }, { destination: 'asc' }, { validFrom: 'desc' }],
    }),
    shipperMap(carrierId),
  ]);
  return rows
    .map((r) => rateView(r, shippers))
    .sort((a, b) => RATE_STATUS_ORDER[a.status] - RATE_STATUS_ORDER[b.status]);
}

export async function createRateCard(carrierId: string, userId: string, input: Prisma.CarrierRateUncheckedUpdateInput) {
  const data = input as Prisma.CarrierRateUncheckedCreateInput;
  await assertNoOverlap(carrierId, {
    ...data,
    shipperId: data.shipperId ?? null,
    isActive: true,
    validFrom: data.validFrom as Date,
    validTo: data.validTo as Date,
  });
  const r = await prisma.carrierRate.create({ data: { ...data, carrierId } });
  await audit(userId, 'RATE_CARD_ADDED', { id: r.id, lane: `${r.origin} → ${r.destination}`, rate: r.rate.toString() });
  return rateView(r, await shipperMap(carrierId));
}

export async function loadRateCard(id: string, carrierId: string) {
  const existing = await prisma.carrierRate.findFirst({ where: { id, carrierId } });
  if (!existing) throw notFound('That rate no longer exists.');
  return existing;
}

export async function updateRateCard(
  carrierId: string,
  userId: string,
  existing: CarrierRate,
  data: Prisma.CarrierRateUncheckedUpdateInput,
) {
  const merged = { ...existing, ...data } as CarrierRate;
  await assertNoOverlap(carrierId, merged, existing.id);
  const r = await prisma.carrierRate.update({ where: { id: existing.id }, data });
  await audit(userId, data.isActive === false ? 'RATE_CARD_DEACTIVATED' : 'RATE_CARD_UPDATED', {
    id: r.id,
    changes: Object.keys(data),
    before: {
      rate: existing.rate.toString(),
      bandPct: existing.bandPct.toString(),
      validTo: isoDate(existing.validTo),
    },
  });
  return rateView(r, await shipperMap(carrierId));
}
