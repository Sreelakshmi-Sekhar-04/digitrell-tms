import { execFileSync } from 'child_process';
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';

/** Runs a few lines against the test database with the Prisma client. */
export const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString().trim();

/** The registration numbers the seed scripts write: every other truck was made by a spec. */
function seedTrucks() {
  const dir = path.join(__dirname, '..', '..', 'backend', 'prisma');
  const files = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(d, f.name)) : f.name.endsWith('.ts') ? [path.join(d, f.name)] : []));
  return files(dir).flatMap((f) => readFileSync(f, 'utf8').match(/(?<=')[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}(?=')/g) ?? []);
}

/**
 * Takes the fleets earlier specs made for USERS.carrier out of use. The chat's pick lists show 12 rows, sorted by number
 * and name, so a test that picks its own fresh truck or driver from them retires the leftovers first. Seed data is not
 * touched: seed trucks are kept by number, and only drivers with a digit in their name (made by a spec) are retired.
 * Other carriers are left alone: their only trucks may be the ones global setup gave them, and without those later
 * specs find them never free to book.
 */
export const retireTestFleets = () =>
  db(
    `const c=(await p.user.findUnique({where:{email:'${USERS.carrier.email}'}})).companyId;` +
      `await p.truck.updateMany({where:{carrierId:c,number:{notIn:${JSON.stringify(seedTrucks()).replace(/"/g, "'")}}},data:{isActive:false,usualDriverId:null}});` +
      `const d=(await p.driver.findMany({where:{carrierId:c},select:{id:true,name:true}})).filter(x=>/[0-9]/.test(x.name)||/^(Lr|Chat|Login) Driver /.test(x.name));` +
      `await p.driver.updateMany({where:{id:{in:d.map(x=>x.id)}},data:{isActive:false}})`,
  );

/** A new driver is saved with a login; this leaves them with none (like a driver added before the app). */
export const removeLogin = (driverId: string) =>
  db(`const u=await p.user.findUnique({where:{driverId:'${driverId}'}});if(u){await p.notification.deleteMany({where:{userId:u.id}});await p.session.deleteMany({where:{userId:u.id}});await p.user.delete({where:{id:u.id}})}`);

/** The carrier invites the driver and the driver sets a password; returns the driver's session token. */
export async function joinApp(request: APIRequestContext, driverId: string, password = 'Driver@1234') {
  const vijay = await asUser(request, USERS.carrier);
  const inv = await vijay.post(`/carrier/drivers/${driverId}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath } = await inv.json();
  const acc = await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password } });
  expect(acc.status(), await acc.text()).toBe(200);
  return (await acc.json()).token as string;
}
