import { prisma } from '../../lib/prisma';
import { conflict, notFound } from '../../errors/http-error';
import { audit } from '../../lib/audit';
import type { Prisma } from '@prisma/client';
import { Validator } from '../../validation/validator';
import { ANY_TRUCK, truckOptions } from './vehicle-type.service';
import { cityCase } from './master.utils';
import { laneInclude, toLaneView, type LaneRow } from './lane.mapper';

/**
 * Validates a lane (and checks the chosen carriers against this shipper's carrier list).
 * The budget is no longer part of a lane: it is entered on each booking
 * (a `budget` sent here is ignored, so older clients keep working).
 */
export type ListedCarrier = Prisma.ShipperCarrierGetPayload<{ include: { carrier: { select: { name: true } } } }>;

/** `preloaded`: the shipper's carrier list, already loaded (bulk upload checks many rows with one query). */
export async function readLane(
  body: Record<string, unknown>,
  shipperId: string,
  current?: LaneRow,
  preloaded?: ListedCarrier[],
) {
  const v = new Validator(body);
  const partial = !!current;
  const out: {
    origin?: string;
    destination?: string;
    truckType?: string;
    isActive?: boolean;
    carrierIds?: string[];
    distanceKm?: number | null;
  } = {};
  if (!partial || v.has('origin'))
    out.origin = v.text('origin', 'the pickup city', { required: true, max: 60 }) ?? undefined;
  if (!partial || v.has('destination'))
    out.destination = v.text('destination', 'the drop city', { required: true, max: 60 }) ?? undefined;
  if (!partial || v.has('truckType'))
    out.truckType = v.oneOf('truckType', 'truck type', [ANY_TRUCK, ...truckOptions(current?.truckType)]) ?? undefined;
  if (v.has('isActive')) out.isActive = Boolean(body.isActive);
  // Road distance, printed on the LR (optional; empty clears it).
  if (v.has('distanceKm'))
    out.distanceKm =
      body.distanceKm == null || body.distanceKm === '' ? null : v.int('distanceKm', 'the distance in km', 1, 5000);
  if (!partial || v.has('carrierIds')) {
    const ids = Array.isArray(body.carrierIds) ? [...new Set(body.carrierIds.map(String))] : [];
    if (ids.length) {
      // Only carriers in this shipper's carrier master, and in use, can be approved on a lane.
      const listed = preloaded
        ? preloaded.filter((l) => ids.includes(l.carrierId))
        : await prisma.shipperCarrier.findMany({
            where: { shipperId, carrierId: { in: ids } },
            include: { carrier: { select: { name: true } } },
          });
      const keptOn = new Set(current?.carriers.map((c) => c.carrierId));
      if (listed.length !== ids.length)
        v.fail('carrierIds', 'One of the chosen carriers is not in your carrier list. Refresh and choose again.');
      else {
        const off = listed.find((l) => !l.isActive && !keptOn.has(l.carrierId));
        if (off)
          v.fail(
            'carrierIds',
            `${off.carrier.name} is marked not in use in your carrier list. Turn it back on there first.`,
          );
      }
    }
    out.carrierIds = ids;
  }
  if (out.origin) out.origin = cityCase(out.origin);
  if (out.destination) out.destination = cityCase(out.destination);

  const origin = out.origin ?? current?.origin;
  const destination = out.destination ?? current?.destination;
  if (origin && destination && origin.toLowerCase() === destination.toLowerCase())
    v.fail('destination', 'Drop city must differ from pickup city.');

  v.done();
  return out;
}

async function assertUnique(
  shipperId: string,
  l: { origin?: string; destination?: string; truckType?: string },
  exceptId?: string,
) {
  if (!l.origin || !l.destination || !l.truckType) return;
  const dup = await prisma.lane.findFirst({
    where: {
      shipperId,
      origin: { equals: l.origin, mode: 'insensitive' },
      destination: { equals: l.destination, mode: 'insensitive' },
      truckType: l.truckType,
      NOT: exceptId ? { id: exceptId } : undefined,
    },
  });
  if (dup) {
    throw conflict(`${dup.origin} → ${dup.destination} with ${dup.truckType} already exists.`, {
      destination: 'This lane already exists. Edit it instead.',
    });
  }
}

export async function listLanes(shipperId: string) {
  const lanes = await prisma.lane.findMany({
    where: { shipperId },
    include: laneInclude,
    orderBy: [{ isActive: 'desc' }, { origin: 'asc' }, { destination: 'asc' }],
  });
  return { lanes: lanes.map(toLaneView) };
}

export async function createLane(shipperId: string, actorId: string, body: Record<string, unknown>) {
  const d = await readLane(body, shipperId);
  await assertUnique(shipperId, d);
  const lane = await prisma.lane.create({
    data: {
      shipperId,
      origin: d.origin!,
      destination: d.destination!,
      truckType: d.truckType!,
      distanceKm: d.distanceKm ?? null,
      carriers: { create: d.carrierIds!.map((carrierId) => ({ carrierId })) },
    },
    include: laneInclude,
  });
  await audit(actorId, 'LANE_CREATED', {
    id: lane.id,
    lane: `${lane.origin} → ${lane.destination}`,
    carriers: d.carrierIds!.length,
  });
  return { lane: toLaneView(lane) };
}

export async function updateLane(shipperId: string, actorId: string, id: string, body: Record<string, unknown>) {
  const current = await prisma.lane.findFirst({ where: { id, shipperId }, include: laneInclude });
  if (!current) throw notFound('That lane no longer exists.');
  const d = await readLane(body, shipperId, current);
  await assertUnique(
    shipperId,
    {
      origin: d.origin ?? current.origin,
      destination: d.destination ?? current.destination,
      truckType: d.truckType ?? current.truckType,
    },
    current.id,
  );
  const lane = await prisma.$transaction(async (tx) => {
    if (d.carrierIds) {
      await tx.laneCarrier.deleteMany({ where: { laneId: current.id } });
      await tx.laneCarrier.createMany({ data: d.carrierIds.map((carrierId) => ({ laneId: current.id, carrierId })) });
    }
    return tx.lane.update({
      where: { id: current.id },
      data: {
        origin: d.origin,
        destination: d.destination,
        truckType: d.truckType,
        isActive: d.isActive,
        distanceKm: d.distanceKm,
      },
      include: laneInclude,
    });
  });
  const changes = Object.keys(d);
  await audit(actorId, 'LANE_UPDATED', { id: lane.id, changes });
  return { lane: toLaneView(lane) };
}
