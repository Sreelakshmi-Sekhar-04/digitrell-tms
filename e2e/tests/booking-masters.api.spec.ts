import { execFileSync, execSync } from 'child_process';
import path from 'path';
import { expect, test } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser, uniq } from './helpers';
import { refs, reportAt, tomorrow } from './trips.helpers';

type TruckTypeRow = { id: string; name: string; label: string; capacityMinKg: number | null; capacityMaxKg: number | null; capacityNote: string | null; capacity: string | null };
type BodyTypeRow = { id: string; name: string };

const BODY_TYPES = ['Open', 'Closed Body', 'Container', 'Box Body', 'Reefer', 'Flatbed', 'Platform', 'Trailer', 'Tipper', 'Tanker'];

/** The eight truck types asked for, by stored name: label, capacity in kg (min, max) and the text shown. */
const REQUIRED_TRUCKS: [string, string, number | null, number | null, string | null][] = [
  ['19ft', '19 ft (Eicher)', 7000, 7000, '7 T'],
  ['22ft container', '22 ft Container', 10000, 10000, '10 T'],
  ['32ft SXL', '32 ft SXL', 7000, 9000, '7–9 T'],
  ['32ft MXL', '32 ft MXL', 15000, 18000, '15–18 T'],
  ['12-wheel open', '12-Wheel Open', 25000, 25000, '25 T'],
  ['40ft trailer', '40 ft Trailer', 25000, 32000, '25–32 T'],
  ['20ft ISO container', '20 ft ISO Container (EXIM)', null, null, null],
  ['40ft ISO container', '40 ft ISO Container (EXIM)', null, null, null],
];
/** Older truck types: kept in the table for records that hold them, never offered for new ones. */
const OLDER_TRUCKS = ['14ft', '17ft', '20ft SXL', '22ft', '24ft'];

const backend = path.join(__dirname, '..', '..', 'backend');
const env = () => ({ ...process.env, DATABASE_URL: testDatabaseUrl() });
/** Runs the master-data seed against the test database, as `npm run seed:masters` does. */
const runSeed = () => execSync('npx ts-node prisma/master-data.ts', { cwd: backend, env: env(), stdio: 'pipe' }).toString();
/** Runs a few lines against the test database with the Prisma client (for changes no API makes). */
const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: backend,
    env: env(),
    stdio: 'pipe',
  }).toString();

async function vehicleTypes(client: Awaited<ReturnType<typeof asUser>>) {
  const res = await client.get('/vehicle-types');
  expect(res.status()).toBe(200);
  return (await res.json()) as { truckTypes: TruckTypeRow[]; bodyTypes: BodyTypeRow[] };
}

