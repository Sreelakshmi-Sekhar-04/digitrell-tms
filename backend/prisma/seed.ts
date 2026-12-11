/**
 * Development and test seed. Safe to re-run: it upserts by email / company name / natural keys.
 *
 * Test logins (local development and Playwright only; never use in production):
 *   anita@sunrisefoods.test   / Shipper@123   Logistics head (approver, up to ₹2,00,000), Sunrise Foods (shipper)
 *   karthik@sunrisefoods.test / Shipper@123   Booking executive (cannot approve), Sunrise Foods (shipper)
 *   priya@sunrisefoods.test   / Shipper@123   Approver up to ₹40,000, Sunrise Foods (tests the approval limit)
 *   inactive@sunrisefoods.test/ Shipper@123   Deactivated user — login must fail
 *   meera@coastalpaints.test  / Shipper@123   Logistics head, Coastal Paints (a second shipper, for data-isolation tests)
 *   vijay@kaveri.test         / Carrier@123   Owner, Kaveri Roadlines (carrier); also holds Traffic Manager
 *   divya@kaveri.test         / Carrier@123   Traffic Manager, Kaveri Roadlines
 *   suresh@kaveri.test        / Carrier@123   Accounts, Kaveri Roadlines
 *   inactive@kaveri.test      / Carrier@123   Deactivated carrier user — login must fail
 *   arjun@northstar.test      / Carrier@123   Owner, NorthStar Logistics (a second carrier, for data-isolation tests)
 *
 * Portal logins (docs/portals/PLAN.md):
 *   ramesh.driver@kaveri.test     / Driver@123     Driver portal: Ramesh K (Kaveri)
 *   murugan.driver@kaveri.test    / Driver@123     Driver portal: Murugan V (Kaveri)
 *   harish.driver@northstar.test  / Driver@123     Driver portal: Harish B (NorthStar, for isolation tests)
 *   receiving@freshmart.test      / Consignee@123  Consignee portal: FreshMart Retail (Sunrise Foods' consignee)
 *   stores@metrowholesale.test    / Consignee@123  Consignee portal: Metro Wholesale (Sunrise Foods' consignee)
 *   depot@cbepaints.test          / Consignee@123  Consignee portal: Coimbatore Paint Depot (Coastal Paints' consignee)
 *
 * Carrier sample data (Kaveri): 5 trucks (one expiring, one blocked), 3 drivers (one blocked), 4 rate cards
 * (one expired), company profile and LR series KR from 482.
 */
import 'dotenv/config';
import { PrismaClient, CompanyType, Prisma } from '@prisma/client';
import { hashPassword } from '../src/lib/password';
import { DEFAULT_AUTONOMY } from '../src/modules/policies/policy.constants';
import { DEFAULT_CARRIER_AUTONOMY } from '../src/constants/carrier.constants';
import { seedVehicleMasters } from './master-data';
import { gstinCheckChar } from '../src/lib/tax-ids';

const prisma = new PrismaClient();

async function company(name: string, type: CompanyType, phone?: string) {
  const existing = await prisma.company.findFirst({ where: { name } });
  return existing ?? prisma.company.create({ data: { name, type, phone } });
}

async function user(
  companyId: string,
  email: string,
  name: string,
  role: string,
  password: string,
  extra: {
    phone?: string;
    isActive?: boolean;
    approvalLimit?: number;
    roles?: string[];
    driverId?: string;
    consigneeId?: string;
  } = {},
) {
  const passwordHash = await hashPassword(password);
  const data = {
    name,
    role,
    companyId,
    passwordHash,
    isActive: extra.isActive ?? true,
    roles: extra.roles ?? [],
    driverId: extra.driverId ?? null,
    consigneeId: extra.consigneeId ?? null,
    approvalLimit: extra.approvalLimit != null ? new Prisma.Decimal(extra.approvalLimit) : null,
  };
  return prisma.user.upsert({ where: { email }, update: data, create: { email, phone: extra.phone, ...data } });
}

async function address(
  companyId: string,
  a: {
    name: string;
    city: string;
    line1: string;
    kind: string;
    contactName?: string;
    contactPhone?: string;
    hours?: string;
  },
) {
  return prisma.address.upsert({
    where: { companyId_name: { companyId, name: a.name } },
    update: a,
    create: { companyId, ...a },
  });
}

