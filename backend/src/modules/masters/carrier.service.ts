import { prisma } from '../../lib/prisma';
import { badRequest, conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import { carrierInclude, toCarrierView } from './carrier.mapper';
import { parseCarrierUpdate, parseNewCarrier } from './carrier.validation';

async function findRow(shipperId: string, carrierId: string) {
  const row = await prisma.shipperCarrier.findUnique({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    include: carrierInclude,
  });
  if (!row) throw notFound('That carrier is not in your carrier list.');
  return row;
}

export async function listCarriers(shipperId: string) {
  const rows = await prisma.shipperCarrier.findMany({
    where: { shipperId },
    include: carrierInclude,
    orderBy: { carrier: { name: 'asc' } },
  });
  return { carriers: rows.map(toCarrierView).sort((a, b) => Number(b.isActive) - Number(a.isActive)) };
}

export async function getCarrier(shipperId: string, carrierId: string) {
  return { carrier: toCarrierView(await findRow(shipperId, carrierId)) };
}

/**
 * Adds a carrier to the shipper's carrier master. A carrier already on DigitRell (same name or
 * owner's mobile) is added to the list as is, rather than duplicated.
 */
export async function addCarrier(shipperId: string, actorId: string, body: Record<string, unknown>) {
  const { name, phone, details } = parseNewCarrier(body);

  const existing = await prisma.company.findFirst({
    where: { type: 'CARRIER', OR: [{ name: { equals: name, mode: 'insensitive' } }, { phone }] },
    include: { listedBy: { where: { shipperId } } },
  });
  if (existing?.listedBy.length) {
    const byName = existing.name.toLowerCase() === name.toLowerCase();
    throw conflict(
      `${existing.name} is already in your carrier list.`,
      byName
        ? { name: 'This carrier is already in your list. Edit it there.' }
        : { phone: `This number belongs to ${existing.name}, already in your list.` },
    );
  }
  if (existing && existing.name.toLowerCase() !== name.toLowerCase() && existing.phone === phone) {
    // Same mobile, different name: don't guess which is right.
    throw conflict(`This number belongs to ${existing.name}.`, {
      phone: `This number belongs to ${existing.name}. Use that name to add them.`,
    });
  }

  const carrierId = await prisma.$transaction(async (tx) => {
    const c = existing ?? (await tx.company.create({ data: { name, phone, type: 'CARRIER', status: 'INVITED' } }));
    await tx.shipperCarrier.create({ data: { shipperId, carrierId: c.id, ...details } });
    return c.id;
  });
  await audit(actorId, existing ? 'CARRIER_LISTED' : 'CARRIER_INVITED', {
    id: carrierId,
    name: existing?.name ?? name,
    byShipper: shipperId,
  });
  return { carrier: toCarrierView(await findRow(shipperId, carrierId)), alreadyOnDigitRell: !!existing };
}

export async function updateCarrier(
  shipperId: string,
  actorId: string,
  carrierId: string,
  body: Record<string, unknown>,
) {
  const current = await findRow(shipperId, carrierId);
  const { details, identity } = parseCarrierUpdate(body, current);
  if (identity.name || identity.phone) {
    const dup = await prisma.company.findFirst({
      where: {
        type: 'CARRIER',
        id: { not: current.carrierId },
        OR: [
          ...(identity.name ? [{ name: { equals: identity.name, mode: 'insensitive' as const } }] : []),
          ...(identity.phone ? [{ phone: identity.phone }] : []),
        ],
      },
    });
    if (dup) {
      throw badRequest(
        'Please fix the highlighted fields.',
        identity.name && dup.name.toLowerCase() === identity.name.toLowerCase()
          ? { name: `${dup.name} is already on DigitRell.` }
          : { phone: `This number belongs to ${dup.name}.` },
      );
    }
  }

  await prisma.$transaction(async (tx) => {
    if (identity.name || identity.phone) await tx.company.update({ where: { id: current.carrierId }, data: identity });
    await tx.shipperCarrier.update({
      where: { shipperId_carrierId: { shipperId, carrierId: current.carrierId } },
      data: details,
    });
  });
  await audit(actorId, 'CARRIER_UPDATED', {
    id: current.carrierId,
    changes: [...Object.keys(details), ...Object.keys(identity)],
  });
  return { carrier: toCarrierView(await findRow(shipperId, current.carrierId)) };
}
