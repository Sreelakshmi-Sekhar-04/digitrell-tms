import type { APIRequestContext } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';
import { testDatabaseUrl } from '../test-env';
import { giveFleet } from './fleet.helpers';
import { LOC, USERS, asUser, expect, uniq } from './helpers';

/**
 * A shipper company made for one test, so what its Home, lists and lanes hold never depends on other specs (Home lists
 * only the top 15 decisions, and the seed companies gather more as the suite runs). Test database only.
 * `signIn` works everywhere a seeded user does (loginUi, asUser).
 */
export async function ownShipper(request: APIRequestContext, o: { setUp?: boolean } = {}) {
  const tag = uniq();
  const name = `Own${tag.replace(/[^a-z0-9]/gi, '')}`;
  const email = `${name.toLowerCase()}@own.test`;
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{
    const like = await p.user.findUnique({ where: { email: ${JSON.stringify(USERS.shipperHead.email)} } });
    const company = await p.company.create({ data: { name: ${JSON.stringify(`${name} Traders`)}, type: 'SHIPPER' } });
    await p.user.create({ data: { companyId: company.id, email: ${JSON.stringify(email)}, name: 'Priya Own', role: 'LOGISTICS_HEAD',
      passwordHash: like.passwordHash, approvalLimit: like.approvalLimit } });
  })().finally(()=>p.$disconnect())`;
  execFileSync(process.execPath, ['-e', script], { cwd: path.join(__dirname, '..', '..', 'backend'), env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, stdio: 'pipe' });
  const signIn = { email, password: USERS.shipperHead.password };
  const client = await asUser(request, signIn);
  if (o.setUp) await setUp(client);
  return { signIn, client };
}

/** The seed company's usual addresses, its four carriers, their Chennai → Bengaluru contract rates and that lane. */
async function setUp(client: Awaited<ReturnType<typeof asUser>>) {
  const ok = async (res: Awaited<ReturnType<typeof client.post>>) => {
    expect([200, 201], await res.text()).toContain(res.status());
    return res.json();
  };
  for (const [name, city, kind] of [['Ambattur DC', 'Chennai', 'PICKUP'], ['Hosur Plant', 'Bengaluru', 'DROP'], ['Chakan Warehouse', 'Pune', 'PICKUP'], ['Medchal DC', 'Hyderabad', 'DROP']])
    await ok(await client.post('/addresses', { ...LOC, name, city, line1: 'Test road', kind }));
  const ids: string[] = [];
  const rates: [string, number | null][] = [['Kaveri Roadlines', 44500], ['NorthStar Logistics', 45200], ['Deccan Freight Carriers', 43800], ['Sai Ganesh Transport', null]];
  for (const [i, [name]] of rates.entries()) ids.push((await ok(await client.post('/carriers', { name, phone: `98${String(Date.now() + i).slice(-8)}` }))).carrier.id);
  giveFleet(ids, ['32ft MXL']);
  for (const [i, [, rate]] of rates.entries())
    if (rate) await ok(await client.put(`/rate-cards/${ids[i]}`, { lines: [{ origin: 'Chennai', destination: 'Bengaluru', truckType: '32ft MXL', rate, transitDays: 2 }] }));
  await ok(await client.post('/lanes', { origin: 'Chennai', destination: 'Bengaluru', truckType: '32ft MXL', carrierIds: ids }));
}

/**
 * Sets every other active truck of the Kaveri fleet aside, so a list that shows only the first trucks holds the test's own.
 * Call the returned function (in `finally`) to put exactly those trucks back.
 */
export function onlyTheseTrucks(keep: string[]) {
  const run = (body: string) =>
    execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${body}})().finally(()=>p.$disconnect())`], {
      cwd: path.join(__dirname, '..', '..', 'backend'), env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, stdio: 'pipe',
    }).toString();
  const parked = JSON.parse(run(`
    const kaveri = await p.company.findFirstOrThrow({ where: { name: 'Kaveri Roadlines' } });
    const rows = await p.truck.findMany({ where: { carrierId: kaveri.id, isActive: true, id: { notIn: ${JSON.stringify(keep)} } }, select: { id: true } });
    await p.truck.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { isActive: false } });
    process.stdout.write(JSON.stringify(rows.map((r) => r.id)));`)) as string[];
  return () => void run(`await p.truck.updateMany({ where: { id: { in: ${JSON.stringify(parked)} } }, data: { isActive: true } });`);
}