// The budget is entered on each booking, not on the lane.
async function lane(
  shipperId: string,
  origin: string,
  destination: string,
  truckType: string,
  awardRule: string,
  carrierIds: string[],
) {
  const l = await prisma.lane.upsert({
    where: { shipperId_origin_destination_truckType: { shipperId, origin, destination, truckType } },
    update: { awardRule },
    create: { shipperId, origin, destination, truckType, awardRule },
  });
  await prisma.laneCarrier.deleteMany({ where: { laneId: l.id } });
  await prisma.laneCarrier.createMany({ data: carrierIds.map((carrierId) => ({ laneId: l.id, carrierId })) });
  return l;
}

/** A carrier in a shipper's carrier master, with the shipper's own contact details for it. */
async function listCarrier(
  shipperId: string,
  carrierId: string,
  details: Prisma.ShipperCarrierUncheckedCreateInput extends infer T
    ? Omit<T & object, 'shipperId' | 'carrierId'>
    : never,
) {
  await prisma.shipperCarrier.upsert({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    update: details,
    create: { shipperId, carrierId, ...details },
  });
}

type Rate = [
  origin: string,
  destination: string,
  truckType: string,
  rate: number,
  detentionPerDay: number | null,
  transitDays: number | null,
];

/** A carrier's rate card for a shipper (replaces its lines, so re-running the seed is safe). */
async function rateCard(shipperId: string, carrierId: string, validTo: string | null, rates: Rate[]) {
  const card = await prisma.rateCard.upsert({
    where: { shipperId_carrierId: { shipperId, carrierId } },
    update: { validTo: validTo ? new Date(`${validTo}T00:00:00.000Z`) : null },
    create: { shipperId, carrierId, validTo: validTo ? new Date(`${validTo}T00:00:00.000Z`) : null },
  });
  await prisma.rateCardLine.deleteMany({ where: { rateCardId: card.id } });
  await prisma.rateCardLine.createMany({
    data: rates.map(([origin, destination, truckType, rate, det, days]) => ({
      rateCardId: card.id,
      origin,
      destination,
      truckType,
      rate: new Prisma.Decimal(rate),
      detentionPerDay: det != null ? new Prisma.Decimal(det) : null,
      freeHours: det != null ? 4 : null,
      transitDays: days,
    })),
  });
}

/** A date `days` from today (midnight UTC), so seeded expiry states stay right whenever the seed runs. */
const fromToday = (days: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};

/** LR settings printed on every LR of a carrier: conditions of carriage, booking branch, default risk. */
const lrSettings = (bookingBranch: string) => ({
  bookingBranch,
  defaultRisk: 'OWNER_RISK',
  terms: [
    "1. The goods are carried at the owner's risk unless the LR says otherwise.",
    '2. The carrier is not liable for loss or damage caused by act of God, accident beyond its control, or defective packing.',
    '3. Claims for shortage or damage must be made in writing within 7 days of delivery, with this LR and the invoice.',
    '4. Detention beyond the free loading and unloading time is charged as agreed with the consignor.',
    "5. The carrier has a lien on the goods for unpaid freight and charges. All disputes are subject to the courts at the carrier's booking branch.",
  ].join('\n'),
});

/**
 * Carrier sample data from the approved design (Fleet and rates): Kaveri's trucks, drivers, rate
 * cards, profile and LR series. One truck and one driver are blocked on purpose to show the rules.
 */