test.describe('Truck type and body type master data API', () => {
  test('lists every body type once, from the master table, for shippers and carriers', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const { bodyTypes } = await vehicleTypes(anita);
    expect(bodyTypes.map((b) => b.name)).toEqual(BODY_TYPES);
    expect(new Set(bodyTypes.map((b) => b.name.toLowerCase())).size).toBe(bodyTypes.length);

    const vijay = await asUser(request, USERS.carrier);
    expect((await vehicleTypes(vijay)).bodyTypes.map((b) => b.name)).toEqual(BODY_TYPES);
    expect((await request.get(`${API_URL}/vehicle-types`)).status()).toBe(401);
  });

  test('has the eight truck types with capacity as min/max kg; ISO containers have no fixed capacity', async ({ request }) => {
    const { truckTypes } = await vehicleTypes(await asUser(request, USERS.shipperHead));
    for (const [name, label, min, max, shown] of REQUIRED_TRUCKS) {
      const t = truckTypes.find((x) => x.name === name);
      expect(t, name).toBeTruthy();
      expect(t).toMatchObject({ label, capacityMinKg: min, capacityMaxKg: max, capacity: shown });
    }
    for (const iso of truckTypes.filter((t) => t.name.includes('ISO'))) expect(iso).toMatchObject({ capacityMinKg: null, capacityMaxKg: null, capacityNote: 'Based on configuration' });
    // Ranges are stored as two numbers, not as text.
    expect(truckTypes.find((t) => t.name === '40ft trailer')).toMatchObject({ capacityMinKg: 25000, capacityMaxKg: 32000 });
    // Older types are not offered for new records (records that hold one keep it).
    for (const name of OLDER_TRUCKS) expect(truckTypes.map((t) => t.name)).not.toContain(name);
    expect(new Set(truckTypes.map((t) => t.name)).size).toBe(truckTypes.length);
  });

  test('a booking saves the chosen body type; an unknown one is refused; it is optional', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const body = {
      pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL',
      materials: [{ name: 'Frozen peas', packageQty: 10, packageUnit: 'Cartons' }], weightTonnes: 12, sourcingMode: 'BROADCAST',
    };
    const bad = await anita.post('/bookings/preview', { ...body, bodyType: 'Spaceship' });
    expect(bad.status()).toBe(400);
    expect((await bad.json()).error.fields.bodyType).toBe('Choose a valid body type.');

    const preview = await anita.post('/bookings/preview', { ...body, bodyType: 'Reefer' });
    expect(preview.status(), await preview.text()).toBe(200);
    expect((await preview.json()).bodyType).toBe('Reefer');

    const res = await anita.post('/bookings', { ...body, bodyType: 'Reefer' });
    expect(res.status(), await res.text()).toBe(201);
    const { trip } = await (await anita.get(`/trips/${(await res.json()).trip.id}`)).json();
    expect(trip).toMatchObject({ truckType: '32ft MXL', bodyType: 'Reefer' });

    const plain = await anita.post('/bookings', body);
    expect(plain.status(), await plain.text()).toBe(201);
    expect((await (await anita.get(`/trips/${(await plain.json()).trip.id}`)).json()).trip.bodyType).toBeNull();
  });

  test('a new truck type from the master list is accepted by lanes, trucks and bookings', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const lane = await anita.post('/lanes', { origin: 'Madurai', destination: `Tuticorin ${uniq()}`, truckType: '40ft trailer', carrierIds: [] });
    expect([201, 400]).toContain(lane.status());
    if (lane.status() === 400) expect((await lane.json()).error.fields?.truckType).toBeUndefined();

    const vijay = await asUser(request, USERS.carrier);
    const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
    const docs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
    const truck = await vijay.post('/carrier/trucks', { number: `TN 69 Q ${1000 + Math.floor(Math.random() * 8999)}`, truckType: '20ft ISO container', ownership: 'OWN', ...docs });
    expect(truck.status(), await truck.text()).toBe(201);
    expect((await truck.json()).truck.truckType).toBe('20ft ISO container');

    const bad = await vijay.post('/carrier/trucks', { number: 'TN 69 Q 1234', truckType: '99ft Rocket', ownership: 'OWN', ...docs });
    expect((await bad.json()).error.fields.truckType).toBe('Choose a valid truck type.');
  });
});

test.describe('How to find a carrier: routes with and without carriers (API)', () => {
  test('a route with no trucks: lane info is ready with empty lists, and booking either way says why', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    // Nobody carries Chennai → Bengaluru in a 40 ft trailer: no lane, no rate card, no carrier records.
    const q = new URLSearchParams({ pickupAddressId: r.ambattur, dropAddressId: r.hosur, truckType: '40ft trailer', pickupDate: tomorrow() });
    const info = await (await anita.get(`/bookings/lane-info?${q}`)).json();
    expect(info).toMatchObject({ ready: true, contract: { carriers: [] }, broadcast: { count: 0 }, noContractRate: true });

    const body = {
      pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '40ft trailer',
      materials: [{ name: 'Steel coils', packageQty: 4, packageUnit: 'Cartons' }], weightTonnes: 28,
    };
    const contract = await anita.post('/bookings/preview', { ...body, sourcingMode: 'CONTRACT', carrierIds: ['no-such-carrier'] });
    expect(contract.status()).toBe(400);
    expect((await contract.json()).error.code).toBe('NO_CONTRACT_RATE');
    const broadcast = await anita.post('/bookings/preview', { ...body, sourcingMode: 'BROADCAST' });
    expect(broadcast.status()).toBe(400);
    expect((await broadcast.json()).error.code).toBe('NO_CARRIERS');
  });

  test('a route with trucks lists contract carriers and broadcast reach; changing the truck type changes the answer', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const q = (truckType: string) => new URLSearchParams({ pickupAddressId: r.ambattur, dropAddressId: r.hosur, truckType, pickupDate: tomorrow() });
    const withTrucks = await (await anita.get(`/bookings/lane-info?${q('32ft MXL')}`)).json();
    expect(withTrucks.contract.carriers.length).toBeGreaterThan(0);
    expect(withTrucks.broadcast.count).toBeGreaterThan(0);
    const without = await (await anita.get(`/bookings/lane-info?${q('12-wheel open')}`)).json();
    expect(without).toMatchObject({ ready: true, contract: { carriers: [] }, broadcast: { count: 0 } });
  });
});

