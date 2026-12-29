/**
 * Demo data for clicking through the app (development only, never e2e). Run after the normal seed:
 *
 *   npm run seed        # users, masters, base fleet, rate cards
 *   npm run demo:load   # (optional) the Vasudha demo company
 *   npm run seed:demo   # this file
 *
 * It does two things, both safe to re-run:
 *  1. Fleets: every carrier on a Sunrise Foods contract gets trucks (valid papers; a few expiring; one expired), drivers whose
 *     licence class fits, a usual driver per truck, a few driver leaves, and contract lines for the lanes below.
 *  2. Trips for Sunrise Foods spread over the last ~60 days and the next ~10, all booked and moved through the REAL services
 *     (offer, accept, truck assignment, LR, tracking, delivery, POD, invoice, payment, claim). Dates are relative to today (IST).
 *     A few items are left open on purpose so the chat and the desks have decisions to make: load offers, a broadcast with quotes,
 *     a truck to assign, an invoice to approve, a claim, a driver advance, a breakdown swap.
 * Re-running removes the previous demo trips (reference DEMO-…) and the demo leaves, then builds them again.
 * Refuses to run when NODE_ENV=production.
 */
import 'dotenv/config';
import { Prisma } from '@prisma/client';
import { prisma } from '../src/lib/prisma';
import { audit } from '../src/lib/audit';
import { hashPassword } from '../src/lib/password';
import { istToday } from '../src/utils/date.utils';
import { acceptOffer, expireOffers, offerCandidates, offerRows, broadcastRows } from '../src/modules/tender/tender.service';
import { acceptContractRate, submitQuote } from '../src/modules/tender/carrier-quote.service';
import { acceptPod, approveInvoice, payInvoice, queryInvoice, raiseClaim } from '../src/modules/billing/billing.service';
import { assignTruck } from '../src/modules/carrier/execution/assignment.service';
import { issueLr } from '../src/modules/documents/lr.service';
import { cancelTrip } from '../src/modules/trips/exception.service';
import { markDelivered, recordEvent, reportProblem, uploadPod } from '../src/modules/carrier/execution/on-road.service';
import { sendInvoice } from '../src/modules/carrier/execution/invoice.service';
import { giveAdvance } from '../src/modules/carrier/execution/advance.service';
import { recalc } from '../src/modules/carrier/execution/settlement.service';
import { storage } from '../src/lib/storage';
import { HttpError } from '../src/errors/http-error';

if (process.env.NODE_ENV === 'production') {
  console.error('seed-demo refuses to run in production.');
  process.exit(1);
}

const DEMO = 'DEMO-';
const LEAVE_NOTE = 'DEMO leave';
/** Midnight UTC of the IST calendar day n days from today (how calendar dates are stored). */
const day = (n: number) => new Date(`${istToday(n)}T00:00:00.000Z`);
const hours = (n: number) => new Date(Date.now() + n * 3600_000);

type CKey = 'kaveri' | 'northstar' | 'deccan' | 'sai';
type LKey = 'A' | 'B' | 'C';

// ---------- fleet data ----------
interface TruckDef {
  no: string;
  type: string;
  make: string;
  cap: number;
  usual: string;
  ins?: number;
  permit?: number;
  fit?: number;
  attached?: string;
}
interface DriverDef {
  name: string;
  phone: string;
  cls: 'LGV' | 'MGV' | 'HGV' | 'EHV';
  expiry: number;
  lang: string;
  upi?: string;
  lic?: string;
}
const MXL = '32ft MXL';
const SXL = '32ft SXL';
const L19 = '19ft';

const FLEETS: Record<CKey, { trucks: TruckDef[]; drivers: DriverDef[] }> = {
  kaveri: {
    trucks: [
      { no: 'TN09BX4471', type: MXL, make: 'Tata Signa 3518', cap: 18000, usual: 'Anbu S', ins: 3 }, // expiring
      { no: 'TN10AZ2210', type: MXL, make: 'Ashok Leyland 3520', cap: 18000, usual: 'Murugan V', attached: 'Senthil Transports' },
      { no: 'KA22TT5120', type: MXL, make: 'BharatBenz 3523R', cap: 19000, usual: 'Kumar S' },
      { no: 'TN09YY0042', type: MXL, make: 'Tata Prima 3530', cap: 18000, usual: 'Karthik R' },
      { no: 'TN09ZZ0007', type: MXL, make: 'Ashok Leyland 3518', cap: 18000, usual: 'Selvam P', ins: -12 }, // expired: Blocked
      { no: 'TN09KV6105', type: MXL, make: 'Tata Signa 4018', cap: 18000, usual: 'Bala T', permit: 26 }, // expiring
      { no: 'MH12QW8841', type: SXL, make: 'Eicher Pro 3015', cap: 9000, usual: 'Ramesh K', ins: 21 }, // expiring
      { no: 'MH12QW9902', type: SXL, make: 'Eicher Pro 3012', cap: 9000, usual: 'Arumugam N' },
      { no: 'TN11CC9087', type: L19, make: 'Tata 1512', cap: 7000, usual: 'Dinesh M' },
      { no: 'TN09LM3321', type: L19, make: 'Eicher Pro 2095', cap: 7000, usual: 'Prakash D' },
    ],
    drivers: [
      { name: 'Ramesh K', phone: '+919800000121', cls: 'HGV', expiry: 1200, lang: 'hi' },
      { name: 'Murugan V', phone: '+919800000108', cls: 'EHV', expiry: 500, lang: 'ta' },
      { name: 'Selvam P', phone: '+919800000131', cls: 'HGV', expiry: -22, lang: 'ta' }, // licence expired
      { name: 'Anbu S', phone: '+919800000161', cls: 'HGV', expiry: 700, lang: 'ta', upi: 'anbu.s@okicici' },
      { name: 'Karthik R', phone: '+919800000162', cls: 'HGV', expiry: 900, lang: 'ta' },
      { name: 'Dinesh M', phone: '+919800000163', cls: 'LGV', expiry: 800, lang: 'ta' },
      { name: 'Bala T', phone: '+919000010101', cls: 'HGV', expiry: 18, lang: 'ta' }, // licence expiring
      { name: 'Kumar S', phone: '+919000010102', cls: 'HGV', expiry: 1100, lang: 'ta', upi: 'kumar.s@oksbi' },
      { name: 'Arumugam N', phone: '+919000010103', cls: 'HGV', expiry: 640, lang: 'ta' },
      { name: 'Prakash D', phone: '+919000010104', cls: 'LGV', expiry: 980, lang: 'ta' },
    ],
  },
  northstar: {
    trucks: [
      { no: 'KA01NS1001', type: MXL, make: 'Tata Signa 3518', cap: 18000, usual: 'Harish B' },
      { no: 'KA01NS1002', type: MXL, make: 'Ashok Leyland 3520', cap: 18000, usual: 'Mohan L' },
      { no: 'KA01NS1003', type: MXL, make: 'BharatBenz 3523R', cap: 19000, usual: 'Imran Q', ins: 12 }, // expiring
      { no: 'KA01NS2001', type: SXL, make: 'Eicher Pro 3015', cap: 9000, usual: 'Suraj G' },
      { no: 'KA01NS2002', type: SXL, make: 'Eicher Pro 3012', cap: 9000, usual: 'Naveen P' },
      { no: 'KA01NS3001', type: L19, make: 'Tata 1512', cap: 7000, usual: 'Vikram H' },
    ],
    drivers: [
      { name: 'Harish B', phone: '+919800000141', cls: 'HGV', expiry: 900, lang: 'kn' },
      { name: 'Mohan L', phone: '+919000020101', cls: 'HGV', expiry: 760, lang: 'kn' },
      { name: 'Imran Q', phone: '+919000020102', cls: 'HGV', expiry: -9, lang: 'hi' }, // licence expired
      { name: 'Suraj G', phone: '+919000020103', cls: 'HGV', expiry: 1010, lang: 'kn' },
      { name: 'Naveen P', phone: '+919000020104', cls: 'HGV', expiry: 25, lang: 'kn' }, // licence expiring
      { name: 'Vikram H', phone: '+919000020105', cls: 'LGV', expiry: 830, lang: 'kn' },
    ],
  },
  deccan: {
    trucks: [
      { no: 'TS09DF1001', type: MXL, make: 'Ashok Leyland 3518', cap: 18000, usual: 'Ravi G' },
      { no: 'TS09DF1002', type: MXL, make: 'Tata Signa 3518', cap: 18000, usual: 'Srinu P' },
      { no: 'TS09DF2001', type: SXL, make: 'Eicher Pro 3015', cap: 9000, usual: 'Bhaskar M', fit: 24 }, // expiring
      { no: 'TS09DF2002', type: SXL, make: 'Eicher Pro 3012', cap: 9000, usual: 'Venkat R' },
    ],
    drivers: [
      { name: 'Ravi G', phone: '+919000030101', cls: 'HGV', expiry: 900, lang: 'te' },
      { name: 'Srinu P', phone: '+919000030102', cls: 'HGV', expiry: 640, lang: 'te' },
      { name: 'Bhaskar M', phone: '+919000030103', cls: 'HGV', expiry: 770, lang: 'te' },
      { name: 'Venkat R', phone: '+919000030104', cls: 'HGV', expiry: 1010, lang: 'te' },
    ],
  },
  // Deliberately small: two trucks, so "none free that day" is easy to show.
  sai: {
    trucks: [
      { no: 'MH14SG5001', type: MXL, make: 'Tata Signa 3518', cap: 18000, usual: 'Sandeep J' },
      { no: 'MH14SG5003', type: L19, make: 'Tata 1512', cap: 7000, usual: 'Yogesh W' },
    ],
    drivers: [
      { name: 'Sandeep J', phone: '+919000040101', cls: 'HGV', expiry: 880, lang: 'mr' },
      { name: 'Yogesh W', phone: '+919000040102', cls: 'LGV', expiry: 20, lang: 'mr' }, // licence expiring
    ],
  },
};