async function carrierFleetAndRates(kaveriId: string, northstarId: string, sunriseId: string) {
  const drivers = [
    {
      carrierId: kaveriId,
      name: 'Ramesh K',
      phone: '+919800000121',
      licenceNumber: 'MH1220150045678',
      licenceClass: 'HGV',
      licenceState: 'Maharashtra',
      licenceIssueDate: fromToday(-3100),
      associationType: 'EMPLOYEE',
      licenceExpiry: fromToday(1200),
      language: 'hi',
      upiId: 'ramesh.k@okaxis',
      upiVerifiedAt: new Date(),
    },
    {
      carrierId: kaveriId,
      name: 'Murugan V',
      phone: '+919800000108',
      licenceNumber: 'TN0920190012345',
      licenceClass: 'EHV',
      licenceState: 'Tamil Nadu',
      licenceIssueDate: fromToday(-1900),
      associationType: 'OWNER_DRIVER',
      licenceExpiry: fromToday(500),
      language: 'ta',
      upiId: 'murugan.v@oksbi',
      upiVerifiedAt: null,
    },
    {
      carrierId: kaveriId,
      name: 'Selvam P',
      phone: '+919800000131',
      licenceNumber: 'TN1020100098765',
      licenceClass: 'HGV',
      licenceState: 'Tamil Nadu',
      licenceIssueDate: fromToday(-4600),
      associationType: 'CONTRACT',
      licenceExpiry: fromToday(-20),
      language: 'ta',
      upiId: null,
      upiVerifiedAt: null,
    },
    {
      carrierId: northstarId,
      name: 'Harish B',
      phone: '+919800000141',
      licenceNumber: 'KA0120180011111',
      licenceClass: 'HGV',
      licenceState: 'Karnataka',
      licenceIssueDate: fromToday(-2200),
      associationType: 'HIRED',
      licenceExpiry: fromToday(900),
      language: 'kn',
      upiId: null,
      upiVerifiedAt: null,
    },
  ];
  const ids: Record<string, string> = {};
  for (const d of drivers) {
    const row = await prisma.driver.upsert({ where: { phone: d.phone }, update: d, create: d });
    ids[d.name] = row.id;
  }

  const truck = (
    number: string,
    truckType: string,
    ownership: string,
    docs: [number, number, number, number, number],
    extra: Record<string, unknown> = {},
  ) => ({
    number,
    truckType,
    ownership,
    carrierId: kaveriId,
    rcExpiry: fromToday(docs[0]),
    insuranceExpiry: fromToday(docs[1]),
    permitExpiry: fromToday(docs[2]),
    fitnessExpiry: fromToday(docs[3]),
    pucExpiry: fromToday(docs[4]),
    ...extra,
  });
  const trucks = [
    // Design: insurance expires in a few days → "Expiring".
    truck('TN09BX4471', '32ft MXL', 'OWN', [2000, 3, 300, 480, 120], {
      make: 'Tata Signa 3518',
      capacityKg: new Prisma.Decimal(18000),
    }),
    truck('TN10AZ2210', '32ft MXL', 'ATTACHED', [1800, 210, 400, 60 + 365, 150], {
      make: 'Ashok Leyland 3520',
      capacityKg: new Prisma.Decimal(18000),
      ownerName: 'Senthil Transports',
      ownerPhone: '+919800000151',
      usualDriverId: ids['Murugan V'],
    }),
    truck('MH12QW8841', '32ft SXL', 'OWN', [1500, 80, 260, 270, 90], {
      make: 'Eicher Pro 3015',
      capacityKg: new Prisma.Decimal(9000),
      usualDriverId: ids['Ramesh K'],
    }),
    truck('KA22TT5120', '32ft MXL', 'OWN', [2200, 300, 500, 400, 200], {
      make: 'BharatBenz 3523R',
      capacityKg: new Prisma.Decimal(19000),
    }),
    // Permit expired → "Blocked" until renewed.
    truck('TN11CC9087', '19ft', 'OWN', [1400, 120, -5, 200, 60], {
      make: 'Tata 1512',
      capacityKg: new Prisma.Decimal(7000),
    }),
  ];
  for (const t of trucks) await prisma.truck.upsert({ where: { number: t.number }, update: t, create: t });
  const ns = truck('KA01NS1001', '32ft MXL', 'OWN', [2000, 300, 300, 300, 300]);
  await prisma.truck.upsert({
    where: { number: ns.number },
    update: { ...ns, carrierId: northstarId },
    create: { ...ns, carrierId: northstarId },
  });

  const rates = [
    {
      shipperId: sunriseId,
      origin: 'Chennai',
      destination: 'Bengaluru',
      truckType: '32ft MXL',
      rate: 42500,
      bandPct: 5,
      tripCost: 38000,
      validFrom: fromToday(-60),
      validTo: fromToday(305),
    },
    {
      shipperId: null,
      origin: 'Pune',
      destination: 'Hyderabad',
      truckType: '32ft SXL',
      rate: 37000,
      bandPct: 7,
      tripCost: 33000,
      validFrom: fromToday(-30),
      validTo: fromToday(335),
    },
    {
      shipperId: sunriseId,
      origin: 'Chennai',
      destination: 'Vijayawada',
      truckType: '32ft SXL',
      rate: 36500,
      bandPct: 5,
      tripCost: 32500,
      validFrom: fromToday(-10),
      validTo: fromToday(170),
    },
    // Ended last month: kept for history, never used for quotes.
    {
      shipperId: sunriseId,
      origin: 'Chennai',
      destination: 'Madurai',
      truckType: '14ft',
      rate: 16000,
      bandPct: 5,
      tripCost: null,
      validFrom: fromToday(-400),
      validTo: fromToday(-35),
    },
  ];
  for (const r of rates) {
    const key = {
      carrierId: kaveriId,
      shipperId: r.shipperId,
      origin: r.origin,
      destination: r.destination,
      truckType: r.truckType,
    };
    const data = {
      ...key,
      rate: new Prisma.Decimal(r.rate),
      bandPct: new Prisma.Decimal(r.bandPct),
      tripCost: r.tripCost != null ? new Prisma.Decimal(r.tripCost) : null,
      validFrom: r.validFrom,
      validTo: r.validTo,
    };
    const existing = await prisma.carrierRate.findFirst({ where: key });
    if (existing) await prisma.carrierRate.update({ where: { id: existing.id }, data });
    else await prisma.carrierRate.create({ data });
  }

  await prisma.company.update({
    where: { id: kaveriId },
    data: {
      address: '14, Transport Nagar, Madhavaram, Chennai 600110',
      gstin: '33AAKFK1234M1Z8',
      pan: 'AAKFK1234M',
      gstOption: 'RCM',
      tdsDeclared: true,
      tdsDeclaredAt: new Date(),
      bankAccountName: 'Kaveri Roadlines',
      bankAccountNo: '50200012345678',
      bankIfsc: 'HDFC0001234',
    },
  });
  // LRs up to KR-000481 already issued (design shows KR-000482 next), so the prefix is locked.
  await prisma.lrSeries.upsert({
    where: { carrierId: kaveriId },
    update: lrSettings('Chennai'),
    create: { carrierId: kaveriId, prefix: 'KR', nextNumber: 482, ...lrSettings('Chennai') },
  });
}

