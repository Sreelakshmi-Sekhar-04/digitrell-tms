import { prisma } from '../../../lib/prisma';
import { audit } from '../../../lib/audit';
import { HttpError, badRequest, notFound } from '../../../errors/http-error';
import { loadDriver } from './driver.service';
import { notifyDriver, shortTitle } from '../../notifications/notification.service';
import { NOTICE } from '../../notifications/notification.kinds';
import { dayNum, dayText, occupiedSlots, overlaps } from './occupancy';

/** Driver leave: whole days (from and to both included). Cancelled leave stays on record. */

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const num = (iso: string) => Math.floor(asDate(iso).getTime() / DAY);
export const leaveRange = (from: Date, to: Date) =>
  from.getTime() === to.getTime() ? dayText(dayNum(from)) : `${dayText(dayNum(from))}–${dayText(dayNum(to))}`;

const view = (l: { id: string; fromDate: Date; toDate: Date; reason: string | null; createdAt: Date; status?: string }) => ({
  status: l.status ?? 'APPROVED',
  id: l.id,
  from: l.fromDate.toISOString().slice(0, 10),
  to: l.toDate.toISOString().slice(0, 10),
  reason: l.reason,
  createdAt: l.createdAt,
});

/** Upcoming and current leave of one driver (own company only). */
export async function listLeave(carrierId: string, driverId: string) {
  await loadDriver(driverId, carrierId);
  const rows = await prisma.driverLeave.findMany({
    where: { carrierId, driverId, cancelledAt: null, status: { in: ['PENDING', 'APPROVED'] }, toDate: { gte: asDate(new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)) } },
    orderBy: { fromDate: 'asc' },
  });
  return { leave: rows.map(view) };
}

