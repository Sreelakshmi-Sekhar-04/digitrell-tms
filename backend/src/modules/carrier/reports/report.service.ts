import { prisma } from '../../../lib/prisma';
import { DAY_MS, IST_OFFSET_MS } from '../../../constants/time.constants';
import { istNow } from '../../../utils/date.utils';
import { toNumber } from '../../../utils/number.utils';
import { avg, pct } from '../../insights/insight.utils';
import { activeRateCards, pickRate } from '../loads/load.service';
import { getCarrierPolicy } from '../setup/policy.service';

/**
 * Carrier Reports (carrier spec §3). Every query is scoped to the signed-in carrier's own trips, invoices and rate
 * cards; shipper budgets, other carriers' quotes and scores are never selected. All figures are fixed rules:
 * a figure with no data is null ("not known"), never an estimate.
 */

export const REPORT_PERIODS = ['month', 'last-month', 'quarter'] as const;
export type ReportPeriod = (typeof REPORT_PERIODS)[number];

/** Days after an accepted POD from which an unbilled trip is pointed out. */
const UNBILLED_LATE_DAYS = 3;

/** Calendar month or quarter in India, as UTC instants. The running period ends now. */
export function reportPeriod(key: ReportPeriod) {
  const now = istNow();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const first = (month: number) => new Date(Date.UTC(y, month, 1) - IST_OFFSET_MS);
  const name = (d: Date, opts: Intl.DateTimeFormatOptions) =>
    new Date(d.getTime() + IST_OFFSET_MS).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });
  const running = new Date(Date.now() + DAY_MS);
  if (key === 'quarter') {
    const start = m - (m % 3);
    const label = `${name(first(start), { month: 'long' })} to ${name(first(start + 2), { month: 'long', year: 'numeric' })}`;
    return { key, from: first(start), to: running, label };
  }
  const from = first(key === 'last-month' ? m - 1 : m);
  const to = key === 'last-month' ? first(m) : running;
  return { key, from, to, label: name(from, { month: 'long', year: 'numeric' }) };
}

const money = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
const known = (xs: (number | null)[]) => xs.filter((x): x is number => x != null);

const tripFields = {
  id: true,
  shipperId: true,
  status: true,
  truckType: true,
  pickupDate: true,
  awardedAmount: true,
  awardedAt: true,
  deliveredAt: true,
  promisedEta: true,
  podAcceptedAt: true,
  shipper: { select: { name: true } },
  lane: { select: { origin: true, destination: true } },
  pickupAddress: { select: { city: true } },
  dropAddress: { select: { city: true } },
} as const;