test.describe('Master data seed', () => {
  test('running the seed twice adds nothing, keeps edits, and keeps the rows lanes and trips use', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const before = await vehicleTypes(anita);
    const lanesBefore = (await (await anita.get('/lanes')).json()).lanes.length;
    const tripsBefore = (await (await anita.get('/trips?days=all')).json()).counts.all;

    // Someone renamed a label and set a capacity on a type the seed leaves empty: the seed must keep both.
    db(`await p.truckType.update({where:{name:'20ft ISO container'},data:{label:'20 ft ISO (edited)',capacityMinKg:12000,capacityMaxKg:12000}});`);
    try {
      expect(runSeed()).toContain('0 truck types and 0 body types added');
      expect(runSeed()).toContain('0 truck types and 0 body types added');

      const after = await vehicleTypes(anita);
      expect(after.truckTypes.map((t) => [t.id, t.name])).toEqual(before.truckTypes.map((t) => [t.id, t.name]));
      expect(after.bodyTypes).toEqual(before.bodyTypes);
      expect(after.truckTypes.find((t) => t.name === '20ft ISO container')).toMatchObject({ label: '20 ft ISO (edited)', capacityMinKg: 12000, capacity: '12 T' });
      const counts = JSON.parse(db(`console.log(JSON.stringify({t:await p.truckType.count({where:{isActive:true}}),b:await p.bodyType.count()}))`));
      expect(counts).toEqual({ t: before.truckTypes.length, b: BODY_TYPES.length });
      expect((await (await anita.get('/lanes')).json()).lanes.length).toBe(lanesBefore);
      expect((await (await anita.get('/trips?days=all')).json()).counts.all).toBe(tripsBefore);
    } finally {
      db(`await p.truckType.update({where:{name:'20ft ISO container'},data:{label:'20 ft ISO Container (EXIM)',capacityMinKg:null,capacityMaxKg:null}});`);
    }
  });

  test('a missing row comes back, and a row added to the table is offered without a code change', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const name = `Car Carrier ${uniq()}`;
    db(`await p.bodyType.delete({where:{name:'Tanker'}});await p.bodyType.create({data:{name:'${name}',sortOrder:999}});`);
    try {
      expect(runSeed()).toContain('0 truck types and 1 body types added');
      const { bodyTypes } = await vehicleTypes(anita);
      expect(bodyTypes.map((b) => b.name)).toEqual([...BODY_TYPES, name]);

      const r = await refs(anita);
      const res = await anita.post('/bookings/preview', {
        pickupAddressId: r.ambattur, dropAddressId: r.hosur, pickupDate: tomorrow(), reportingAt: reportAt(), truckType: '32ft MXL',
        materials: [{ name: 'Two-wheelers', packageQty: 20, packageUnit: 'Cartons' }], weightTonnes: 6, sourcingMode: 'BROADCAST', bodyType: name,
      });
      expect(res.status(), await res.text()).toBe(200);
    } finally {
      db(`await p.bodyType.deleteMany({where:{name:'${name}'}});`);
    }
    expect((await vehicleTypes(anita)).bodyTypes.map((b) => b.name)).toEqual(BODY_TYPES);
  });
});
