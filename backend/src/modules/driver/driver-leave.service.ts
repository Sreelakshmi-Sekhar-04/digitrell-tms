import { prisma } from '../../lib/prisma';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../errors/http-error';
import { notifyCarrier, shortTitle } from '../notifications/notification.service';
import { NOTICE } from '../notifications/notification.kinds';
import { occupiedSlots, overlaps } from '../carrier/fleet/occupancy';
import { leaveRange } from '../carrier/fleet/leave.service';
import type { DriverCtx } from './driver.service';
import { leaveView } from './driver.mapper';

/** The driver's leave requests. A request waits for the carrier; only APPROVED leave blocks the driver for loads. */

const asDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const num = (iso: string) => Math.floor(asDate(iso).getTime() / 86_400_000);

export async function listLeaves(d: DriverCtx) {
  const rows = await prisma.driverLeave.findMany({
    where: { driverId: d.driverId, carrierId: d.carrierId },
    orderBy: { fromDate: 'desc' },
    take: 60,
  });
  return { leaves: rows.map(leaveView) };
}

export async function requestLeave(d: DriverCtx, input: { from: string; to: string; reason: string | null }) {
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${d.driverId}))`;
    const clash = await tx.driverLeave.findFirst({
      where: {
        carrierId: d.carrierId,
        driverId: d.driverId,
        cancelledAt: null,
        status: { in: ['PENDING', 'APPROVED'] },
        fromDate: { lte: asDate(input.to) },
        toDate: { gte: asDate(input.from) },
      },
    });
    if (clash)
      throw new HttpError(409, 'LEAVE_OVERLAP', `You already have leave on ${leaveRange(clash.fromDate, clash.toDate)}.`);
    return tx.driverLeave.create({
      data: {
        carrierId: d.carrierId,
        driverId: d.driverId,
        fromDate: asDate(input.from),
        toDate: asDate(input.to),
        reason: input.reason,
        createdById: d.actorId,
        status: 'PENDING',
        requestedBy: 'DRIVER',
      },
    });
  });
  const win = { start: num(input.from), end: num(input.to) };
  const trips = (await occupiedSlots({ carrierId: d.carrierId, driverId: d.driverId })).filter((s) => overlaps(s, win));
  await audit(d.actorId, 'DRIVER_LEAVE_REQUESTED', { driver: d.name, from: input.from, to: input.to });
  await notifyCarrier(d.carrierId, {
    kind: NOTICE.DRIVER_LEAVE_REQUESTED,
    title: shortTitle(`${d.name.split(/\s+/)[0]} asks for leave ${leaveRange(row.fromDate, row.toDate)}`),
    body: trips.length ? `Assigned to ${trips.map((t) => t.number).join(', ')} in those days.` : input.reason ?? undefined,
  });
  return { leave: leaveView(row) };
}

/** Only a request still waiting can be taken back. */
export async function cancelRequest(d: DriverCtx, leaveId: string) {
  const l = await prisma.driverLeave.findFirst({ where: { id: leaveId, driverId: d.driverId, carrierId: d.carrierId } });
  if (!l) throw notFound('That leave request was not found.');
  const done = await prisma.driverLeave.updateMany({
    where: { id: l.id, status: 'PENDING', cancelledAt: null },
    data: { cancelledAt: new Date() },
  });
  if (!done.count) throw new HttpError(409, 'DECIDED', 'This request has already been decided or cancelled.');
  await audit(d.actorId, 'DRIVER_LEAVE_REQUEST_CANCELLED', { driver: d.name, from: l.fromDate.toISOString().slice(0, 10) });
  return { ok: true };
}