/**
 * DEMO-only spare trucks and drivers per demo carrier (plates TN09DM.., phones +9190000900xx, make "DEMO spare truck"). When a
 * scene's usual truck or driver is held on those dates by a real (non-demo) booking, the strict assignment rule refuses it and the
 * seed uses a spare instead. Real trips, trucks and drivers are never touched.
 */
const SPARE_PLATE: Record<CKey, { pre: string; base: number }> = {
  kaveri: { pre: 'TN09DM', base: 1 },
  northstar: { pre: 'KA01DM', base: 101 },
  deccan: { pre: 'TS09DM', base: 201 },
  sai: { pre: 'MH14DM', base: 301 },
};
const SPARE_TYPES: [string, number, number][] = [[MXL, 18000, 4], [SXL, 9000, 3], [L19, 7000, 3]];
(['kaveri', 'northstar', 'deccan', 'sai'] as CKey[]).forEach((k, ci) => {
  const { pre, base } = SPARE_PLATE[k];
  let n = 0;
  for (const [type, cap, count] of SPARE_TYPES)
    for (let i = 0; i < count; i++) {
      FLEETS[k].trucks.push({ no: pre + String(base + n).padStart(4, '0'), type, make: 'DEMO spare truck', cap, usual: '' });
      n += 1;
    }
  for (let i = 0; i < 10; i++)
    FLEETS[k].drivers.push({ name: 'Demo Driver ' + k.slice(0, 2).toUpperCase() + (i + 1), phone: '+9190000900' + ci + i, cls: 'EHV', expiry: 900, lang: 'en' });
});

const PROFILE: Record<Exclude<CKey, 'kaveri'>, { gstin: string; pan: string; gst: 'FCM' | 'RCM'; address: string; bank: string }> = {
  northstar: { gstin: '29AACCN5678K1Z2', pan: 'AACCN5678K', gst: 'FCM', address: '7, Peenya Industrial Area, Bengaluru 560058', bank: '60100012345678' },
  deccan: { gstin: '36AABCD4321F1Z5', pan: 'AABCD4321F', gst: 'RCM', address: '21, Balanagar, Hyderabad 500037', bank: '70200012345678' },
  sai: { gstin: '27AAGFS8765P1Z9', pan: 'AAGFS8765P', gst: 'FCM', address: '3, Bhosari MIDC, Pune 411026', bank: '80300012345678' },
};

async function company(name: string) {
  return prisma.company.findFirstOrThrow({ where: { name } });
}

async function buildFleet(key: CKey, carrierId: string) {
  const f = FLEETS[key];
  const ids = new Map<string, string>();
  for (const d of f.drivers) {
    const row = {
      carrierId,
      name: d.name,
      phone: d.phone,
      licenceNumber: `${key.slice(0, 2).toUpperCase()}${d.phone.slice(-9)}`,
      licenceClass: d.cls,
      licenceExpiry: day(d.expiry),
      language: d.lang,
      isActive: true,
      ...(d.upi ? { upiId: d.upi, upiVerifiedAt: new Date() } : {}),
    };
    // The base seed's drivers keep their own licence numbers.
    const existing = await prisma.driver.findUnique({ where: { phone: d.phone } });
    if (existing?.licenceNumber) row.licenceNumber = existing.licenceNumber;
    ids.set(d.name, (await prisma.driver.upsert({ where: { phone: d.phone }, update: row, create: row })).id);
  }
  for (const t of f.trucks) {
    const row = {
      carrierId,
      number: t.no,
      truckType: t.type,
      make: t.make,
      capacityKg: new Prisma.Decimal(t.cap),
      ownership: t.attached ? 'ATTACHED' : 'OWN',
      ownerName: t.attached ?? null,
      ownerPhone: t.attached ? '+919000050101' : null,
      rcExpiry: day(1500),
      insuranceExpiry: day(t.ins ?? 250),
      permitExpiry: day(t.permit ?? 300),
      fitnessExpiry: day(t.fit ?? 400),
      pucExpiry: day(120),
      usualDriverId: ids.get(t.usual) ?? null,
      isActive: true,
    };
    await prisma.truck.upsert({ where: { number: t.no }, update: row, create: row });
  }
  return ids;
}

async function ownerUser(companyId: string, email: string, name: string, phone: string) {
  const data = { name, role: 'OWNER', companyId, passwordHash: await hashPassword('Carrier@123'), isActive: true, roles: [] as string[] };
  return prisma.user.upsert({ where: { email }, update: data, create: { email, phone, ...data } });
}

