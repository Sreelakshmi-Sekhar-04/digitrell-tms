import { execSync } from 'child_process';
import path from 'path';
import { testDatabaseUrl } from '../test-env';

/**
 * Booking only asks carriers that have a free truck of the type AND a free, licensed driver on the pickup day, and a carrier
 * with no fleet recorded is never asked. Carriers the specs create (or the seed leaves without a fleet) therefore get one
 * here: an active truck of every bookable type with valid papers, and two drivers with a valid heavy licence.
 */
const SCRIPT = (carrierIds: string[] | null, only: string[] | null, drivers: number) => `
const ids = ${carrierIds === null ? 'null' : JSON.stringify(carrierIds)};
const only = ${only === null ? 'null' : JSON.stringify(only)};
const day = (n) => new Date(Date.now() + n * 86400000);
const rnd = (n) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const carriers = ids ? await p.company.findMany({ where: { id: { in: ids } }, select: { id: true } })
  : (await p.company.findMany({ where: { type: 'CARRIER', NOT: { name: 'Kaveri Roadlines' } }, select: { id: true } }));
const types = await p.truckType.findMany({ where: { isActive: true, ...(only ? { name: { in: only } } : {}) } });
for (const c of carriers) {
  const mine = ids ? [] : await p.truck.findMany({ where: { carrierId: c.id, isActive: true, permitExpiry: { gt: day(30) } }, select: { truckType: true } });
  for (const t of types) {
    if (mine.some((m) => m.truckType === t.name)) continue;
    await p.truck.create({ data: { carrierId: c.id, number: 'ZZ' + rnd(2) + 'FL' + rnd(5) + rnd(2), truckType: t.name, ownership: 'OWN', capacityKg: 30000,
      rcExpiry: day(900), insuranceExpiry: day(600), permitExpiry: day(600), fitnessExpiry: day(600), pucExpiry: day(400) } });
  }
  for (let i = 0; i < ${drivers}; i++) {
    await p.driver.create({ data: { carrierId: c.id, name: 'Fleet Driver ' + rnd(4), phone: '+9170' + rnd(8), licenceNumber: 'TN09' + rnd(11), licenceClass: 'EHV', licenceExpiry: day(900) } });
  }
}
`;

function run(carrierIds: string[] | null, only: string[] | null = null, drivers = 2) {
  if (carrierIds && !carrierIds.length) return;
  execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${SCRIPT(carrierIds, only, drivers).replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}})().finally(()=>p.$disconnect())"`, {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  });
}

/** Gives these carriers a free truck of every bookable type (or only `truckTypes`) and two licensed drivers (see the note above). */
export const giveFleet = (carrierIds: string[], truckTypes: string[] | null = null, drivers = 2) => run(carrierIds, truckTypes, drivers);
/** Global setup: every seeded carrier except Kaveri (whose fleet the carrier specs count) gets a free truck of each type it lacks. */
export const giveFleetToCarriersWithoutTrucks = () => run(null);

/** Runs lines against the test database with the Prisma client and returns what `out(...)` printed (JSON). */
export function dbJson<T = unknown>(code: string): T {
  const wrapped = `const out = (v) => console.log('@@' + JSON.stringify(v)); ${code}`;
  const text = execSync(`node -e "const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${wrapped.replace(/"/g, '\\"').replace(/\r?\n/g, ' ')}})().finally(()=>p.$disconnect())"`, {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString();
  return JSON.parse(text.split('@@').pop()!) as T;
}

const rnd = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const dayDate = (d: string) => `new Date('${d}T00:00:00Z')`;

/** One active truck with valid papers (capacity 30 t unless given). */
export const addTruck = (carrierId: string, truckType = '32ft MXL', capacityKg = 30000) =>
  dbJson<{ id: string; number: string }>(
    `const t = await p.truck.create({ data: { carrierId: '${carrierId}', number: 'ZZ${rnd(2)}FT${rnd(5)}', truckType: '${truckType}', ownership: 'OWN', capacityKg: ${capacityKg}, rcExpiry: new Date(Date.now() + 9e10), insuranceExpiry: new Date(Date.now() + 5e10), permitExpiry: new Date(Date.now() + 5e10), fitnessExpiry: new Date(Date.now() + 5e10), pucExpiry: new Date(Date.now() + 3e10) } }); out({ id: t.id, number: t.number });`,
  );
/** One active driver with a valid licence of the class (EHV drives everything, LGV only light trucks). */
export const addDriver = (carrierId: string, licenceClass = 'EHV') =>
  dbJson<{ id: string; name: string }>(
    `const d = await p.driver.create({ data: { carrierId: '${carrierId}', name: 'Free Driver ${rnd(4)}', phone: '+9171${rnd(8)}', licenceNumber: 'TN09${rnd(11)}', licenceClass: '${licenceClass}', licenceExpiry: new Date(Date.now() + 9e10) } }); out({ id: d.id, name: d.name });`,
  );
/** A shipment of `shipperEmail`'s company that holds the truck and driver from `pickup` (YYYY-MM-DD) for the default days. */
export const busyTrip = (shipperEmail: string, carrierId: string, truckId: string, driverId: string, pickup: string) =>
  dbJson<{ number: string }>(
    `const u = await p.user.findUnique({ where: { email: '${shipperEmail}' } }); const t = await p.trip.create({ data: { shipperId: u.companyId, carrierId: '${carrierId}', truckId: '${truckId}', driverId: '${driverId}', pickupDate: ${dayDate(pickup)}, status: 'TRUCK_CONFIRMED' } }); out({ number: t.number });`,
  );
/** Leave for a driver, whole days inclusive. */
export const addLeave = (carrierId: string, driverId: string, from: string, to: string) =>
  dbJson<{ id: string }>(
    `const u = await p.user.findFirst({ where: { companyId: '${carrierId}' } }); const l = await p.driverLeave.create({ data: { carrierId: '${carrierId}', driverId: '${driverId}', fromDate: ${dayDate(from)}, toDate: ${dayDate(to)}, createdById: u ? u.id : 'x' } }); out({ id: l.id });`,
  );
