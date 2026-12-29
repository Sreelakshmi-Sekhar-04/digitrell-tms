/**
 * Additive history for the AI insights page. Inserts ~12 months of shipments for ONE existing shipper
 * company so the charts and insights have something to show.
 *
 *   npm run demo:insights -- --company "Sunrise Foods Pvt Ltd"
 *   npm run demo:insights -- --company "..." --dry-run
 *
 * Safe by design: this file only ever creates rows. It never calls delete, update, upsert, truncate or
 * reset, and it never runs seed.ts or seed-demo.ts. Existing rows (company, carriers, addresses, users,
 * rate cards) are only read and reused. New master rows (lanes, lane carriers, rate cards for carriers
 * that have none) are created only where missing.
 *
 * Every inserted row can be found again: trips have reference "DEMO-INS-YYYYMM-NN" and notes
 * "demo-insights", audit rows carry data.demo = "demo-insights", rate cards carry the same note,
 * invoice numbers start "DEMO/", document numbers start "DEMO-". Re-running skips every month that
 * already has demo trips, so it is idempotent (a missing month is topped up).
 */
import 'dotenv/config';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../src/lib/prisma';
import { IST_OFFSET_MS } from '../../src/constants/time.constants';
import { expiringSoon, validity } from '../../src/modules/masters/rate-card.utils';

const TAG = 'demo-insights';
const H = 3600_000;
const DAY = 24 * H;
const MIN = 60_000;
const NOW = Date.now();