async function main() {
  // ---------- clean the previous demo trips ----------
  const old = (await prisma.trip.findMany({ where: { reference: { startsWith: DEMO } }, select: { id: true } })).map((t) => t.id);
  if (old.length) {
    const tripId = { in: old };
    const oldExpenses = (await prisma.driverExpense.findMany({ where: { tripId }, select: { id: true } })).map((e) => e.id);
    await prisma.fileUpload.deleteMany({ where: { ownerType: 'DRIVER_EXPENSE', ownerId: { in: oldExpenses } } });
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { tripId } }),
      prisma.auditLog.deleteMany({ where: { tripId } }),
      prisma.approval.deleteMany({ where: { tripId } }),
      prisma.driverExpense.deleteMany({ where: { tripId } }),
      prisma.driverSettlement.deleteMany({ where: { tripId } }),
      prisma.driverAdvance.deleteMany({ where: { tripId } }),
      prisma.invoice.deleteMany({ where: { tripId } }),
      prisma.claim.deleteMany({ where: { tripId } }),
      prisma.tripException.deleteMany({ where: { tripId } }),
      prisma.document.deleteMany({ where: { tripId } }),
      prisma.quote.deleteMany({ where: { tripId } }),
      prisma.trip.deleteMany({ where: { id: tripId } }),
    ]);
    console.log(`Removed ${old.length} old demo trips.`);
  }
  await prisma.driverLeave.deleteMany({ where: { reason: { startsWith: LEAVE_NOTE } } });
  // Capacity limits are set again at the end: while the demo trips are awarded they would only get in the way.
  await prisma.shipperCarrier.updateMany({ where: { shipperId: (await company('Sunrise Foods Pvt Ltd')).id }, data: { monthlyShipmentLimit: null } });
  await prisma.capacityCommitment.deleteMany({ where: { shipperId: (await company('Sunrise Foods Pvt Ltd')).id, period: 'MONTHLY', unit: 'SHIPMENTS', origin: 'Chennai', destination: 'Bengaluru' } });

  // ---------- companies, people ----------
  const sunrise = await company('Sunrise Foods Pvt Ltd');
  const co = {
    kaveri: await company('Kaveri Roadlines'),
    northstar: await company('NorthStar Logistics'),
    deccan: await company('Deccan Freight Carriers'),
    sai: await company('Sai Ganesh Transport'),
  };
  const anita = await prisma.user.findUniqueOrThrow({ where: { email: 'anita@sunrisefoods.test' } });
  const actor = { id: anita.id, name: anita.name, role: anita.role };
  const vijay = await prisma.user.findUniqueOrThrow({ where: { email: 'vijay@kaveri.test' } });
  const divya = await prisma.user.findUniqueOrThrow({ where: { email: 'divya@kaveri.test' } });
  const suresh = await prisma.user.findUniqueOrThrow({ where: { email: 'suresh@kaveri.test' } });
  const arjun = await prisma.user.findUniqueOrThrow({ where: { email: 'arjun@northstar.test' } });
  const rameshG = await ownerUser(co.deccan.id, 'ramesh@deccan.test', 'Ramesh Goud', '+919000030001');
  const ganesh = await ownerUser(co.sai.id, 'ganesh@saiganesh.test', 'Ganesh Pawar', '+919000040001');

  for (const k of ['northstar', 'deccan', 'sai'] as const) {
    const p = PROFILE[k];
    await prisma.company.update({
      where: { id: co[k].id },
      data: {
        address: p.address,
        gstin: p.gstin,
        pan: p.pan,
        gstOption: p.gst,
        tdsDeclared: true,
        tdsDeclaredAt: new Date(),
        bankAccountName: co[k].name,
        bankAccountNo: p.bank,
        bankIfsc: 'HDFC0001234',
      },
    });
  }

  type Ctx = { id: string; name: string; userId: string; by: { id: string; name: string; roles: string[] } };
  const mk = (k: CKey, u: { id: string; name: string }, roles: string[]): Ctx => ({ id: co[k].id, name: co[k].name, userId: u.id, by: { id: u.id, name: u.name, roles } });
  const C: Record<CKey, Ctx> = {
    kaveri: mk('kaveri', vijay, ['OWNER', 'TRAFFIC_MANAGER']),
    northstar: mk('northstar', arjun, ['OWNER']),
    deccan: mk('deccan', rameshG, ['OWNER']),
    sai: mk('sai', ganesh, ['OWNER']),
  };
  const accountsBy = { id: suresh.id, name: suresh.name, roles: ['ACCOUNTS'] };

  // ---------- fleets, leaves ----------
  const driverIds: Record<string, Map<string, string>> = {};
  for (const k of Object.keys(FLEETS) as CKey[]) driverIds[k] = await buildFleet(k, co[k].id);
  // Pay per delivered trip for Kaveri's drivers (the driver app's Earnings). Copied onto each trip's account at delivery.
  const PAY: Record<string, number> = { 'Ramesh K': 2500, 'Murugan V': 2200, 'Selvam P': 1500, 'Anbu S': 1800, 'Karthik R': 1800, 'Dinesh M': 1500, 'Bala T': 2000, 'Kumar S': 2000, 'Arumugam N': 1800, 'Prakash D': 1500 };
  for (const [name, amt] of Object.entries(PAY)) await prisma.driver.updateMany({ where: { carrierId: co.kaveri.id, name }, data: { tripAllowance: amt } });
  const leave = async (k: CKey, name: string, from: number, to: number, why: string) =>
    prisma.driverLeave.create({
      data: { carrierId: co[k].id, driverId: driverIds[k].get(name)!, fromDate: day(from), toDate: day(to), reason: `${LEAVE_NOTE}: ${why}`, createdById: C[k].userId },
    });
  await leave('kaveri', 'Karthik R', -1, 2, 'family function');
  await leave('northstar', 'Vikram H', 8, 9, 'medical check-up');
  await leave('kaveri', 'Bala T', 8, 10, 'annual leave');

  // ---------- lanes, contract rates ----------
  const addr = async (name: string) => prisma.address.findFirstOrThrow({ where: { companyId: sunrise.id, name } });
  const [ambattur, hosur, chakan, medchal] = [await addr('Ambattur DC'), await addr('Hosur Plant'), await addr('Chakan Warehouse'), await addr('Medchal DC')];
  const laneRow = async (origin: string, destination: string, truckType: string, carriers: CKey[]) => {
    const l = await prisma.lane.upsert({
      where: { shipperId_origin_destination_truckType: { shipperId: sunrise.id, origin, destination, truckType } },
      update: { isActive: true },
      create: { shipperId: sunrise.id, origin, destination, truckType, awardRule: 'ASK' },
    });
    await prisma.laneCarrier.createMany({ data: carriers.map((c) => ({ laneId: l.id, carrierId: co[c].id })), skipDuplicates: true });
    return l;
  };
  const LANES = {
    A: { lane: await laneRow('Chennai', 'Bengaluru', MXL, ['kaveri', 'northstar', 'deccan', 'sai']), pickup: ambattur, drop: hosur, cargo: ['Biscuits', 'Cartons', 36, [40, 30, 30]] as const },
    B: { lane: await laneRow('Pune', 'Hyderabad', SXL, ['kaveri', 'northstar', 'deccan']), pickup: chakan, drop: medchal, cargo: ['Snacks', 'Cartons', 40, [50, 40, 35]] as const },
    C: { lane: await laneRow('Chennai', 'Bengaluru', L19, ['kaveri', 'northstar', 'sai']), pickup: ambattur, drop: hosur, cargo: ['Packaged tea', 'Cases', 80, [45, 35, 30]] as const },
  };
  const line = async (k: CKey, o: string, d: string, type: string, rate: number, det: number, days: number) => {
    const card = await prisma.rateCard.upsert({
      where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: co[k].id } },
      update: {},
      create: { shipperId: sunrise.id, carrierId: co[k].id, validTo: null },
    });
    const data = { rate: new Prisma.Decimal(rate), detentionPerDay: new Prisma.Decimal(det), freeHours: 4, transitDays: days };
    const ex = await prisma.rateCardLine.findFirst({ where: { rateCardId: card.id, origin: o, destination: d, truckType: type } });
    if (ex) await prisma.rateCardLine.update({ where: { id: ex.id }, data });
    else await prisma.rateCardLine.create({ data: { rateCardId: card.id, origin: o, destination: d, truckType: type, ...data } });
  };
  // Lane A cheapest first: Kaveri 42,500, Deccan 43,800, NorthStar 45,200, Sai 46,500.
  await line('kaveri', 'Chennai', 'Bengaluru', MXL, 42500, 1500, 1);
  await line('deccan', 'Chennai', 'Bengaluru', MXL, 43800, 1000, 2);
  await line('northstar', 'Chennai', 'Bengaluru', MXL, 45200, 1500, 1);
  await line('sai', 'Chennai', 'Bengaluru', MXL, 46500, 1200, 2);
  // Lane B: Kaveri 38,500, NorthStar 39,000, Deccan 39,800.
  await line('kaveri', 'Pune', 'Hyderabad', SXL, 38500, 1200, 2);
  await line('northstar', 'Pune', 'Hyderabad', SXL, 39000, 1200, 2);
  await line('deccan', 'Pune', 'Hyderabad', SXL, 39800, 1000, 2);
  // Lane C (19ft): NorthStar 17,800, Kaveri 18,500. Sai has no contract line: it quotes when a load is broadcast.
  await line('northstar', 'Chennai', 'Bengaluru', L19, 17800, 800, 1);
  await line('kaveri', 'Chennai', 'Bengaluru', L19, 18500, 800, 1);
  // Cards cover the whole demo window (the base seed ends Kaveri's in 21 days, which the Master data alert shows).
  await prisma.rateCard.updateMany({ where: { shipperId: sunrise.id, carrierId: { in: [co.deccan.id, co.sai.id, co.northstar.id] } }, data: { validFrom: day(-120) } });
  await prisma.shipperCarrier.upsert({
    where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: co.sai.id } },
    update: {},
    create: { shipperId: sunrise.id, carrierId: co.sai.id },
  });

  // ---------- trip machinery (the real services) ----------
  let n = 0;
  const sunriseTrips: string[] = [];
  const decisions = new Set<string>();
  async function book(l: LKey, d: number, tonnes: number, closesIn = 48, mode: 'WATERFALL' | 'BROADCAST' = 'WATERFALL') {
    const L = LANES[l];
    const [name, unit, perTonne, dims] = L.cargo;
    n += 1;
    const base = {
      shipperId: sunrise.id,
      laneId: L.lane.id,
      pickupAddressId: L.pickup.id,
      dropAddressId: L.drop.id,
      pickupDate: day(d),
      truckType: L.lane.truckType,
      material: name,
      materials: { create: [{ name, packageQty: Math.round(tonnes * perTonne), packageUnit: unit, length: dims[0], width: dims[1], height: dims[2], dimUnit: 'cm', position: 1 }] },
      weightKg: new Prisma.Decimal(tonnes * 1000),
      reference: `${DEMO}${String(n).padStart(2, '0')}`,
      receiverContact: '+919400000030',
      status: 'QUOTES_REQUESTED' as const,
      createdById: anita.id,
    };
    let t;
    if (mode === 'WATERFALL') {
      const candidates = await offerCandidates(sunrise.id, L.pickup.city, L.drop.city, L.lane.truckType, istToday(d));
      if (!candidates.length) throw new Error(`No contract rate for lane ${l}`);
      const { rows, respondBy } = offerRows(candidates, closesIn);
      t = await prisma.trip.create({ data: { ...base, quoteDeadline: respondBy, quotes: { create: rows } } });
      await audit(anita.id, 'BOOKED', { lane: `${L.pickup.city} → ${L.drop.city}`, channel: 'web' }, { tripId: t.id });
      await audit('tender-agent', 'OFFER_SENT', { carrier: candidates[0].carrierName, amount: candidates[0].rate, sequence: 1, of: candidates.length }, { tripId: t.id });
    } else {
      const lines = await prisma.rateCardLine.findMany({ where: { origin: L.pickup.city, destination: L.drop.city, truckType: L.lane.truckType, rateCard: { shipperId: sunrise.id } } });
      const lc = await prisma.laneCarrier.findMany({ where: { laneId: L.lane.id } });
      const ids = [...new Set([...lines.map((x) => x.rateCardId), ...[]])];
      const cards = await prisma.rateCard.findMany({ where: { id: { in: ids } } });
      const contract = new Map(cards.map((c) => [c.carrierId, lines.find((x) => x.rateCardId === c.id)!]));
      const carriers = lc.map((x) => ({ carrierId: x.carrierId, rate: contract.get(x.carrierId) ? Number(contract.get(x.carrierId)!.rate) : null, rateCardLineId: contract.get(x.carrierId)?.id ?? null }));
      const { rows, respondBy } = broadcastRows(carriers, closesIn);
      t = await prisma.trip.create({ data: { ...base, sourcingMode: 'BROADCAST', quoteDeadline: respondBy, quotes: { create: rows } } });
      await audit(anita.id, 'BOOKED', { lane: `${L.pickup.city} → ${L.drop.city}`, channel: 'web' }, { tripId: t.id });
      await audit('tender-agent', 'QUOTES_REQUESTED', { mode: 'BROADCAST', hours: closesIn }, { tripId: t.id });
    }
    sunriseTrips.push(t.id);
    return t;
  }
  /** The offer to this carrier ran out of time (the real expire job moves it on). */
  const lapse = async (tripId: string, carrierId: string) => {
    await prisma.quote.updateMany({ where: { tripId, carrierId, status: 'REQUESTED' }, data: { respondBy: hours(-1) } });
    await expireOffers();
  };
  /** The carrier wins the load: carriers cheaper in line let their offers lapse first (as happens in real life). */
  const win = async (tripId: string, k: CKey) => {
    const qs = await prisma.quote.findMany({ where: { tripId }, orderBy: { sequence: 'asc' } });
    for (const q of qs) {
      if (q.carrierId === C[k].id) break;
      await lapse(tripId, q.carrierId);
    }
    await acceptOffer(tripId, C[k].id, C[k].userId);
    await prisma.trip.update({ where: { id: tripId }, data: { awardedAt: hours(-1) } }); // past the undo window
  };
  const truckOf = (no: string) => prisma.truck.findUniqueOrThrow({ where: { number: no } });
  const driverOf = (k: CKey, name: string) => prisma.driver.findFirstOrThrow({ where: { carrierId: co[k].id, name } });
  /**
   * Assigns the scene's truck and driver; if the strict rule says one is held on those dates by a real (non-demo) trip or a leave,
   * it falls back to a free DEMO spare of the same truck type. The service itself decides who is free.
   */
  const spareTrucks = async (k: CKey, type: string) =>
    (await prisma.truck.findMany({ where: { carrierId: co[k].id, make: 'DEMO spare truck', truckType: type }, orderBy: { number: 'asc' } })).map((t) => t.id);
  const spareDrivers = async (k: CKey) =>
    (await prisma.driver.findMany({ where: { carrierId: co[k].id, name: { startsWith: 'Demo Driver' } }, orderBy: { name: 'asc' } })).map((d) => d.id);
  const assignWith = async (k: CKey, truck: string, driver: string, go: (truckId: string, driverId: string) => Promise<unknown>) => {
    const t0 = await truckOf(truck);
    const trucks = [t0.id, ...(await spareTrucks(k, t0.truckType))];
    const drivers = [(await driverOf(k, driver)).id, ...(await spareDrivers(k))];
    let last: unknown;
    for (const tid of trucks)
      for (const did of drivers)
        try {
          return await go(tid, did);
        } catch (e) {
          last = e;
          if (!(e instanceof HttpError) || !['TRUCK_BUSY', 'DRIVER_BUSY', 'DRIVER_ON_LEAVE'].includes(e.code)) throw e;
          if (e.code === 'TRUCK_BUSY') break;
        }
    throw last;
  };
  const assign = async (tripId: string, k: CKey, truck: string, driver: string) =>
    assignWith(k, truck, driver, (truckId, driverId) => assignTruck(tripId, C[k].id, C[k].by, { truckId, driverId, pickupEta: hours(6), override: null }));
    assignTruck(tripId, C[k].id, C[k].by, { truckId: (await truckOf(truck)).id, driverId: (await driverOf(k, driver)).id, pickupEta: hours(6), override: null });
  // One goods invoice per trip (its lines carry HSN, taxable value and GST). With `ewb`, an e-way bill is recorded as if
  // generated through the mock provider; without it the invoice has no value, so the LR is not held for a bill.
  let eway = 0;
  const seedInvoice = async (tripId: string, k: CKey, ewb: boolean) => {
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      include: { materials: { orderBy: { position: 'asc' } }, pickupAddress: true, dropAddress: true, lane: true },
    });
    const intra = !!trip.pickupAddress?.state && trip.pickupAddress.state === trip.dropAddress?.state;
    const number = `INV-${trip.number}`;
    const perLine = 40000;
    const gst = (r: number) => Math.round(perLine * r) / 100;
    const total = trip.materials.length * (perLine + gst(18));
    const inv = await prisma.goodsInvoice.create({
      data: {
        tripId,
        number,
        numberKey: number.toLowerCase(),
        date: day(0),
        value: ewb ? new Prisma.Decimal(total) : null,
        docType: 'INV',
      },
    });
    await prisma.tripMaterial.updateMany({
      where: { tripId },
      data: {
        invoiceId: inv.id,
        hsnCode: '19053100',
        uqc: 'CTN',
        taxableValue: new Prisma.Decimal(perLine),
        ...(intra
          ? { cgstRate: 9, sgstRate: 9, cgstAmount: gst(9), sgstAmount: gst(9) }
          : { igstRate: 18, igstAmount: gst(18) }),
      },
    });
    if (!ewb) return;
    eway += 1;
    const generatedAt = new Date();
    const validUntil = new Date(generatedAt.getTime() + 3 * 24 * 3600 * 1000);
    const bill = await prisma.ewayBill.create({
      data: {
        tripId,
        carrierId: C[k].id,
        invoiceId: inv.id,
        number: `1810${String(44000000 + eway * 7919).slice(0, 8)}`,
        status: 'ACTIVE',
        source: 'GENERATED',
        provider: 'mock',
        generatedAt,
        validUntil,
        distanceKm: trip.lane?.distanceKm ?? null,
        vehicleType: trip.oversized ? 'O' : 'R',
        vehicleNo: (trip.truckNumber ?? '').replace(/[\s-]+/g, '').toUpperCase() || null,
        generatedById: C[k].userId,
      },
    });
    if (bill.vehicleNo)
      await prisma.ewayBillVehicle.create({
        data: { ewayBillId: bill.id, vehicleNo: bill.vehicleNo, reasonCode: 'FIRST_TIME', validUntil, changedById: C[k].userId },
      });
  };
  const withLr = async (tripId: string, k: CKey, truck: string, driver: string, ewb = true) => {
    await assign(tripId, k, truck, driver);
    await seedInvoice(tripId, k, ewb);
    await issueLr(tripId, C[k].id, C[k].by);
  };
  const lrOf = async (tripId: string) => (await prisma.document.findFirstOrThrow({ where: { tripId, kind: 'LR', isVoid: false } })).number!;
  const step = (tripId: string, k: CKey, type: 'REACHED_PICKUP' | 'LOADED' | 'LOCATION' | 'REACHED_DROP', location: string | null = null, eta: Date | null = null) =>
    recordEvent(tripId, C[k].id, C[k].by, { type, location, eta });
  const toDrop = async (tripId: string, k: CKey) => {
    await step(tripId, k, 'REACHED_PICKUP');
    await step(tripId, k, 'LOADED', null, hours(20));
    await step(tripId, k, 'REACHED_DROP');
  };
  /** The consignee's delivery code, as the dev SMS stub recorded it at Reached drop (the real code check still runs). */
  const codeOf = async (tripId: string) => {
    const sms = (await prisma.trip.findUniqueOrThrow({ where: { id: tripId }, select: { deliveryDevSms: true } })).deliveryDevSms;
    const m = sms?.match(/delivery code (\d+)/);
    if (!m) throw new Error(`No delivery code was sent for trip ${tripId}`);
    return m[1];
  };
  const release = (tripId: string) => prisma.trip.update({ where: { id: tripId }, data: { truckId: null, driverId: null } });
  const finish = async (tripId: string, k: CKey, qty: number) => {
    await toDrop(tripId, k);
    await markDelivered(tripId, C[k].id, C[k].by, { goodQty: qty, damagedQty: 0, remarks: null, otp: await codeOf(tripId) });
    await uploadPod(tripId, C[k].id, C[k].by, { lrNumber: await lrOf(tripId), photoUrl: null, remarks: null });
    await release(tripId);
  };
  const invoice = (tripId: string, k: CKey, who: { id: string; name: string; roles: string[] } = C[k].by, detention = 0) =>
    sendInvoice(tripId, C[k].id, who, { detention });

  /** Moves dates of a finished trip back to its own time, so history, insights and "past bookings on this route" look real. */
  async function backdate(tripId: string, d: number, quiet: boolean, late: { pickup?: boolean; delivery?: boolean } = {}) {
    const t = await prisma.trip.findUniqueOrThrow({ where: { id: tripId }, include: { invoices: true } });
    const pick = (v: Date | null, at: number) => (v ? day(at) : undefined);
    await prisma.trip.update({
      where: { id: tripId },
      data: {
        createdAt: day(d - 3),
        awardedAt: pick(t.awardedAt, d - 2),
        deliveredAt: pick(t.deliveredAt, d + 1),
        podAcceptedAt: pick(t.podAcceptedAt, d + 1),
        closedAt: pick(t.closedAt, d + 8),
        // Real timestamps for the carrier record the booking page shows: the truck was due at 09:00 IST, the driver's
        // 'reached pickup' step is moved to 20 minutes before that (or 3 hours after it when late), and the promised ETA
        // sits 6 hours after delivery (or 5 hours before it when late).
        reportingAt: new Date(day(d).getTime() + 3.5 * 3600_000),
        ...(t.deliveredAt ? { promisedEta: new Date(day(d + 1).getTime() + (late.delivery ? -5 : 6) * 3600_000) } : {}),
      },
    });
    await prisma.auditLog.updateMany({
      where: { tripId, action: 'TRACK_REACHED_PICKUP' },
      data: { createdAt: new Date(day(d).getTime() + 3.5 * 3600_000 + (late.pickup ? 3 * 3600_000 : -20 * 60_000)) },
    });
    for (const i of t.invoices) {
      await prisma.invoice.update({
        where: { id: i.id },
        data: { createdAt: day(d + 2), dueDate: day(d + 17), approvedAt: pick(i.approvedAt, d + 4), paidAt: pick(i.paidAt, d + 9) },
      });
    }
    if (quiet) await prisma.notification.updateMany({ where: { tripId }, data: { createdAt: new Date(day(d + 1).getTime() + 9 * 3600_000) } });
  }

  // ---------- trips ----------
  type Stage =
    | 'PAID' | 'APPROVED' | 'SENT' | 'QUERIED' | 'OVER_LIMIT' | 'CLAIM' | 'DELIVERED' | 'POD'
    | 'AT_DROP' | 'TRANSIT' | 'HOLD' | 'READY' | 'ASSIGNED' | 'WON';
  interface Spec { l: LKey; k: CKey; d: number; t: number; stage: Stage; truck?: string; driver?: string; advance?: boolean }
  const NEEDS_DECISION: Stage[] = ['SENT', 'QUERIED', 'OVER_LIMIT', 'CLAIM', 'DELIVERED', 'POD', 'AT_DROP', 'HOLD', 'WON'];
  const P = (l: LKey, k: CKey, d: number, t: number, truck: string, driver: string, stage: Stage = 'PAID'): Spec => ({ l, k, d, t, stage, truck, driver });

  async function run(s: Spec) {
    const t = await book(s.l, s.d, s.t);
    await win(t.id, s.k);
    if (s.stage === 'WON') {
      decisions.add(t.id);
      return t;
    }
    if (s.stage === 'ASSIGNED') {
      await assign(t.id, s.k, s.truck!, s.driver!);
      return t;
    }
    await withLr(t.id, s.k, s.truck!, s.driver!);
    const qty = Math.round(s.t * LANES[s.l].cargo[2]);
    switch (s.stage) {
      case 'READY':
        break;
      case 'TRANSIT':
        await step(t.id, s.k, 'REACHED_PICKUP', LANES[s.l].pickup.name);
        await step(t.id, s.k, 'LOADED', LANES[s.l].pickup.name, hours(20));
        await step(t.id, s.k, 'LOCATION', s.l === 'B' ? 'Solapur bypass' : 'Krishnagiri toll', hours(14));
        if (s.advance) {
          await giveAdvance(t.id, C.kaveri.id, { id: divya.id, name: divya.name, roles: ['TRAFFIC_MANAGER'] }, { amount: 16000, purpose: 'DIESEL', mode: 'CASH', reference: null, note: 'Diesel and toll for the run' });
          decisions.add(t.id);
        }
        break;
      case 'AT_DROP':
        await toDrop(t.id, s.k);
        break;
      case 'HOLD': {
        await step(t.id, s.k, 'REACHED_PICKUP');
        await step(t.id, s.k, 'LOADED', null, hours(6));
        await assignWith(s.k, 'TN09YY0042', 'Anbu S', (truckId, driverId) =>
          reportProblem(t.id, C[s.k].id, C[s.k].by, {
            kind: 'BREAKDOWN',
            description: 'Clutch failure near Krishnagiri, 2 photos. Repair 18 h.',
            proposal: {
              fix: 'SWAP',
              label: 'Swap to a free truck from Hosur',
              newEta: hours(11),
              extraCost: 3500,
              payer: 'SHIPPER',
              swap: { truckId, driverId, override: null },
            },
          }),
        );
        break;
      }
      case 'DELIVERED':
        await toDrop(t.id, s.k);
        await markDelivered(t.id, C[s.k].id, C[s.k].by, { goodQty: qty, damagedQty: 0, remarks: null, otp: await codeOf(t.id) });
        await release(t.id);
        break;
      case 'CLAIM':
        await toDrop(t.id, s.k);
        await markDelivered(t.id, C[s.k].id, C[s.k].by, { goodQty: qty - 6, damagedQty: 6, remarks: 'Six cartons crushed at the drop', otp: await codeOf(t.id) });
        await uploadPod(t.id, C[s.k].id, C[s.k].by, { lrNumber: await lrOf(t.id), photoUrl: null, remarks: 'Six cartons marked damaged on receipt' });
        await release(t.id);
        await acceptPod(t.id, sunrise.id, actor);
        await raiseClaim(t.id, sunrise.id, actor, { kind: 'DAMAGE', qty: 6, unitValue: 450, description: 'Six cartons crushed on arrival, photos attached to the POD' });
        break;
      default: {
        await finish(t.id, s.k, qty);
        if (s.stage === 'POD') break;
        if (s.stage === 'OVER_LIMIT') {
          await invoice(t.id, s.k, accountsBy);
          break;
        }
        await invoice(t.id, s.k, C[s.k].by, s.stage === 'QUERIED' ? 1500 : 0);
        if (s.stage === 'QUERIED')
          await queryInvoice(t.id, sunrise.id, actor, 'Detention of ₹1,500 was not agreed and no delay is logged. Please resend without it.');
        if (s.stage === 'APPROVED' || s.stage === 'PAID') await approveInvoice(t.id, sunrise.id, actor);
        if (s.stage === 'PAID') await payInvoice(t.id, sunrise.id, actor, 'UPI', `UPI4${String(31000000 + n * 7717).slice(0, 8)}0${String(n).padStart(2, '0')}`);
      }
    }
    if (NEEDS_DECISION.includes(s.stage)) decisions.add(t.id);
    if (s.d <= 0 && !['TRANSIT', 'HOLD', 'READY'].includes(s.stage)) await backdate(t.id, s.d, !NEEDS_DECISION.includes(s.stage), s.k === 'northstar' ? { pickup: [-2, -8].includes(s.d), delivery: [-2, -6].includes(s.d) } : {});
    return t;
  }

  // History, oldest first (each finishes before the next starts, so a truck is free again). Lane A: Chennai → Bengaluru, 32ft MXL.
  const history: Spec[] = [
    P('B', 'kaveri', -56, 8, 'MH12QW8841', 'Ramesh K'),
    P('A', 'kaveri', -58, 15, 'TN10AZ2210', 'Murugan V'),
    P('A', 'deccan', -54, 14, 'TS09DF1001', 'Ravi G'),
    P('A', 'kaveri', -51, 16, 'KA22TT5120', 'Kumar S'),
    P('B', 'northstar', -49, 7, 'KA01NS2001', 'Suraj G'),
    P('A', 'northstar', -47, 14, 'KA01NS1001', 'Harish B'),
    P('C', 'northstar', -45, 5, 'KA01NS3001', 'Vikram H'),
    P('A', 'kaveri', -44, 13, 'TN09ZZ0007', 'Selvam P'),
    P('B', 'deccan', -42, 8, 'TS09DF2001', 'Bhaskar M'),
    P('A', 'sai', -40, 15, 'MH14SG5001', 'Sandeep J'),
    P('B', 'kaveri', -38, 9, 'MH12QW9902', 'Arumugam N'),
    P('A', 'kaveri', -36, 14, 'TN09BX4471', 'Anbu S'),
    P('C', 'kaveri', -34, 5, 'TN11CC9087', 'Dinesh M'),
    P('A', 'deccan', -33, 15, 'TS09DF1002', 'Srinu P'),
    P('B', 'northstar', -31, 8, 'KA01NS2002', 'Naveen P'),
    P('A', 'kaveri', -29, 14, 'TN09YY0042', 'Karthik R'),
    P('A', 'northstar', -26, 13, 'KA01NS1002', 'Mohan L'),
    P('B', 'kaveri', -24, 8, 'MH12QW8841', 'Ramesh K'),
    P('A', 'kaveri', -22, 15, 'KA22TT5120', 'Kumar S', 'APPROVED'), // approved, unpaid, past due: the reminder is available
    P('C', 'northstar', -20, 6, 'KA01NS3001', 'Vikram H'),
    P('A', 'kaveri', -18, 14, 'TN10AZ2210', 'Murugan V'),
    P('B', 'deccan', -17, 7, 'TS09DF2002', 'Venkat R'),
    P('A', 'northstar', -15, 14, 'KA01NS1001', 'Harish B', 'SENT'), // invoice for the shipper to approve
    P('B', 'kaveri', -13, 8, 'MH12QW9902', 'Arumugam N'),
    P('A', 'kaveri', -12, 14, 'TN09BX4471', 'Anbu S'),
    P('C', 'kaveri', -11, 5, 'TN09LM3321', 'Prakash D'),
    P('A', 'kaveri', -10, 14, 'TN10AZ2210', 'Murugan V'),
    P('A', 'deccan', -9, 14, 'TS09DF1001', 'Ravi G', 'APPROVED'),
    P('B', 'northstar', -8, 8, 'KA01NS2001', 'Suraj G'),
    P('A', 'kaveri', -7, 14, 'TN09BX4471', 'Ramesh K', 'QUERIED'),
    P('C', 'northstar', -6, 5, 'KA01NS3001', 'Vikram H', 'SENT'),
    P('A', 'kaveri', -5, 14, 'TN09YY0042', 'Karthik R', 'OVER_LIMIT'),
    P('A', 'kaveri', -4, 14, 'KA22TT5120', 'Kumar S', 'CLAIM'),
    P('B', 'kaveri', -4, 8, 'MH12QW8841', 'Ramesh K', 'POD'),
    P('A', 'kaveri', -3, 14, 'TN09BX4471', 'Anbu S', 'DELIVERED'),
    P('A', 'northstar', -2, 13, 'KA01NS1002', 'Mohan L', 'POD'),
  ];
  history.sort((a, b) => a.d - b.d);
  for (const s of history) await run(s);

  // A load a carrier lost the offer for (no answer in time) and one the shipper cancelled while offers were open.
  const cancelled = await book('A', -8, 14);
  await cancelTrip(cancelled.id, sunrise.id, actor, 'ORDER_CANCELLED', null);

  // On the road and coming up. Pune → Hyderabad pickups on day +6 use all six 32ft SXL trucks: nobody is free that day.
  const ahead: Spec[] = [
    { l: 'A', k: 'kaveri', d: -2, t: 14, stage: 'HOLD', truck: 'KA22TT5120', driver: 'Kumar S' },
    { l: 'A', k: 'kaveri', d: -1, t: 15, stage: 'TRANSIT', truck: 'TN10AZ2210', driver: 'Murugan V', advance: true },
    { l: 'A', k: 'deccan', d: -1, t: 14, stage: 'TRANSIT', truck: 'TS09DF1001', driver: 'Ravi G' },
    { l: 'B', k: 'kaveri', d: -1, t: 8, stage: 'AT_DROP', truck: 'MH12QW8841', driver: 'Ramesh K' },
    { l: 'A', k: 'kaveri', d: 0, t: 14, stage: 'READY', truck: 'TN09BX4471', driver: 'Anbu S' },
    { l: 'A', k: 'northstar', d: 0, t: 13, stage: 'READY', truck: 'KA01NS1001', driver: 'Harish B' },
    { l: 'C', k: 'kaveri', d: 0, t: 5, stage: 'READY', truck: 'TN11CC9087', driver: 'Dinesh M' },
    { l: 'A', k: 'kaveri', d: 1, t: 14, stage: 'ASSIGNED', truck: 'TN09KV6105', driver: 'Bala T' },
    { l: 'A', k: 'kaveri', d: 2, t: 14, stage: 'WON' }, // won: the carrier still has to assign a truck
    { l: 'C', k: 'northstar', d: 2, t: 5, stage: 'ASSIGNED', truck: 'KA01NS3001', driver: 'Vikram H' },
    { l: 'A', k: 'deccan', d: 3, t: 15, stage: 'ASSIGNED', truck: 'TS09DF1002', driver: 'Srinu P' },
    { l: 'A', k: 'sai', d: 3, t: 14, stage: 'ASSIGNED', truck: 'MH14SG5001', driver: 'Sandeep J' },
    { l: 'B', k: 'kaveri', d: 6, t: 9, stage: 'ASSIGNED', truck: 'MH12QW9902', driver: 'Arumugam N' },
    { l: 'B', k: 'northstar', d: 6, t: 8, stage: 'ASSIGNED', truck: 'KA01NS2001', driver: 'Suraj G' },
    { l: 'B', k: 'northstar', d: 6, t: 8, stage: 'ASSIGNED', truck: 'KA01NS2002', driver: 'Naveen P' },
    { l: 'B', k: 'deccan', d: 6, t: 8, stage: 'ASSIGNED', truck: 'TS09DF2001', driver: 'Bhaskar M' },
    { l: 'B', k: 'deccan', d: 6, t: 7, stage: 'ASSIGNED', truck: 'TS09DF2002', driver: 'Venkat R' },
  ];
  for (const s of ahead) await run(s);

  // Open items: load offers waiting for a carrier (fresh deadlines), and one broadcast with quotes to award.
  const o1 = await book('A', 4, 14, 36); // Kaveri, cheapest
  const o2 = await book('B', 3, 8, 30); // Kaveri
  const o3 = await book('C', 4, 5, 20); // NorthStar, cheapest
  for (const t of [o1, o2, o3]) decisions.add(t.id);
  const bc = await book('C', 7, 5, 24, 'BROADCAST');
  await acceptContractRate(bc.id, C.northstar.id, C.northstar.userId);
  await acceptContractRate(bc.id, C.kaveri.id, C.kaveri.userId);
  await submitQuote(bc.id, C.sai.id, C.sai.userId, {
    amount: 17600,
    includes: 'Freight, loading help and one hour of waiting',
    truckTypeOffered: L19,
    canPickupAt: day(7),
    validUntil: hours(48),
    transitDays: 1,
    note: 'Truck is back from Pune the day before',
  });
  decisions.add(bc.id);

  // ---------- capacity the shipper has set (shown on the booking page and the chat card) ----------
  // A monthly total per carrier across all routes, and one lane commitment tighter than Kaveri's total.
  // Kaveri carries most demo trips this month, so its limits leave room above what the seed itself books.
  for (const [k, limit] of [['kaveri', 40], ['northstar', 12], ['deccan', 10], ['sai', 8]] as const)
    await prisma.shipperCarrier.update({ where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: co[k].id } }, data: { monthlyShipmentLimit: limit } });
  await prisma.capacityCommitment.create({
    data: { shipperId: sunrise.id, carrierId: co.kaveri.id, origin: 'Chennai', destination: 'Bengaluru', truckType: MXL, unit: 'SHIPMENTS', period: 'MONTHLY', minQty: 6, maxQty: 28, validFrom: day(-60), validTo: day(60), allowExtra: false },
  });

  // ---------- notifications: only the ones asking for a decision stay unread ----------
  const ASKS = ['LOAD_OFFER', 'QUOTES_RECEIVED', 'QUOTE_RECEIVED', 'CLAIM_RAISED', 'INVOICE_QUERIED', 'EXCEPTION', 'ADVANCE', 'DRIVER_ADVANCE', 'INVOICE', 'TRUCK_NEEDED', 'POD'];
  const mine = { in: sunriseTrips };
  const read = await prisma.notification.updateMany({
    where: {
      readAt: null,
      OR: [
        { createdAt: { lt: hours(-48) } },
        { tripId: mine, kind: { notIn: ASKS } },
        { tripId: { in: sunriseTrips.filter((id) => !decisions.has(id)) } },
      ],
    },
    data: { readAt: new Date() },
  });
  // Driver app logins for two Kaveri drivers: Murugan V (on the road now) and Bala T (assigned, picks up tomorrow).
  // Sign in with the phone number and Demo@123.
  for (const name of ['Murugan V', 'Bala T']) {
    const drv = await driverOf('kaveri', name);
    const data = { name: drv.name, phone: drv.phone, role: 'DRIVER', roles: [] as string[], companyId: drv.carrierId, passwordHash: await hashPassword('Demo@123'), isActive: true, inviteToken: null, inviteExpiresAt: null };
    await prisma.user.upsert({ where: { driverId: drv.id }, update: data, create: { ...data, driverId: drv.id } });
  }

  // ---------- driver app money: old accounts settled, expenses, a leave request ----------
  const murugan = await driverOf('kaveri', 'Murugan V');
  const bala = await driverOf('kaveri', 'Bala T');
  const kaveriDone = await prisma.driverSettlement.findMany({
    where: { carrierId: co.kaveri.id, allowanceFixedAt: { not: null }, trip: { reference: { startsWith: DEMO } } },
    include: { trip: { select: { deliveredAt: true } } },
    orderBy: { trip: { deliveredAt: 'asc' } },
  });
  // Every account is settled except each driver's latest delivered trip, which stays open (pending).
  const latest = new Map<string, string>();
  for (const st of kaveriDone) latest.set(st.driverId, st.id);
  for (const st of kaveriDone) {
    if (latest.get(st.driverId) === st.id) continue;
    await prisma.$transaction((tx) => recalc(tx, st.id));
    await prisma.driverSettlement.update({
      where: { id: st.id },
      data: { status: 'SETTLED', balanceMode: 'UPI', balanceRef: 'DEMO-UTR-' + st.id.slice(-6).toUpperCase(), settledById: C.kaveri.userId, settledAt: st.trip.deliveredAt ?? new Date() },
    });
  }
  // A 1x1 picture stands in for a receipt photo.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const expense = async (driverId: string, tripId: string, type: string, amount: number, note: string, status: 'PENDING' | 'APPROVED') => {
    const st = await prisma.driverSettlement.upsert({
      where: { tripId_driverId: { tripId, driverId } },
      create: { carrierId: co.kaveri.id, tripId, driverId },
      update: {},
    });
    const drvUser = await prisma.user.findFirstOrThrow({ where: { driverId } });
    const e = await prisma.driverExpense.create({
      data: { carrierId: co.kaveri.id, driverId, settlementId: st.id, tripId, type, amount, note, createdById: drvUser.id, status, source: 'DRIVER', ...(status === 'APPROVED' ? { decidedById: C.kaveri.userId, decidedAt: new Date() } : {}) },
    });
    const key = await storage.save(png, '.png');
    const f = await prisma.fileUpload.create({
      data: { companyId: co.kaveri.id, ownerType: 'DRIVER_EXPENSE', ownerId: e.id, docKey: 'receipt', fileName: 'receipt.png', mimeType: 'image/png', size: png.length, storageKey: key, uploadedById: drvUser.id },
    });
    await prisma.driverExpense.update({ where: { id: e.id }, data: { receiptFileId: f.id } });
    if (st.status !== 'SETTLED') await prisma.$transaction((tx) => recalc(tx, st.id));
  };
  const muruganOpen = await prisma.trip.findMany({ where: { carrierId: co.kaveri.id, driverId: murugan.id, status: 'IN_TRANSIT', reference: { startsWith: DEMO } } });
  const muruganDone = kaveriDone.filter((x) => x.driverId === murugan.id).map((x) => ({ id: x.tripId }));
  if (muruganOpen[0]) await expense(murugan.id, muruganOpen[0].id, 'DIESEL', 2400, 'Diesel at Krishnagiri', 'PENDING');
  const lastDone = muruganDone[muruganDone.length - 1];
  if (lastDone) await expense(murugan.id, lastDone.id, 'TOLL', 850, 'Toll plazas on the way', 'APPROVED');
  const balaTrip = await prisma.trip.findFirst({ where: { carrierId: co.kaveri.id, driverId: bala.id, reference: { startsWith: DEMO } }, orderBy: { pickupDate: 'asc' } });
  if (balaTrip) await expense(bala.id, balaTrip.id, 'FOOD', 320, 'Food at the dhaba', 'PENDING');
  const balaUser = await prisma.user.findFirstOrThrow({ where: { driverId: bala.id } });
  await prisma.driverLeave.create({
    data: { carrierId: co.kaveri.id, driverId: bala.id, fromDate: day(14), toDate: day(15), reason: `${LEAVE_NOTE}: family function`, createdById: balaUser.id, status: 'PENDING', requestedBy: 'DRIVER' },
  });

  const left = await prisma.notification.groupBy({ by: ['kind'], where: { readAt: null, tripId: mine }, _count: true });
  const unread = left.reduce((a, x) => a + x._count, 0);
  console.log('Unread by kind:', left.map((x) => `${x.kind} ${x._count}`).join(', '));
  console.log(`Demo data ready: ${n} Sunrise trips (60 days of history, 10 ahead), fleets for 4 carriers. Notifications marked read: ${read.count}, left unread: ${unread}.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
