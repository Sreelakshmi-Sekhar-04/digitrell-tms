import { prisma } from '../../lib/prisma';
import { badRequest } from '../../errors/http-error';
import { dayNum, occupiedSlots } from '../carrier/fleet/occupancy';
import type { DriverCtx } from './driver.service';
import { leaveView } from './driver.mapper';

/**
 * The driver's own month calendar: the days each of their trips holds them (same rule as the carrier's availability
 * grid: pickup day until the expected arrival, or through today if on the road and late, pickup to delivery once delivered) and
 * their pending or approved leave. Own driverId only; no money, no other drivers.
 */
const DAY = 86_400_000;
const DONE = ['DELIVERED', 'POD_RECEIVED', 'INVOICED', 'CLOSED'];
const iso = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);

export async function calendar(d: DriverCtx, month: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m || +m[2] < 1 || +m[2] > 12) throw badRequest('Choose a month like 2026-12.', { month: 'Choose a month like 2026-12.' });
  const first = Math.floor(Date.UTC(+m[1], +m[2] - 1, 1) / DAY);
  const last = Math.floor(Date.UTC(+m[1], +m[2], 0) / DAY);

  const slots = (await occupiedSlots({ carrierId: d.carrierId, driverId: d.driverId })).filter(
    (s) => s.start <= last && s.end >= first,
  );
  const finished = await prisma.trip.findMany({
    where: { carrierId: d.carrierId, driverId: d.driverId, status: { in: DONE as never[] }, deliveredAt: { not: null } },
    select: {
      id: true, number: true, pickupDate: true, reportingAt: true, deliveredAt: true,
      pickupAddress: { select: { city: true } }, dropAddress: { select: { city: true } },
    },
  });
  const trips = [
    ...slots.map((s) => ({ id: s.tripId, number: s.number, route: s.route, from: iso(s.start), to: iso(s.end), delivered: false, late: s.late })),
    ...finished.flatMap((t) => {
      const end = dayNum(t.deliveredAt!);
      const start = Math.min(end, dayNum(t.pickupDate ?? t.reportingAt ?? t.deliveredAt!));
      if (start > last || end < first) return [];
      return [{ id: t.id, number: t.number, route: `${t.pickupAddress?.city ?? ''} → ${t.dropAddress?.city ?? ''}`, from: iso(start), to: iso(end), delivered: true, late: false }];
    }),
  ];

  const rows = await prisma.driverLeave.findMany({
    where: {
      carrierId: d.carrierId,
      driverId: d.driverId,
      cancelledAt: null,
      status: { in: ['PENDING', 'APPROVED'] },
      fromDate: { lte: new Date(last * DAY) },
      toDate: { gte: new Date(first * DAY) },
    },
    orderBy: { fromDate: 'asc' },
  });
  return { month, trips, leaves: rows.map(leaveView) };
}
