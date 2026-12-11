import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { toNumber } from '../../utils/number.utils';
import { rateCardInclude, toRateCardView } from './rate-card.mapper';
import { validity } from './rate-card.utils';
import { parseRateCard } from './rate-card.validation';

export { EXPIRY_ALERT_DAYS } from './rate-card.constants';
export { daysToExpiry, expiringSoon, validity } from './rate-card.utils';

export async function assertListed(shipperId: string, carrierId: string) {
  const link = await prisma.shipperCarrier.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    include: { carrier: true },
  });
  if (!link) throw notFound('That carrier is not in your carrier list. Add it under Carriers first.');
  return link;
}

export async function listRateCards(shipperId: string, carrierId?: string) {
  const cards = await prisma.rateCard.findMany({
    where: { shipperId, ...(carrierId ? { carrierId } : {}) },
    include: rateCardInclude,
    orderBy: { carrier: { name: 'asc' } },
  });
  return { rateCards: cards.map(toRateCardView) };
}

export async function getRateCard(shipperId: string, carrierId: string) {
  await assertListed(shipperId, carrierId);
  const card = await prisma.rateCard.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    include: rateCardInclude,
  });
  return { rateCard: card ? toRateCardView(card) : null };
}

/** Creates or replaces a carrier's rate card (header and every line) in one step. */
export async function saveRateCard(
  shipperId: string,
  actorId: string,
  carrierId: string,
  body: Record<string, unknown>,
) {
  const link = await assertListed(shipperId, carrierId);
  const where = { shipperId_carrierId: { shipperId, carrierId: link.carrierId } };
  const saved = await prisma.rateCardLine.findMany({
    where: { rateCard: { shipperId, carrierId: link.carrierId } },
    select: { truckType: true },
  });
  const d = parseRateCard(
    body,
    saved.map((l) => l.truckType),
  );
  const lines = d.lines.map((l) => ({
    origin: l.origin,
    destination: l.destination,
    truckType: l.truckType,
    rate: new Prisma.Decimal(l.rate),
    detentionPerDay: l.detentionPerDay != null ? new Prisma.Decimal(l.detentionPerDay) : null,
    freeHours: l.freeHours,
    transitDays: l.transitDays,
  }));
  const existed = !!(await prisma.rateCard.findUnique({ where }));
  const card = await prisma.$transaction(async (tx) => {
    const c = await tx.rateCard.upsert({
      where,
      create: { shipperId, carrierId: link.carrierId, validFrom: d.validFrom, validTo: d.validTo, notes: d.notes },
      update: { validFrom: d.validFrom, validTo: d.validTo, notes: d.notes },
    });
    await tx.rateCardLine.deleteMany({ where: { rateCardId: c.id } });
    await tx.rateCardLine.createMany({ data: lines.map((l) => ({ ...l, rateCardId: c.id })) });
    return tx.rateCard.findUniqueOrThrow({ where: { id: c.id }, include: rateCardInclude });
  });
  await audit(actorId, existed ? 'RATE_CARD_UPDATED' : 'RATE_CARD_CREATED', {
    carrierId: link.carrierId,
    carrier: link.carrier.name,
    rates: lines.length,
  });
  return { status: existed ? 200 : 201, body: { rateCard: toRateCardView(card) } };
}

export async function deleteRateCard(shipperId: string, actorId: string, carrierId: string) {
  const link = await assertListed(shipperId, carrierId);
  const card = await prisma.rateCard.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId: link.carrierId } },
  });
  if (!card) throw notFound('This carrier has no rate card.');
  await prisma.rateCard.delete({ where: { id: card.id } });
  await audit(actorId, 'RATE_CARD_DELETED', { carrierId: link.carrierId, carrier: link.carrier.name });
}

/**
 * Agreed rates for one city pair and truck type, per carrier, from this shipper's current rate
 * cards. Cards that have expired or not started yet are left out.
 */
export async function agreedRates(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  carrierIds: string[],
) {
  const lines = await prisma.rateCardLine.findMany({
    where: {
      truckType,
      origin: { equals: origin, mode: 'insensitive' },
      destination: { equals: destination, mode: 'insensitive' },
      rateCard: { shipperId, carrierId: { in: carrierIds } },
    },
    include: { rateCard: true },
  });
  const rates = new Map<string, { rate: number; detentionPerDay: number | null; transitDays: number | null }>();
  for (const l of lines) {
    if (validity(l.rateCard) !== 'CURRENT') continue;
    rates.set(l.rateCard.carrierId, {
      rate: toNumber(l.rate)!,
      detentionPerDay: toNumber(l.detentionPerDay),
      transitDays: l.transitDays,
    });
  }
  return rates;
}