async function main() {
  await seedVehicleMasters(prisma);
  const sunrise = await company('Sunrise Foods Pvt Ltd', 'SHIPPER');
  const coastal = await company('Coastal Paints', 'SHIPPER');
  // The consignor's tax details printed on the LR (sample values: check digit valid, state = Maharashtra).
  const sunrisePan = 'AAECS4821K';
  const sunriseGstin14 = `27${sunrisePan}1Z`;
  await prisma.company.update({
    where: { id: sunrise.id },
    data: {
      pan: sunrisePan,
      gstin: `${sunriseGstin14}${gstinCheckChar(sunriseGstin14)}`,
      address: 'Plot 22, MIDC Chakan Industrial Area, Pune, Maharashtra 410501',
    },
  });
  // Carriers number their own LRs; any old shipper-keyed series rows are removed.
  await prisma.lrSeries.deleteMany({ where: { carrierId: { in: [sunrise.id, coastal.id] } } });
  const kaveri = await company('Kaveri Roadlines', 'CARRIER', '+919800000101');
  const northstar = await company('NorthStar Logistics', 'CARRIER', '+919800000102');
  const deccan = await company('Deccan Freight Carriers', 'CARRIER', '+919800000103');
  const sai = await company('Sai Ganesh Transport', 'CARRIER', '+919800000104');
  for (const [c, prefix] of [
    [northstar, 'NSL'],
    [deccan, 'DFC'],
    [sai, 'SGT'],
  ] as const) {
    const branch = prefix === 'NSL' ? 'Bengaluru' : prefix === 'DFC' ? 'Hyderabad' : 'Coimbatore';
    await prisma.lrSeries.upsert({
      where: { carrierId: c.id },
      update: lrSettings(branch),
      create: { carrierId: c.id, prefix, ...lrSettings(branch) },
    });
  }

  await user(sunrise.id, 'anita@sunrisefoods.test', 'Anita Rao', 'LOGISTICS_HEAD', 'Shipper@123', {
    phone: '+919800000001',
    approvalLimit: 200000,
  });
  await user(sunrise.id, 'karthik@sunrisefoods.test', 'Karthik S', 'BOOKING_EXECUTIVE', 'Shipper@123', {
    phone: '+919800000002',
  });
  await user(sunrise.id, 'priya@sunrisefoods.test', 'Priya Nair', 'APPROVER', 'Shipper@123', {
    phone: '+919800000003',
    approvalLimit: 40000,
  });
  await user(sunrise.id, 'inactive@sunrisefoods.test', 'Former Employee', 'BOOKING_EXECUTIVE', 'Shipper@123', {
    isActive: false,
  });
  await user(coastal.id, 'meera@coastalpaints.test', 'Meera Pillai', 'LOGISTICS_HEAD', 'Shipper@123', {
    phone: '+919800000201',
    approvalLimit: 100000,
  });
  await user(kaveri.id, 'vijay@kaveri.test', 'Vijay Kumar', 'OWNER', 'Carrier@123', {
    phone: '+919800000101',
    roles: ['TRAFFIC_MANAGER'],
  });
  await user(kaveri.id, 'divya@kaveri.test', 'Divya R', 'TRAFFIC_MANAGER', 'Carrier@123', { phone: '+919800000111' });
  await user(kaveri.id, 'suresh@kaveri.test', 'Suresh M', 'ACCOUNTS', 'Carrier@123', { phone: '+919800000112' });
  await user(kaveri.id, 'inactive@kaveri.test', 'Former Driver Desk', 'TRAFFIC_MANAGER', 'Carrier@123', {
    isActive: false,
  });
  await user(northstar.id, 'arjun@northstar.test', 'Arjun Mehta', 'OWNER', 'Carrier@123', { phone: '+919800000102' });

  await address(sunrise.id, {
    name: 'Ambattur DC',
    city: 'Chennai',
    line1: 'Plot 14, SIDCO Industrial Estate, Ambattur',
    kind: 'PICKUP',
    contactName: 'Selvam',
    contactPhone: '+919400000010',
    hours: '08:00–20:00',
  });
  await address(sunrise.id, {
    name: 'Hosur Plant',
    city: 'Bengaluru',
    line1: 'SIPCOT Phase 2, Hosur Road',
    kind: 'BOTH',
    contactName: 'Gate office',
    contactPhone: '+918000000055',
    hours: '24 h',
  });
  await address(sunrise.id, {
    name: 'Chakan Warehouse',
    city: 'Pune',
    line1: 'Gat 112, Chakan MIDC',
    kind: 'PICKUP',
    contactName: 'Prakash',
    contactPhone: '+919400000020',
  });
  await address(sunrise.id, {
    name: 'Medchal DC',
    city: 'Hyderabad',
    line1: 'Survey 45, Medchal Industrial Area',
    kind: 'DROP',
    contactName: 'Ravi',
    contactPhone: '+919400000030',
  });
  await address(coastal.id, { name: 'Kochi Depot', city: 'Kochi', line1: 'Kalamassery Industrial Area', kind: 'BOTH' });

  // Carrier master: each shipper's own record of the carriers it works with.
  await listCarrier(sunrise.id, kaveri.id, {
    contactName: 'Vijay Kumar',
    contactPhone: '+919800000101',
    email: 'ops@kaveri.test',
    city: 'Chennai',
    address: '12, Transport Nagar, Madhavaram',
    gstin: '33AABCK1234F1Z5',
    pan: 'AABCK1234F',
  });
  await listCarrier(sunrise.id, northstar.id, {
    contactName: 'Imran Shaikh',
    contactPhone: '+919800000112',
    email: 'bookings@northstar.test',
    city: 'Bengaluru',
    gstin: '29AACCN5678K1Z2',
  });
  await listCarrier(sunrise.id, deccan.id, {
    contactName: 'Ramesh Goud',
    contactPhone: '+919800000113',
    city: 'Hyderabad',
    notes: 'Slow with PODs; follow up after delivery.',
  });
  await listCarrier(sunrise.id, sai.id, { contactName: 'Ganesh Pawar', city: 'Pune' });
  await listCarrier(coastal.id, deccan.id, {
    contactName: 'Ramesh Goud',
    contactPhone: '+919800000113',
    city: 'Hyderabad',
  });

  // Shipper-only carrier extras (display only: priority never changes who is offered the load).
  await prisma.shipperCarrier.update({
    where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: kaveri.id } },
    data: {
      freightPoNumber: 'FPO-2026-0417',
      priority: 'PREFERRED',
      internalNote: 'Reliable on Chennai-Bengaluru; call Vijay directly for urgent loads.',
    },
  });
  await prisma.shipperCarrier.update({
    where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: northstar.id } },
    data: { priority: 'NORMAL' },
  });
  await prisma.shipperCarrier.update({
    where: { shipperId_carrierId: { shipperId: sunrise.id, carrierId: sai.id } },
    data: { priority: 'BACKUP', internalNote: 'Use only when the others pass.' },
  });

  await lane(sunrise.id, 'Chennai', 'Bengaluru', '32ft MXL', 'ASK', [kaveri.id, northstar.id, deccan.id, sai.id]);
  await lane(sunrise.id, 'Pune', 'Hyderabad', '32ft SXL', 'AUTO_LOWEST', [kaveri.id, northstar.id]);
  await lane(coastal.id, 'Kochi', 'Coimbatore', '19ft', 'ASK', [deccan.id]);

  // Agreed rates (₹ per trip, detention ₹ per day, transit days). Sai Ganesh has no rate card yet.
  // Kaveri's card ends in 21 days: shows the expiry alert in Master data and on Home.
  await rateCard(sunrise.id, kaveri.id, fromToday(21).toISOString().slice(0, 10), [
    ['Chennai', 'Bengaluru', '32ft MXL', 44500, 1500, 1],
    ['Pune', 'Hyderabad', '32ft SXL', 38500, 1200, 2],
  ]);
  await rateCard(sunrise.id, northstar.id, null, [
    ['Chennai', 'Bengaluru', '32ft MXL', 45200, 1500, 1],
    ['Pune', 'Hyderabad', '32ft SXL', 39000, null, 2],
  ]);
  await rateCard(sunrise.id, deccan.id, null, [['Chennai', 'Bengaluru', '32ft MXL', 43800, 1000, 2]]);
  await rateCard(coastal.id, deccan.id, null, [['Kochi', 'Coimbatore', '19ft', 21000, 800, 1]]);

  // Track records (owned by the carrier/tracking modules later). Sai Ganesh, Velan etc. invited later have none.
  const perf = [
    [kaveri.id, 22, 96, 1.2, 91],
    [northstar.id, 15, 93, 1.8, 88],
    [deccan.id, 13, 84, 3.5, 79],
    [sai.id, 14, 90, 2.1, 85],
  ] as const;
  for (const [carrierId, trips, onTimePct, podDays, acceptPct] of perf) {
    const data = { trips, onTimePct, podDays: new Prisma.Decimal(podDays), acceptPct };
    await prisma.carrierPerformance.upsert({ where: { carrierId }, update: data, create: { carrierId, ...data } });
  }

  for (const c of [sunrise, coastal]) {
    await prisma.shipperPolicy.upsert({
      where: { companyId: c.id },
      update: {},
      create: { companyId: c.id, autonomy: DEFAULT_AUTONOMY },
    });
  }

  await carrierFleetAndRates(kaveri.id, northstar.id, sunrise.id);

  for (const c of [kaveri, northstar, deccan, sai]) {
    await prisma.carrierPolicy.upsert({
      where: { companyId: c.id },
      update: {},
      create: { companyId: c.id, autonomy: DEFAULT_CARRIER_AUTONOMY },
    });
  }

  await portalLogins(sunrise.id, coastal.id, kaveri.id, northstar.id);

  console.log('Seed complete.');
}

