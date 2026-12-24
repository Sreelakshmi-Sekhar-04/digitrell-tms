import { prisma } from '../../lib/prisma';
import { IST_OFFSET_MS } from '../../constants/time.constants';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import type { DriverCtx } from './driver.service';

/**
 * What the driver earns: the trip allowance on each delivered trip, grouped by the India month of delivery.
 * "Paid" = the trip's account is SETTLED; the rest is pending. Cancelled trips earn nothing.
 * Only this driver's own trips and accounts are read (driverId comes from the login, never the request).
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Start of a day in India time as a UTC instant. */
const istStart = (iso: string) => new Date(new Date(`${iso}T00:00:00.000Z`).getTime() - IST_OFFSET_MS);

/** This driver's delivered trips in a window, from their own accounts (the account is keyed by the driver who delivered). */
async function delivered(d: DriverCtx, from: Date, toExclusive: Date) {
  const rows = await prisma.driverSettlement.findMany({
    where: {
      driverId: d.driverId,
      carrierId: d.carrierId,
      allowanceFixedAt: { not: null },
      trip: { status: { not: 'CANCELLED' }, deliveredAt: { gte: from, lt: toExclusive } },
    },
    include: {
      trip: {
        select: {
          id: true,
          number: true,
          deliveredAt: true,
          pickupDate: true,
          pickupAddress: { select: { city: true } },
          dropAddress: { select: { city: true } },
        },
      },
    },
  });
  rows.sort((x, y) => (y.trip.deliveredAt?.getTime() ?? 0) - (x.trip.deliveredAt?.getTime() ?? 0));
  return rows.map((s) => ({
    tripId: s.trip.id,
    number: s.trip.number,
    pickupCity: s.trip.pickupAddress?.city ?? null,
    dropCity: s.trip.dropAddress?.city ?? null,
    pickupDate: isoDate(s.trip.pickupDate),
    deliveredAt: s.trip.deliveredAt,
    allowance: toNumber(s.allowance) ?? 0,
    advances: toNumber(s.advanceTotal) ?? 0,
    approvedExpenses: toNumber(s.expenseTotal) ?? 0,
    balance: toNumber(s.balance) ?? 0,
    paid: s.status === 'SETTLED',
  }));
}

export async function earnings(d: DriverCtx, month: string) {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const trips = await delivered(d, istStart(`${month}-01`), istStart(`${next}-01`));
  const earned = round2(trips.reduce((a, t) => a + t.allowance, 0));
  const paid = round2(trips.filter((t) => t.paid).reduce((a, t) => a + t.allowance, 0));
  const pendingExpenses = await prisma.driverExpense.aggregate({
    where: { driverId: d.driverId, carrierId: d.carrierId, status: 'PENDING' },
    _sum: { amount: true },
    _count: true,
  });
  return {
    month,
    totals: { earned, paid, pending: round2(earned - paid), trips: trips.length },
    awaitingApproval: { count: pendingExpenses._count, amount: toNumber(pendingExpenses._sum.amount) ?? 0 },
    trips,
  };
}

/** Every account of this driver: open ones first, then settled, newest first. */
export async function settlements(d: DriverCtx) {
  const rows = await prisma.driverSettlement.findMany({
    where: { driverId: d.driverId, carrierId: d.carrierId },
    include: { trip: { select: { number: true, deliveredAt: true, pickupAddress: { select: { city: true } }, dropAddress: { select: { city: true } } } } },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const list = rows.map((s) => ({
    id: s.id,
    tripId: s.tripId,
    number: s.trip.number,
    route: `${s.trip.pickupAddress?.city ?? '?'} → ${s.trip.dropAddress?.city ?? '?'}`,
    deliveredAt: s.trip.deliveredAt,
    status: s.status,
    allowance: toNumber(s.allowance) ?? 0,
    advances: toNumber(s.advanceTotal) ?? 0,
    approvedExpenses: toNumber(s.expenseTotal) ?? 0,
    balance: toNumber(s.balance) ?? 0,
    direction: s.direction,
    settledAt: s.settledAt,
    paidBy: s.status === 'SETTLED' ? s.balanceMode : null,
  }));
  list.sort((a, b) => Number(a.status === 'SETTLED') - Number(b.status === 'SETTLED'));
  return { settlements: list };
}

/** Delivered trips in a day range with the pay on each and totals. */
export async function history(d: DriverCtx, from: string, to: string) {
  const end = new Date(istStart(to).getTime() + 86_400_000);
  const trips = await delivered(d, istStart(from), end);
  return {
    from,
    to,
    totals: { trips: trips.length, allowance: round2(trips.reduce((a, t) => a + t.allowance, 0)) },
    trips: trips.map((t) => ({
      tripId: t.tripId,
      number: t.number,
      pickupCity: t.pickupCity,
      dropCity: t.dropCity,
      pickupDate: t.pickupDate,
      deliveredAt: t.deliveredAt,
      allowance: t.allowance,
      paid: t.paid,
    })),
  };
}