// ---------- helpers ----------
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rng = () => number;
const between = (r: Rng, a: number, b: number) => a + r() * (b - a);
const pick = <T>(r: Rng, xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
const roundTo = (x: number, step: number) => Math.round(x / step) * step;
const at = (ms: number) => new Date(Math.round(ms / MIN) * MIN);
/** Instant of IST wall-clock time on a UTC-calendar day. */
const ist = (y: number, m: number, d: number, hours: number) => Date.UTC(y, m, d) - IST_OFFSET_MS + hours * H;
const istDateOnly = (ms: number) => {
  const d = new Date(ms + IST_OFFSET_MS);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};
function weighted<T>(r: Rng, items: { v: T; w: number }[]): T {
  let x = r() * items.reduce((s, i) => s + i.w, 0);
  for (const i of items) if ((x -= i.w) <= 0) return i.v;
  return items[items.length - 1]!.v;
}
function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

// ---------- scenario data ----------
interface LaneDef {
  origin: string;
  destination: string;
  truckType: string; // a name from the TruckType master (prisma/master-data.ts)
  pickupCity: string;
  dropCity: string;
  base: number; // typical freight, rupees
  hours: number; // typical transit hours
  budget: number; // per-trip budget
  weight: number; // share of trips
  cargo: string;
}
// Valid truck types come from the TruckType master data (prisma/master-data.ts).
const LANES: LaneDef[] = [
  { origin: 'Kochi', destination: 'Bengaluru', truckType: '19ft', pickupCity: 'Kochi', dropCity: 'Bengaluru', base: 39000, hours: 36, budget: 30000, weight: 0.32, cargo: 'Steel coils' },
  { origin: 'Chennai', destination: 'Bengaluru', truckType: '19ft', pickupCity: 'Chennai', dropCity: 'Bengaluru', base: 21000, hours: 14, budget: 21000, weight: 0.2, cargo: 'Packed foods' },
  { origin: 'Pune', destination: 'Hyderabad', truckType: '32ft MXL', pickupCity: 'Pune', dropCity: 'Hyderabad', base: 58000, hours: 30, budget: 58000, weight: 0.2, cargo: 'Cooking oil' },
  { origin: 'Bengaluru', destination: 'Hyderabad', truckType: '22ft container', pickupCity: 'Bengaluru', dropCity: 'Hyderabad', base: 46000, hours: 24, budget: 46000, weight: 0.14, cargo: 'Biscuits' },
  { origin: 'Pune', destination: 'Bengaluru', truckType: '32ft SXL', pickupCity: 'Pune', dropCity: 'Bengaluru', base: 62000, hours: 36, budget: 62000, weight: 0.14, cargo: 'Beverages' },
];
const MONTH_VOLUME = [8, 8, 9, 10, 10, 11, 11, 12, 13, 14, 14]; // Jan..Nov, rising
const MONTH_ON_TIME = [0.91, 0.88, 0.9, 0.87, 0.92, 0.89, 0.86, 0.91, 0.93, 0.88, 0.9];
const DECLINE_REASONS = ['No truck free on that date', 'Rate too low for this lane', 'Driver not available'];
const DRIVERS = ['Ramesh K', 'Suresh P', 'Manoj T', 'Anil V', 'Prakash N', 'Vijay S', 'Mohan R', 'Imran S'];

interface Line {
  lineId: string;
  rate: number;
  from: number | null;
  to: number | null;
}
interface Carrier {
  id: string;
  name: string;
  userId: string;
  abbr: string;
  acceptance: number; // chance of quoting when not the winner
  weight: number;
  // lane index -> contract rate line (existing or new demo card)
  lines: Map<number, Line>;
}

type Final = 'CLOSED' | 'INVOICED' | 'POD_RECEIVED';
interface Spec {
  ref: string;
  createdAt: number;
  lane: number;
  carrier: Carrier;
  contract: boolean;
  late: boolean;
  kind: 'DONE' | 'POD_PENDING' | 'DELAYED' | 'AT_RISK' | 'ON_TRACK' | 'AWARDED' | 'TRUCK_CONFIRMED';
  final?: Final;
  invoiceState?: 'RECEIVED' | 'APPROVED' | 'PAID';
  discrepancy?: boolean;
  pickupLate?: boolean;
  promisedTarget?: number; // for active trips
  lastUpdateAgoH?: number;
}

// ---------- main ----------
async function main() {
  const dry = process.argv.includes('--dry-run');
  const wanted = arg('--company');
  const shippers = await prisma.company.findMany({ where: { type: 'SHIPPER' }, orderBy: { createdAt: 'asc' } });
  let company = wanted
    ? shippers.find((c) => c.name.toLowerCase() === wanted.toLowerCase()) ??
      (shippers.filter((c) => c.name.toLowerCase().includes(wanted.toLowerCase())).length === 1
        ? shippers.find((c) => c.name.toLowerCase().includes(wanted.toLowerCase()))
        : undefined)
    : shippers.length === 1
      ? shippers[0]
      : undefined;
  if (!company) {
    console.error(
      wanted
        ? `No single shipper company matches "${wanted}".`
        : `There are ${shippers.length} shipper companies; pass --company "<name>".`,
    );
    console.error('Shipper companies: ' + shippers.map((s) => `"${s.name}"`).join(', '));
    process.exit(1);
  }
  const shipperId = company.id;
  console.log(`Target shipper company: "${company.name}" (${shipperId})${dry ? '  [dry run, nothing is written]' : ''}`);

  // ----- before counts of everything this script (or the app) could affect -----
  const TABLES = [
    'company', 'user', 'shipperCarrier', 'address', 'lane', 'laneCarrier', 'rateCard', 'rateCardLine',
    'trip', 'tripMaterial', 'quote', 'document', 'invoice', 'approval', 'auditLog', 'claim', 'tripException',
    'notification', 'insightRecord',
  ] as const;
  const count = async () => {
    const out: Record<string, number> = {};
    for (const t of TABLES) out[t] = await (prisma as any)[t].count();
    return out;
  };
  const before = await count();

  // ----- reuse existing masters -----
  const users = await prisma.user.findMany({ where: { companyId: shipperId, isActive: true }, orderBy: { createdAt: 'asc' } });
  if (!users.length) throw new Error('The company has no active users.');
  const byRole = (role: string) => users.find((u) => u.role === role) ?? users[0]!;
  const creator = byRole('BOOKING_EXECUTIVE');
  const head = byRole('LOGISTICS_HEAD');
  const approver = byRole('APPROVER');

  const links = await prisma.shipperCarrier.findMany({ where: { shipperId, isActive: true }, include: { carrier: true } });
  if (links.length < 2) throw new Error('Need at least 2 active carriers in the carrier list.');
  const addresses = await prisma.address.findMany({ where: { companyId: shipperId, isActive: true } });
  const addrFor = (city: string, kinds: string[]) => addresses.find((a) => a.city === city && kinds.includes(a.kind));

  // Lanes: reuse, or create the missing ones (only possible when the addresses exist).
  const laneIds: string[] = [];
  const usableLanes: number[] = [];
  const newLanes: string[] = [];
  const existingLanes = await prisma.lane.findMany({ where: { shipperId } });
  for (const [i, l] of LANES.entries()) {
    if (!addrFor(l.pickupCity, ['PICKUP', 'BOTH']) || !addrFor(l.dropCity, ['DROP', 'BOTH'])) {
      console.log(`  skipping lane ${l.origin} -> ${l.destination}: no matching pickup or drop address`);
      laneIds.push('');
      continue;
    }
    let lane = existingLanes.find((x) => x.origin === l.origin && x.destination === l.destination && x.truckType === l.truckType);
    if (!lane && !dry) {
      lane = await prisma.lane.create({ data: { shipperId, origin: l.origin, destination: l.destination, truckType: l.truckType } });
      newLanes.push(`${l.origin} -> ${l.destination} (${l.truckType})`);
    }
    laneIds.push(lane?.id ?? 'dry');
    usableLanes.push(i);
  }
  if (usableLanes.length < 3) throw new Error('Fewer than 3 lanes are possible with the existing addresses.');
  if (!dry) {
    await prisma.laneCarrier.createMany({
      data: links.flatMap((k) => usableLanes.map((i) => ({ laneId: laneIds[i]!, carrierId: k.carrierId }))),
      skipDuplicates: true,
    });
  }

  // Rate cards: reuse theirs; add a demo card only for carriers that have none (cards are unique per carrier).
  const cards = await prisma.rateCard.findMany({ where: { shipperId }, include: { lines: true } });
  const expiringExists = cards.some(expiringSoon);
  const newCards: string[] = [];
  const carriers: Carrier[] = [];
  const acceptance = [0.9, 0.85, 0.8, 0.82, 0.78];
  const weights = [0.28, 0.27, 0.27, 0.18, 0.18];
  let needExpiring = !expiringExists;
  for (const [n, k] of links.entries()) {
    const owner = await prisma.user.findFirst({ where: { companyId: k.carrierId, isActive: true }, orderBy: { createdAt: 'asc' } });
    if (!owner) continue;
    let card = cards.find((c) => c.carrierId === k.carrierId);
    const demoRate = (i: number) => roundTo(LANES[i]!.base * (1.02 - (n % 3) * 0.02), 500);
    if (!card && !dry) {
      const expiring = needExpiring;
      needExpiring = false;
      card = await prisma.rateCard.create({
        data: {
          shipperId,
          carrierId: k.carrierId,
          validFrom: new Date(Date.UTC(2026, 0, 1)),
          validTo: expiring ? istDateOnly(NOW + 18 * DAY) : new Date(Date.UTC(2027, 5, 30)),
          notes: TAG,
          lines: {
            create: usableLanes.map((i) => ({
              origin: LANES[i]!.origin,
              destination: LANES[i]!.destination,
              truckType: LANES[i]!.truckType,
              rate: demoRate(i),
              detentionPerDay: 1500,
              freeHours: 4,
              transitDays: Math.ceil(LANES[i]!.hours / 24),
            })),
          },
        },
        include: { lines: true },
      });
      newCards.push(`${k.carrier.name}${expiring ? ' (ends in 18 days)' : ''}`);
    }
    const lines = new Map<number, Line>();
    for (const i of usableLanes) {
      const ln = card?.lines.find((x) => x.origin === LANES[i]!.origin && x.destination === LANES[i]!.destination && x.truckType === LANES[i]!.truckType);
      if (ln && card && validity(card) !== 'EXPIRED')
        lines.set(i, {
          lineId: ln.id,
          rate: Number(ln.rate),
          from: card.validFrom ? card.validFrom.getTime() : null,
          to: card.validTo ? card.validTo.getTime() + DAY : null,
        });
    }
    carriers.push({
      id: k.carrierId,
      name: k.carrier.name,
      userId: owner.id,
      abbr: k.carrier.name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase(),
      acceptance: acceptance[n % acceptance.length]!,
      weight: weights[n % weights.length]!,
      lines,
    });
  }
  // Roles in the story: Seashore drops on time recently; the lowest-acceptance carrier is the last one.
  const slipping = carriers.find((c) => /seashore/i.test(c.name)) ?? carriers[0]!;
  const picky = carriers.find((c) => /nest/i.test(c.name)) ?? carriers.find((c) => c !== slipping)!;
  picky.acceptance = 0.2;
  picky.weight = 0.12;

  // ----- plan trips, month by month -----
  const nowD = new Date(NOW + IST_OFFSET_MS);
  const y0 = nowD.getUTCFullYear();
  const m0 = nowD.getUTCMonth();
  const existingRefs = new Set(
    (await prisma.trip.findMany({ where: { shipperId, reference: { startsWith: 'DEMO-INS-' } }, select: { reference: true } })).map(
      (t) => t.reference!.slice(9, 15),
    ),
  );
  const laneWeights = usableLanes.map((i) => ({ v: i, w: LANES[i]!.weight }));
  const plans: { key: string; specs: Spec[] }[] = [];

  const chooseCarrier = (r: Rng, lane: number, createdAt: number) => {
    const eligible = (c: Carrier) => {
      const l = c.lines.get(lane);
      return !!l && (l.from == null || createdAt >= l.from) && (l.to == null || createdAt < l.to);
    };
    const contract = r() < 0.5 && carriers.some(eligible);
    const pool = contract ? carriers.filter(eligible) : carriers;
    return { contract, carrier: weighted(r, pool.map((c) => ({ v: c, w: c.weight }))) };
  };

  for (let back = 11; back >= 0; back--) {
    const mi = m0 - back;
    const y = y0 + Math.floor(mi / 12);
    const m = ((mi % 12) + 12) % 12;
    const key = `${y}${String(m + 1).padStart(2, '0')}`;
    if (existingRefs.has(key)) continue;
    const r = rng(Number(key) * 7919);
    const specs: Spec[] = [];
    if (back > 0) {
      const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      const volume = MONTH_VOLUME[11 - back]!;
      const forced = back === 1 ? 3 : 0; // late-previous-month deliveries so "previous window" has data
      const lateCount = Math.round(volume * (1 - MONTH_ON_TIME[11 - back]!));
      const lateIdx = new Set<number>();
      while (lateIdx.size < lateCount) lateIdx.add(Math.floor(r() * (volume - forced)));
      for (let k = 0; k < volume; k++) {
        const isForced = k >= volume - forced;
        const day = isForced ? lastDay - 6 + (k - (volume - forced)) : 1 + Math.floor(r() * (lastDay - 5));
        const createdAt = ist(y, m, day, between(r, 9, 17));
        const lane = weighted(r, laneWeights);
        let { contract, carrier } = chooseCarrier(r, lane, createdAt);
        if (isForced && k !== volume - 1) {
          carrier = slipping;
          contract = slipping.lines.has(lane) && (slipping.lines.get(lane)!.from ?? 0) <= createdAt;
        }
        specs.push({
          ref: '',
          createdAt,
          lane,
          carrier,
          contract,
          // Seashore starts slipping a little in the last three months.
          late: isForced ? false : lateIdx.has(k) || (carrier === slipping && back <= 2 && r() < 0.18),
          pickupLate: r() < 0.12,
          kind: 'DONE',
        });
      }
      specs.sort((a, b) => a.createdAt - b.createdAt);
    } else {
      // This month: a fixed story relative to now.
      const monthStart = ist(y, m, 1, 0);
      const ago = (days: number, h = 0) => Math.max(monthStart + 2 * H, NOW - days * DAY - h * H);
      const ds = (...a: [Carrier, number?][]) => a;
      const doneCarriers = ds([slipping], [slipping], [slipping], [slipping], [carriers[0]!], [carriers[1]!], [carriers[2]!], [carriers[3] ?? carriers[0]!]);
      doneCarriers.forEach(([c], k) => {
        const lane = weighted(r, laneWeights);
        const createdAt = ago(7.1 - k * 0.22);
        const pick = c.lines.has(lane) && r() < 0.7;
        specs.push({
          ref: '', createdAt, lane, carrier: c, contract: pick,
          late: c === slipping && k === 3, // one Seashore delivery late
          kind: 'DONE',
          pickupLate: false,
        });
      });
      const finals: [Final, 'RECEIVED' | 'APPROVED' | 'PAID' | undefined][] = [
        ['INVOICED', 'RECEIVED'], ['INVOICED', 'RECEIVED'], ['CLOSED', 'PAID'], ['CLOSED', 'PAID'],
        ['INVOICED', 'APPROVED'], ['INVOICED', 'APPROVED'], ['POD_RECEIVED', undefined], ['POD_RECEIVED', undefined],
      ];
      specs.forEach((s, k) => { s.final = finals[k]![0]; s.invoiceState = finals[k]![1]; });
      specs[0]!.discrepancy = true;
      // Three delivered trips whose POD still waits for review (oldest about 4-5 days).
      [[0, 6.9], [1, 6.5], [2, 6.1]].forEach(([ci, createdDays]) => {
        const lane = weighted(r, laneWeights);
        specs.push({
          ref: '', createdAt: ago(createdDays!), lane, carrier: carriers[ci! % carriers.length]!, contract: false,
          late: false, kind: 'POD_PENDING',
        });
      });
      const inTransit: [Spec['kind'], number, number, number][] = [
        ['DELAYED', 1, 9, 2], ['DELAYED', 1, 26, 1.5], ['AT_RISK', 0, -4, 3], ['ON_TRACK', 2, -22, 1],
      ];
      for (const [kind, lane, lateH, upd] of inTransit) {
        const li = usableLanes.includes(lane) ? lane : usableLanes[0]!;
        specs.push({
          ref: '', createdAt: NOW - 4 * DAY, lane: li, carrier: carriers[(specs.length + 1) % carriers.length]!,
          contract: false, late: lateH > 0, kind, promisedTarget: NOW - lateH * H, lastUpdateAgoH: upd,
        });
      }
      specs.push(
        { ref: '', createdAt: NOW - 11 * H, lane: usableLanes[1] ?? usableLanes[0]!, carrier: carriers[0]!, contract: false, late: false, kind: 'AWARDED' },
        { ref: '', createdAt: NOW - 22 * H, lane: usableLanes[2] ?? usableLanes[0]!, carrier: carriers[1]!, contract: false, late: false, kind: 'TRUCK_CONFIRMED' },
      );
    }
    specs.forEach((s, k) => (s.ref = `DEMO-INS-${key}-${String(k + 1).padStart(2, '0')}`));
    plans.push({ key, specs });
  }

  if (!plans.length) {
    console.log('Demo history already present for all 12 months. Nothing to insert.');
    await prisma.$disconnect();
    return;
  }

  // ----- build and insert -----
  const ins = { trips: 0, quotes: 0, materials: 0, documents: 0, invoices: 0, approvals: 0, audit: 0 };
  let invSeq = (await prisma.invoice.count({ where: { number: { startsWith: 'DEMO/' } } })) + 1;
  let lrSeq = (await prisma.document.count({ where: { number: { startsWith: 'DEMO-LR-' } } })) + 1;

  for (const { key, specs } of plans) {
    for (const s of specs) {
      const r = rng(Number(key) * 31 + Number(s.ref.slice(-2)) * 104729);
      const L = LANES[s.lane]!;
      const tripId = randomUUID();
      const pAddr = addrFor(L.pickupCity, ['PICKUP', 'BOTH'])!;
      const dAddr = addrFor(L.dropCity, ['DROP', 'BOTH'])!;
      const c = s.carrier;
      const line = c.lines.get(s.lane);
      const useContract = s.contract && !!line && (line.from == null || s.createdAt >= line.from) && (line.to == null || s.createdAt < line.to);
      const tag = { demo: TAG };
      const audits: Prisma.AuditLogCreateManyInput[] = [];
      const log = (action: string, t: number, actor: string, data: object = {}, reason: string | null = null) =>
        audits.push({ tripId, actor, action, reason, data: { ...data, ...tag }, createdAt: at(t) });

      // --- procurement timeline (forward from creation) ---
      const created = s.createdAt;
      // Weight: 6 to 17 tonnes (rounded to 100 kg).
      const weightKg = roundTo(between(r, 6000, 17000), 100);
      const winnerAmount = useContract ? line!.rate : roundTo(L.base * between(r, 0.94, 1.1), 500);
      const quotes: Prisma.QuoteCreateManyInput[] = [];
      const mode = useContract ? 'CONTRACT' : 'BROADCAST';
      let awardedAt: number;
      let quoteDeadline: number;
      let quotesClosedAt: number;
      const mkQuote = (cr: Carrier, p: Partial<Prisma.QuoteCreateManyInput>): Prisma.QuoteCreateManyInput => ({
        tripId, carrierId: cr.id, status: 'REQUESTED', createdAt: at(created + 5 * MIN), ...p,
      });
      if (useContract) {
        const eligible = carriers
          .filter((x) => x.lines.has(s.lane) && x !== c && x.lines.get(s.lane)!.rate < winnerAmount)
          .sort((a, b) => a.lines.get(s.lane)!.rate - b.lines.get(s.lane)!.rate)
          .slice(0, 2)
          .filter(() => r() < 0.5);
        let t = created + 5 * MIN;
        let seq = 1;
        for (const o of eligible) {
          const lnx = o.lines.get(s.lane)!;
          const expired = r() > 0.45;
          quotes.push(mkQuote(o, {
            status: expired ? 'EXPIRED' : 'DECLINED', amount: null, sequence: seq++, offeredAt: at(t),
            respondBy: at(t + 2 * H), rateCardLineId: lnx.lineId,
            respondedById: expired ? null : o.userId, declineReason: expired ? null : pick(r, DECLINE_REASONS),
            createdAt: at(t),
          }));
          log('OFFER_SENT', t, head.id, { carrier: o.name });
          t += expired ? 2 * H : between(r, 20, 60) * MIN;
          log(expired ? 'OFFER_EXPIRED' : 'OFFER_DECLINED', t, expired ? 'coordinator' : o.userId, { carrier: o.name });
        }
        const quotedAt = t + between(r, 15, 90) * MIN;
        quotes.push(mkQuote(c, {
          status: 'AWARDED', amount: winnerAmount, isWinner: true, sequence: seq, offeredAt: at(t), respondBy: at(t + 2 * H),
          quotedAt: at(quotedAt), rateCardLineId: line!.lineId, respondedById: c.userId, createdAt: at(t),
        }));
        log('OFFER_SENT', t, head.id, { carrier: c.name });
        log('OFFER_ACCEPTED', quotedAt, c.userId, { carrier: c.name, amount: winnerAmount });
        awardedAt = quotedAt;
        quoteDeadline = t + 2 * H;
        quotesClosedAt = quotedAt;
        log('AWARDED', awardedAt, c.userId, { carrier: c.name, amount: winnerAmount, contract: true });
      } else {
        quoteDeadline = created + 4 * H;
        quotesClosedAt = quoteDeadline;
        log('QUOTES_REQUESTED', created + 10 * MIN, creator.id, { carriers: carriers.map((x) => x.name) });
        for (const o of carriers) {
          if (o === c) {
            const q = created + between(r, 25, 150) * MIN;
            quotes.push(mkQuote(o, { status: 'AWARDED', amount: winnerAmount, isWinner: true, quotedAt: at(q), offeredAt: at(created + 10 * MIN), respondBy: at(quoteDeadline), respondedById: o.userId, transitDays: Math.ceil(L.hours / 24), truckTypeOffered: L.truckType }));
            log('QUOTE_SUBMITTED', q, o.userId, { carrier: o.name, amount: winnerAmount });
            continue;
          }
          const responds = r() < o.acceptance;
          if (responds) {
            const q = created + between(r, 25, 200) * MIN;
            const amt = roundTo(winnerAmount * between(r, 1.02, 1.18), 500);
            quotes.push(mkQuote(o, { status: 'LOST', amount: amt, quotedAt: at(q), offeredAt: at(created + 10 * MIN), respondBy: at(quoteDeadline), respondedById: o.userId, transitDays: Math.ceil(L.hours / 24), truckTypeOffered: L.truckType }));
            log('QUOTE_SUBMITTED', q, o.userId, { carrier: o.name, amount: amt });
          } else if (r() < 0.55) {
            const q = created + between(r, 20, 120) * MIN;
            quotes.push(mkQuote(o, { status: 'DECLINED', offeredAt: at(created + 10 * MIN), respondBy: at(quoteDeadline), respondedById: o.userId, declineReason: pick(r, DECLINE_REASONS) }));
            log('OFFER_DECLINED', q, o.userId, { carrier: o.name });
          } else {
            quotes.push(mkQuote(o, { status: 'EXPIRED', offeredAt: at(created + 10 * MIN), respondBy: at(quoteDeadline) }));
            log('OFFER_EXPIRED', quoteDeadline, 'coordinator', { carrier: o.name });
          }
        }
        awardedAt = quotesClosedAt + between(r, 10, 90) * MIN;
        log('QUOTES_CLOSED', quotesClosedAt, 'coordinator');
        log('AWARDED', awardedAt, head.id, { carrier: c.name, amount: winnerAmount, contract: false });
      }

      // --- execution timeline ---
      const kindActive = ['DELAYED', 'AT_RISK', 'ON_TRACK'].includes(s.kind);
      let truckAt = awardedAt + between(r, 1, 5) * H;
      let reporting: number, reached: number, loaded: number, promised: number, delivered: number | null = null;
      if (s.kind === 'AWARDED') {
        reporting = ist(...(ymd(NOW + DAY) as [number, number, number]), 10);
        reached = loaded = promised = 0;
      } else if (s.kind === 'TRUCK_CONFIRMED') {
        reporting = ist(...(ymd(NOW + DAY) as [number, number, number]), 9);
        reached = loaded = promised = 0;
      } else if (kindActive) {
        promised = s.promisedTarget!;
        loaded = promised - L.hours * 1.06 * H;
        reached = loaded - between(r, 1.5, 3) * H;
        reporting = reached + 20 * MIN;
        // Everything before that in order: award, truck, booking.
        truckAt = reporting - between(r, 6, 10) * H;
        awardedAt = Math.min(awardedAt, truckAt - 2 * H);
      } else {
        const [yy, mm, dd] = ymd(created + DAY);
        reporting = ist(yy, mm, dd, between(r, 10, 14));
        const pickupDelta = s.pickupLate ? between(r, 15, 100) * MIN : -between(r, 10, 45) * MIN;
        reached = reporting + pickupDelta;
        loaded = reached + between(r, 1.5, 3.5) * H;
        promised = loaded + L.hours * 1.06 * H;
        delivered = s.kind === 'POD_PENDING'
          ? loaded + L.hours * between(r, 0.9, 1.05) * H
          : s.late ? promised + between(r, 2, 18) * H : promised - between(r, 0.3, 5) * H;
        if (s.kind === 'POD_PENDING') {
          promised = delivered + between(r, 1, 6) * H; // on time
        }
      }
      const pickupDate = istDateOnly(reporting);

      // --- trip row ---
      const trip: Prisma.TripUncheckedCreateInput = {
        id: tripId,
        shipperId,
        carrierId: c.id,
        laneId: laneIds[s.lane] === 'dry' ? null : laneIds[s.lane]!,
        pickupAddressId: pAddr.id,
        dropAddressId: dAddr.id,
        pickupDate,
        reportingAt: at(reporting),
        material: L.cargo,
        weightKg,
        truckType: L.truckType,
        reference: s.ref,
        notes: TAG,
        budget: L.budget,
        sourcingMode: mode,
        status: 'AWARDED',
        quoteDeadline: at(quoteDeadline),
        quotesClosedAt: at(quotesClosedAt),
        awardedAmount: winnerAmount,
        awardedAt: at(awardedAt),
        awardedById: useContract ? c.userId : head.id,
        createdById: creator.id,
        createdAt: at(created),
        updatedAt: at(created),
      };
      log('BOOKED', created, creator.id, { lane: `${L.origin} → ${L.destination}`, mode, channel: 'web' });
      const documents: Prisma.DocumentCreateManyInput[] = [];
      const approvals: Prisma.ApprovalCreateManyInput[] = [];
      const invoices: Prisma.InvoiceCreateManyInput[] = [];
      const goodsInvoices: Prisma.GoodsInvoiceUncheckedCreateInput[] = [];
      const ewayBills: Prisma.EwayBillUncheckedCreateInput[] = [];
      const truckNo = `${pick(r, ['KA', 'TN', 'KL', 'MH', 'TS'])} ${String(10 + Math.floor(r() * 80))} DM ${1000 + Math.floor(r() * 8999)}`;
      const driver = pick(r, DRIVERS);
      const driverPhone = `+91900000${String(1000 + Math.floor(r() * 8999))}`;
      const assign = () => {
        trip.truckNumber = truckNo;
        trip.driverName = driver;
        trip.driverPhone = driverPhone;
        trip.pickupEta = at(reporting - 30 * MIN);
        trip.status = 'TRUCK_CONFIRMED';
        log('TRUCK_CONFIRMED', truckAt, c.userId, { truck: truckNo });
        const lr = `DEMO-LR-${String(lrSeq++).padStart(5, '0')}`;
        documents.push({ tripId, kind: 'LR', number: lr, issuedById: c.userId, createdAt: at(truckAt + 20 * MIN) });
        const invId = `${tripId}-inv`;
        goodsInvoices.push({
          id: invId,
          tripId,
          number: `DEMO-INV-${lr.slice(-5)}`,
          numberKey: `demo-inv-${lr.slice(-5)}`.toLowerCase(),
          date: at(truckAt),
          value: 60000 + Math.floor(r() * 90000),
        });
        const genAt = truckAt + 25 * MIN;
        const until = genAt + 3 * 24 * H;
        ewayBills.push({
          tripId,
          carrierId: c.id,
          invoiceId: invId,
          number: `9100${String(10000000 + Math.floor(r() * 89999999))}`,
          status: until < NOW ? 'EXPIRED' : 'ACTIVE',
          source: 'GENERATED',
          provider: 'mock',
          generatedAt: at(genAt),
          validUntil: at(until),
          vehicleNo: truckNo.replace(/\s+/g, ''),
          generatedById: c.userId,
          createdAt: at(genAt),
        });
        log('DOCUMENTS_ISSUED', truckAt + 25 * MIN, c.userId, { lr });
      };

      if (s.kind !== 'AWARDED') assign();
      if (s.kind !== 'AWARDED' && s.kind !== 'TRUCK_CONFIRMED') {
        trip.status = 'IN_TRANSIT';
        log('TRACK_REACHED_PICKUP', reached, c.userId, { location: pAddr.name });
        log('TRACK_LOADED', loaded, c.userId, { eta: at(promised).toISOString(), location: pAddr.name });
        trip.promisedEta = at(promised);
        trip.eta = at(promised);
        trip.lastLocation = pAddr.name;
        trip.lastUpdateAt = at(loaded);
        if (kindActive) {
          trip.lastLocation = `En route to ${L.dropCity}`;
          trip.lastUpdateAt = at(NOW - s.lastUpdateAgoH! * H);
          log('TRACK_LOCATION', NOW - s.lastUpdateAgoH! * H, c.userId, { location: trip.lastLocation });
        } else {
          const d = delivered!;
          const damaged = r() < 0.06 ? 2 : 0;
          const pkgs = Math.round(weightKg / 100);
          log('TRACK_REACHED_DROP', d - 30 * MIN, c.userId, { location: dAddr.name });
          trip.status = 'DELIVERED';
          trip.deliveredAt = at(d);
          trip.eta = s.late ? at(d) : at(promised);
          trip.lastLocation = dAddr.name;
          trip.lastUpdateAt = at(d);
          trip.goodQty = pkgs - damaged;
          trip.damagedQty = damaged;
          log('DELIVERED', d, c.userId, { goodQty: pkgs - damaged, damagedQty: damaged, remarks: null });
          const podAt = d + between(r, 40, 240) * MIN;
          documents.push({ tripId, kind: 'POD', number: documents.find((x) => x.kind === 'LR')?.number as string, fileUrl: 'stored:pod-photo', createdAt: at(podAt) });
          log('POD_RECEIVED', podAt, c.userId, {});
          if (s.kind === 'DONE') {
            const accAt = podAt + between(r, 5, 90) * MIN;
            trip.podAcceptedAt = at(accAt);
            if (damaged) trip.podAcceptedById = head.id;
            trip.status = 'POD_RECEIVED';
            log('POD_ACCEPTED', accAt, damaged ? head.id : 'pod-agent', { by: damaged ? 'person: damage noted' : 'rule: clean POD, QR matched' });

            // Final state by age: older trips are paid, recent ones move through billing.
            const age = (NOW - d) / DAY;
            let final: Final;
            let state: 'RECEIVED' | 'APPROVED' | 'PAID' | undefined;
            if (s.final) { final = s.final; state = s.invoiceState; }
            else if (age > 45) { final = 'CLOSED'; state = 'PAID'; }
            else if (age > 12) { final = r() < 0.75 ? 'CLOSED' : 'INVOICED'; state = final === 'CLOSED' ? 'PAID' : 'APPROVED'; }
            else { final = 'INVOICED'; state = 'APPROVED'; }
            if (final !== 'POD_RECEIVED') {
              let invAt = accAt + between(r, 0.8, 2.4) * DAY;
              if (s.discrepancy) invAt = Math.min(invAt, NOW - 3.2 * DAY);
              if (state === 'RECEIVED') invAt = Math.min(invAt, NOW - 2.5 * DAY);
              invAt = Math.min(invAt, NOW - 3 * H);
              const approvedAt = Math.min(invAt + between(r, 3, 20) * H, NOW - 2 * H);
              const paidAt = Math.min(approvedAt + between(r, 2, 36) * H, NOW - H);
              const detention = r() < 0.12 ? roundTo(between(r, 800, 3000), 100) : 0;
              const freight = s.discrepancy ? winnerAmount + 3500 : winnerAmount;
              const invId = randomUUID();
              const status = state === 'PAID' ? 'PAID' : state === 'APPROVED' ? 'APPROVED' : 'RECEIVED';
              const number = `DEMO/${c.abbr}/${String(invSeq++).padStart(4, '0')}`;
              invoices.push({
                id: invId, number, tripId, carrierId: c.id, freight, detention, total: freight + detention,
                dueDate: at(invAt + 15 * DAY), status, createdAt: at(invAt), updatedAt: at(status === 'PAID' ? paidAt : status === 'APPROVED' ? approvedAt : invAt),
                ...(status !== 'RECEIVED' ? { approvedById: approver.id, approvedAt: at(approvedAt) } : {}),
                ...(status === 'PAID' ? { paidAt: at(paidAt), paymentMode: r() < 0.7 ? 'UPI' : 'BANK', paymentRef: `DEMO-UTR-${Math.floor(r() * 1e9)}` } : {}),
              });
              approvals.push({
                companyId: shipperId, tripId, kind: 'PAYMENT', payload: { invoiceId: invId },
                status: status === 'RECEIVED' ? 'PENDING' : 'APPROVED',
                approverId: status === 'RECEIVED' ? null : approver.id,
                decidedAt: status === 'RECEIVED' ? null : at(approvedAt), createdAt: at(invAt),
              });
              log('INVOICE_RECEIVED', invAt, c.userId, { invoice: number, total: freight + detention });
              log('CARRIER_INVOICE_APPROVAL_REQUESTED', invAt, 'coordinator', { invoice: number });
              trip.status = 'INVOICED';
              if (status !== 'RECEIVED') log('INVOICE_APPROVED', approvedAt, approver.id, { invoice: number });
              if (status === 'PAID') {
                log('INVOICE_PAID', paidAt, head.id, { invoice: number, total: freight + detention });
                trip.status = 'CLOSED';
                trip.closedAt = at(paidAt);
                log('TRIP_CLOSED', paidAt + MIN, 'coordinator');
              }
            }
          }
        }
      }

      const materials: Prisma.TripMaterialCreateManyInput[] = [
        { tripId, position: 1, name: L.cargo, packageQty: Math.round(weightKg / 100), packageUnit: 'boxes' },
      ];
      await write(dry, ins, tripId, { trip, quotes, materials, documents, invoices, approvals, audits, goodsInvoices, ewayBills });
    }
    console.log(`  ${key}: ${specs.length} trips`);
  }

  // ----- verify nothing disappeared -----
  const after = dry ? before : await count();
  const rows = TABLES.map((t) => ({ table: t, before: before[t]!, after: after[t]!, added: after[t]! - before[t]! }));
  console.table(rows);
  const lost = rows.filter((x) => x.after < x.before);
  console.log('Inserted:', JSON.stringify(ins));
  if (newLanes.length) console.log('New lanes:', newLanes.join('; '));
  if (newCards.length) console.log('New demo rate cards:', newCards.join('; '));
  console.log(lost.length ? `PROBLEM: counts went down for ${lost.map((x) => x.table).join(', ')}` : 'OK: no table row count went down.');
  await prisma.$disconnect();
  if (lost.length) process.exit(2);
}

function ymd(ms: number): [number, number, number] {
  const d = new Date(ms + IST_OFFSET_MS);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

async function write(
  dry: boolean,
  ins: Record<string, number>,
  _id: string,
  p: {
    trip: Prisma.TripUncheckedCreateInput;
    quotes: Prisma.QuoteCreateManyInput[];
    materials: Prisma.TripMaterialCreateManyInput[];
    documents: Prisma.DocumentCreateManyInput[];
    invoices: Prisma.InvoiceCreateManyInput[];
    approvals: Prisma.ApprovalCreateManyInput[];
    audits: Prisma.AuditLogCreateManyInput[];
    goodsInvoices: Prisma.GoodsInvoiceUncheckedCreateInput[];
    ewayBills: Prisma.EwayBillUncheckedCreateInput[];
  },
) {
  ins.trips! += 1;
  ins.quotes! += p.quotes.length;
  ins.materials! += p.materials.length;
  ins.documents! += p.documents.length;
  ins.invoices! += p.invoices.length;
  ins.approvals! += p.approvals.length;
  ins.audit! += p.audits.length;
  if (dry) return;
  await prisma.$transaction([
    prisma.trip.create({ data: p.trip }),
    prisma.quote.createMany({ data: p.quotes }),
    prisma.tripMaterial.createMany({ data: p.materials }),
    prisma.goodsInvoice.createMany({ data: p.goodsInvoices }),
    prisma.ewayBill.createMany({ data: p.ewayBills }),
    prisma.document.createMany({ data: p.documents }),
    prisma.invoice.createMany({ data: p.invoices }),
    prisma.approval.createMany({ data: p.approvals }),
    prisma.auditLog.createMany({ data: p.audits }),
  ]);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