export async function addLeave(
  carrierId: string,
  me: string,
  driverId: string,
  body: { from?: unknown; to?: unknown; reason?: unknown; force?: unknown },
) {
  const d = await loadDriver(driverId, carrierId);
  const from = typeof body.from === 'string' ? body.from : '';
  const to = typeof body.to === 'string' ? body.to : '';
  const fields: Record<string, string> = {};
  if (!ISO.test(from) || Number.isNaN(+asDate(from))) fields.from = 'Pick the first day of leave.';
  if (!ISO.test(to) || Number.isNaN(+asDate(to))) fields.to = 'Pick the last day of leave.';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length > 200) fields.reason = 'Keep the reason under 200 characters.';
  if (!fields.from && !fields.to && num(to) < num(from)) fields.to = 'The last day cannot be before the first day.';
  if (Object.keys(fields).length) throw badRequest('Please fix the highlighted fields.', fields);

  const win = { start: num(from), end: num(to) };
  const trips = (await occupiedSlots({ carrierId, driverId })).filter((s) => overlaps(s, win));
  if (trips.length && body.force !== true)
    throw new HttpError(
      409,
      'DRIVER_HAS_TRIPS',
      `${d.name} is assigned to ${trips.map((t) => t.number).join(', ')} in those days. Change the driver on the shipment, or save the leave anyway.`,
      { trips: trips.map((t) => t.number).join(', ') },
    );

  // One driver's leave is saved one at a time: the lock makes check-then-create safe against two quick requests.
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${driverId}))`;
    const clash = await tx.driverLeave.findFirst({
      where: { carrierId, driverId, cancelledAt: null, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: asDate(to) }, toDate: { gte: asDate(from) } },
    });
    if (clash)
      throw new HttpError(409, 'LEAVE_OVERLAP', `${d.name} already has leave on ${leaveRange(clash.fromDate, clash.toDate)}. Cancel it first or pick other days.`);

    return tx.driverLeave.create({
      data: { carrierId, driverId, fromDate: asDate(from), toDate: asDate(to), reason: reason || null, createdById: me },
    });
  });
  await audit(me, 'DRIVER_LEAVE_ADDED', { driver: d.name, from, to, ...(trips.length ? { forcedOver: trips.map((t) => t.number).join(', ') } : {}) }, { reason: reason || undefined });
  return { leave: view(row) };
}

export async function cancelLeave(carrierId: string, me: string, driverId: string, leaveId: string) {
  const d = await loadDriver(driverId, carrierId);
  const l = await prisma.driverLeave.findFirst({ where: { id: leaveId, carrierId, driverId, cancelledAt: null } });
  if (!l) throw notFound('That leave no longer exists.');
  await prisma.driverLeave.update({ where: { id: l.id }, data: { cancelledAt: new Date() } });
  await audit(me, 'DRIVER_LEAVE_CANCELLED', { driver: d.name, from: l.fromDate.toISOString().slice(0, 10), to: l.toDate.toISOString().slice(0, 10) });
  return { ok: true };
}

// ---------- Requests from the driver app ----------

/** Leave requests of this carrier's drivers (waiting by default), with any trips that clash. */
export async function listRequests(carrierId: string, status: string | undefined) {
  const st = ['PENDING', 'APPROVED', 'REJECTED'].includes(status ?? '') ? status! : 'PENDING';
  const rows = await prisma.driverLeave.findMany({
    where: { carrierId, status: st, requestedBy: 'DRIVER', cancelledAt: null },
    orderBy: { fromDate: 'asc' },
    take: 200,
  });
  const drivers = await prisma.driver.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.driverId))] } },
    select: { id: true, name: true },
  });
  const dn = new Map(drivers.map((d) => [d.id, d.name]));
  const slots = st === 'PENDING' ? await occupiedSlots({ carrierId }) : [];
  return {
    leaves: rows.map((r) => {
      const win = { start: num(r.fromDate.toISOString().slice(0, 10)), end: num(r.toDate.toISOString().slice(0, 10)) };
      return {
        ...view(r),
        status: r.status,
        driverId: r.driverId,
        driverName: dn.get(r.driverId) ?? '',
        rejectReason: r.rejectReason,
        clashingTrips: slots.filter((s) => s.driverId === r.driverId && overlaps(s, win)).map((s) => s.number),
      };
    }),
  };
}

/** Owner or traffic manager approve or reject a driver's leave request. Approving over assigned trips needs `force`. */
export async function decideRequest(
  carrierId: string,
  me: string,
  leaveId: string,
  approve: boolean,
  reason: string | null,
  force: boolean,
) {
  if (!approve && !reason) throw badRequest('Say why, so the driver knows.', { reason: 'Say why you are rejecting it.' });
  const l = await prisma.driverLeave.findFirst({ where: { id: leaveId, carrierId, requestedBy: 'DRIVER' } });
  if (!l) throw notFound('That leave request no longer exists.');
  const d = await loadDriver(l.driverId, carrierId);
  if (approve) {
    const win = { start: num(l.fromDate.toISOString().slice(0, 10)), end: num(l.toDate.toISOString().slice(0, 10)) };
    const trips = (await occupiedSlots({ carrierId, driverId: d.id })).filter((s) => overlaps(s, win));
    if (trips.length && !force)
      throw new HttpError(
        409,
        'DRIVER_HAS_TRIPS',
        `${d.name} is assigned to ${trips.map((t) => t.number).join(', ')} in those days. Change the driver on the shipment, or approve anyway.`,
        { trips: trips.map((t) => t.number).join(', ') },
      );
  }
  const done = await prisma.driverLeave.updateMany({
    where: { id: l.id, status: 'PENDING', cancelledAt: null },
    data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: me, decidedAt: new Date(), rejectReason: approve ? null : reason },
  });
  if (!done.count) throw new HttpError(409, 'DECIDED', 'This request has already been decided or withdrawn. Refresh to see the latest.');
  await audit(me, approve ? 'DRIVER_LEAVE_APPROVED' : 'DRIVER_LEAVE_REJECTED', { driver: d.name, from: l.fromDate.toISOString().slice(0, 10), to: l.toDate.toISOString().slice(0, 10) }, { reason: reason ?? undefined });
  await notifyDriver(d.id, {
    kind: NOTICE.DRIVER_LEAVE_DECIDED,
    title: shortTitle(`Your leave ${leaveRange(l.fromDate, l.toDate)} was ${approve ? 'approved' : 'rejected'}`),
    body: approve ? undefined : (reason ?? undefined),
  });
  return { id: l.id, status: approve ? 'APPROVED' : 'REJECTED' };
}