/** Consignee master records and driver / consignee portal logins (realistic test data for each role). */
async function portalLogins(sunriseId: string, coastalId: string, kaveriId: string, northstarId: string) {
  const drop = (companyId: string, name: string) =>
    prisma.address.findUnique({ where: { companyId_name: { companyId, name } } });
  const consignee = async (
    shipperId: string,
    c: Omit<Prisma.ConsigneeUncheckedCreateInput, 'shipperId' | 'nameKey'>,
  ) => {
    const nameKey = c.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return prisma.consignee.upsert({
      where: { shipperId_nameKey: { shipperId, nameKey } },
      update: c,
      create: { ...c, shipperId, nameKey },
    });
  };
  const kochi = await drop(coastalId, 'Kochi Depot');
  // Real-format GSTINs: state code + PAN + entity number + 'Z' + the check character (never a made-up digit).
  const gstinOf = (stateCode: string, pan: string) => {
    const first14 = `${stateCode}${pan}1Z`;
    return `${first14}${gstinCheckChar(first14)}`;
  };
  const freshPan = 'AABCF4821K';
  const metroPan = 'AAAFM7305D';
  /** A delivery location is the shipper's own drop Address row tied to the consignee (idempotent by name). */
  const location = (
    consigneeId: string,
    a: {
      name: string;
      line1: string;
      area: string;
      city: string;
      district: string;
      state: string;
      postalCode: string;
    } & Record<string, string>,
  ) =>
    prisma.address.upsert({
      where: { companyId_name: { companyId: sunriseId, name: a.name } },
      update: { ...a, consigneeId, kind: 'DROP' },
      create: { companyId: sunriseId, kind: 'DROP', consigneeId, ...a },
    });

  const freshmart = await consignee(sunriseId, {
    name: 'FreshMart Retail Pvt Ltd',
    legalName: 'FreshMart Retail Private Limited',
    tradeName: 'FreshMart',
    businessType: 'Retail chain',
    gstRegType: 'REGULAR',
    gstin: gstinOf('36', freshPan),
    pan: freshPan,
    gstStateCode: '36',
    stateCode: '36',
    designation: 'Receiving manager',
    contactName: 'Sravani K',
    email: 'receiving@freshmart.test',
    phone: '+919500000301',
    line1: 'Plot 12, Road No. 3, Jubilee Hills',
    area: 'Jubilee Hills',
    city: 'Hyderabad',
    district: 'Hyderabad',
    state: 'Telangana',
    postalCode: '500033',
    paymentTerms: '30 days from invoice',
    deliveryWindow: 'Mon-Sat 08:00-18:00',
    deliveryNotes: 'Dock 3. Receiving 08:00–18:00. Carry two copies of the LR.',
  });
  const metro = await consignee(sunriseId, {
    name: 'Metro Wholesale Stores',
    legalName: 'Metro Wholesale Stores LLP',
    tradeName: 'Metro Wholesale',
    businessType: 'Wholesale',
    gstRegType: 'REGULAR',
    gstin: gstinOf('29', metroPan),
    pan: metroPan,
    gstStateCode: '29',
    stateCode: '29',
    designation: 'Stores head',
    contactName: 'Prakash Rao',
    email: 'stores@metrowholesale.test',
    phone: '+919500000302',
    line1: '45, 1st Main, Electronic City Phase 1',
    area: 'Electronic City',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    postalCode: '560100',
    paymentTerms: '45 days from invoice',
    deliveryWindow: 'Mon-Fri 09:00-17:00',
    deliveryNotes: 'Gate 2; call the stores desk 30 minutes before arrival.',
  });
  const medchalLoc = await location(freshmart.id, {
    name: 'Medchal DC',
    line1: 'Survey 45, Medchal Industrial Area',
    area: 'Medchal',
    city: 'Hyderabad',
    district: 'Medchal-Malkajgiri',
    state: 'Telangana',
    postalCode: '501401',
    contactName: 'Sravani K',
    contactPhone: '+919500000301',
    instructions: 'Dock 3. Receiving 08:00-18:00. Carry two copies of the LR.',
  });
  await location(freshmart.id, {
    name: 'FreshMart Kompally Store',
    line1: '8-2-120, Main Road, Kompally',
    area: 'Kompally',
    city: 'Hyderabad',
    district: 'Medchal-Malkajgiri',
    state: 'Telangana',
    postalCode: '500014',
    instructions: 'Rear service gate. Deliveries before 11:00 only.',
  });
  const hosurLoc = await location(metro.id, {
    name: 'Metro Hosur Store',
    line1: 'SIPCOT Phase 2, Hosur Road',
    area: 'SIPCOT',
    city: 'Hosur',
    district: 'Krishnagiri',
    state: 'Tamil Nadu',
    postalCode: '635126',
    contactName: 'Prakash Rao',
    contactPhone: '+919500000302',
    instructions: 'Gate 2; call the stores desk 30 minutes before arrival.',
  });
  await location(metro.id, {
    name: 'Metro Whitefield Store',
    line1: '17, ITPL Main Road, Whitefield',
    area: 'Whitefield',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    postalCode: '560066',
    instructions: 'Unloading bay B. Receiving 09:00-17:00.',
  });
  await prisma.consignee.update({ where: { id: freshmart.id }, data: { defaultAddressId: medchalLoc.id } });
  await prisma.consignee.update({ where: { id: metro.id }, data: { defaultAddressId: hosurLoc.id } });
  // Receiving contacts (idempotent: matched by consignee and name).
  const contact = async (
    consigneeId: string,
    c: { name: string; role: string; designation: string; phone: string; email?: string },
  ) => {
    const found = await prisma.consigneeContact.findFirst({ where: { consigneeId, name: c.name } });
    return found
      ? prisma.consigneeContact.update({ where: { id: found.id }, data: c })
      : prisma.consigneeContact.create({ data: { consigneeId, ...c } });
  };
  await contact(freshmart.id, {
    name: 'Sravani K',
    role: 'RECEIVING',
    designation: 'Receiving manager',
    phone: '+919500000301',
    email: 'receiving@freshmart.test',
  });
  await contact(freshmart.id, {
    name: 'Lakshmi N',
    role: 'ACCOUNTS',
    designation: 'Accounts executive',
    phone: '+919500000311',
  });
  await contact(metro.id, {
    name: 'Prakash Rao',
    role: 'RECEIVING',
    designation: 'Stores head',
    phone: '+919500000302',
    email: 'stores@metrowholesale.test',
  });
  // A master record without a login or tax registration: internal users can keep consignees without portal access.
  await consignee(sunriseId, {
    name: 'Deccan Bazaar',
    gstRegType: 'UNREGISTERED',
    gstin: null,
    pan: null,
    gstStateCode: null,
    stateCode: '36',
    contactName: 'Imran',
    phone: '+919500000303',
    city: 'Hyderabad',
    state: 'Telangana',
  });
  const cbe = await consignee(coastalId, {
    name: 'Coimbatore Paint Depot',
    contactName: 'Senthil',
    email: 'depot@cbepaints.test',
    phone: '+919500000304',
    city: 'Coimbatore',
    state: 'Tamil Nadu',
    defaultAddressId: kochi?.id ?? null,
  });
  await user(sunriseId, 'receiving@freshmart.test', 'Sravani K', 'CONSIGNEE', 'Consignee@123', {
    consigneeId: freshmart.id,
  });
  await user(sunriseId, 'stores@metrowholesale.test', 'Prakash Rao', 'CONSIGNEE', 'Consignee@123', {
    consigneeId: metro.id,
  });
  await user(coastalId, 'depot@cbepaints.test', 'Senthil', 'CONSIGNEE', 'Consignee@123', { consigneeId: cbe.id });

  const driver = (phone: string) => prisma.driver.findUniqueOrThrow({ where: { phone } });
  const ramesh = await driver('+919800000121');
  const murugan = await driver('+919800000108');
  const harish = await driver('+919800000141');
  await prisma.driver.update({ where: { id: ramesh.id }, data: { email: 'ramesh.driver@kaveri.test' } });
  await prisma.driver.update({ where: { id: murugan.id }, data: { email: 'murugan.driver@kaveri.test' } });
  await prisma.driver.update({ where: { id: harish.id }, data: { email: 'harish.driver@northstar.test' } });
  await user(kaveriId, 'ramesh.driver@kaveri.test', 'Ramesh K', 'DRIVER', 'Driver@123', { driverId: ramesh.id });
  await user(kaveriId, 'murugan.driver@kaveri.test', 'Murugan V', 'DRIVER', 'Driver@123', { driverId: murugan.id });
  await user(northstarId, 'harish.driver@northstar.test', 'Harish B', 'DRIVER', 'Driver@123', { driverId: harish.id });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