/** `moneyOnly`: the accounts role sees money figures, not delivery performance (plan §2). */
export async function carrierReport(carrierId: string, key: ReportPeriod, moneyOnly: boolean) {
  const { from, to, label } = reportPeriod(key);
  const inPeriod = { gte: from, lt: to };
  const own = { carrierId, status: { not: 'CANCELLED' as const } };
  const ownInvoice = { carrierId, trip: { carrierId } };
  const invoiceFields = {
    total: true,
    dueDate: true,
    createdAt: true,
    paidAt: true,
    trip: { select: { id: true, shipperId: true, shipper: { select: { name: true } } } },
  } as const;

  const [won, delivered, pendingBill, billed, open, paid, cards, policy] = await Promise.all([
    prisma.trip.findMany({ where: { ...own, awardedAt: inPeriod }, select: tripFields }),
    prisma.trip.findMany({ where: { ...own, deliveredAt: inPeriod }, select: tripFields }),
    prisma.trip.findMany({ where: { carrierId, status: 'POD_RECEIVED' }, select: tripFields }),
    prisma.invoice.findMany({
      where: { ...ownInvoice, status: { not: 'REPLACED' }, createdAt: inPeriod },
      select: invoiceFields,
    }),
    // A queried invoice has to be sent again first, so it is not counted as overdue.
    prisma.invoice.findMany({
      where: { ...ownInvoice, status: { in: ['RECEIVED', 'APPROVED'] }, dueDate: { lt: new Date() } },
      select: invoiceFields,
    }),
    prisma.invoice.findMany({ where: { ...ownInvoice, status: 'PAID', paidAt: inPeriod }, select: invoiceFields }),
    activeRateCards(carrierId),
    getCarrierPolicy(carrierId),
  ]);

  // Margin = (freight - estimated trip cost) / freight, the cost from the carrier's own rate card.
  const marginOf = (t: (typeof won)[number]) => {
    const card = pickRate(cards, t, t.pickupAddress?.city ?? null, t.dropAddress?.city ?? null);
    const cost = card ? toNumber(card.tripCost) : null;
    const amount = toNumber(t.awardedAmount);
    return cost != null && amount ? ((amount - cost) / amount) * 100 : null;
  };

  const lanes = new Map<string, (number | null)[]>();
  for (const t of won) {
    const lane = `${t.pickupAddress?.city ?? t.lane?.origin ?? 'Not known'} → ${t.dropAddress?.city ?? t.lane?.destination ?? 'Not known'}`;
    lanes.set(lane, [...(lanes.get(lane) ?? []), marginOf(t)]);
  }

  interface Shipper {
    shipper: string;
    shipments: number;
    delivered: (typeof delivered)[number][];
    payDays: number[];
  }
  const shippers = new Map<string, Shipper>();
  const rowOf = (id: string, name: string) => {
    let row = shippers.get(id);
    if (!row) shippers.set(id, (row = { shipper: name, shipments: 0, delivered: [], payDays: [] }));
    return row;
  };
  for (const t of won) rowOf(t.shipperId, t.shipper.name).shipments += 1;
  for (const t of delivered) rowOf(t.shipperId, t.shipper.name).delivered.push(t);
  for (const i of paid)
    rowOf(i.trip.shipperId, i.trip.shipper.name).payDays.push((i.paidAt!.getTime() - i.createdAt.getTime()) / DAY_MS);

  const margins = known(won.map(marginOf));
  const lateBefore = Date.now() - UNBILLED_LATE_DAYS * DAY_MS;

  return {
    period: { key, label },
    moneyOnly,
    kpis: {
      billed: {
        amount: money(billed.map((i) => toNumber(i.total)!)),
        trips: new Set(billed.map((i) => i.trip.id)).size,
      },
      margin: {
        pct: avg(margins),
        trips: margins.length,
        unknown: won.length - margins.length,
        floorPct: toNumber(policy.marginFloorPct),
      },
      unbilled: {
        amount: money(pendingBill.map((t) => toNumber(t.awardedAmount) ?? 0)),
        trips: pendingBill.length,
        late: pendingBill.filter((t) => t.podAcceptedAt && t.podAcceptedAt.getTime() < lateBefore).length,
        lateAfterDays: UNBILLED_LATE_DAYS,
      },
      overdue: {
        amount: money(open.map((i) => toNumber(i.total)!)),
        invoices: open.length,
        shippers: new Set(open.map((i) => i.trip.shipperId)).size,
      },
    },
    lanes: [...lanes]
      .map(([lane, xs]) => ({
        lane,
        trips: xs.length,
        marginPct: avg(known(xs)),
        unknown: xs.length - known(xs).length,
      }))
      .sort((a, b) => (b.marginPct ?? -Infinity) - (a.marginPct ?? -Infinity) || a.lane.localeCompare(b.lane)),
    shippers: [...shippers.values()]
      .sort((a, b) => b.shipments - a.shipments || a.shipper.localeCompare(b.shipper))
      .map((s) => {
        const timed = s.delivered.filter((t) => t.promisedEta);
        const money = { shipper: s.shipper, shipments: s.shipments, paysInDays: avg(s.payDays) };
        if (moneyOnly) return money;
        return {
          ...money,
          onTimePct: pct(timed.filter((t) => t.deliveredAt! <= t.promisedEta!).length, timed.length),
          avgPodDays: avg(
            known(
              s.delivered.map((t) =>
                t.podAcceptedAt ? (t.podAcceptedAt.getTime() - t.deliveredAt!.getTime()) / DAY_MS : null,
              ),
            ),
          ),
        };
      }),
  };
}

export type CarrierReport = Awaited<ReturnType<typeof carrierReport>>;


export function reportRows(r: CarrierReport) {
  const nk = (v: number | null | undefined) => v ?? 'not known';
  const { billed, margin, unbilled, overdue } = r.kpis;
  const rows: (string | number)[][] = [
    ['Carrier report', r.period.label],
    [],
    ['Figure', 'Value', 'Note'],
    ['Freight billed (INR)', billed.amount, `${billed.trips} shipments`],
    ['Average margin (%)', nk(margin.pct), `${margin.trips} shipments; ${margin.unknown} left out, cost not known`],
    ['Unbilled after POD (INR, today)', unbilled.amount, `${unbilled.trips} shipments`],
    ['Overdue receivables (INR, today)', overdue.amount, `${overdue.invoices} invoices`],
    [],
    ['Lane', 'Shipments', 'Average margin (%)', 'Left out (cost not known)'],
    ...r.lanes.map((l) => [l.lane, l.trips, nk(l.marginPct), l.unknown]),
    [],
    ['Shipper', 'Shipments', ...(r.moneyOnly ? [] : ['On time (%)', 'POD days']), 'Pays in (days)'],
    ...r.shippers.map((s) => [
      s.shipper,
      s.shipments,
      ...('onTimePct' in s ? [nk(s.onTimePct), nk(s.avgPodDays)] : []),
      nk(s.paysInDays),
    ]),
  ];
  return rows;
}
