import { execFileSync } from 'child_process';
import path from 'path';
import { expect, test } from '@playwright/test';
import { testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { db } from './driver.notify.helpers';

const backend = path.join(__dirname, '..', '..', 'backend');

/** Runs service code (TypeScript, transpile-only) against the test database; `run` gets the driver service and prisma. */
const service = (body: string) =>
  execFileSync(
    process.execPath,
    [
      path.join(backend, 'node_modules', 'ts-node', 'dist', 'bin.js'),
      '-T',
      '-e',
      `const s=require('./src/modules/driver/driver.service');const {prisma:p}=require('./src/lib/prisma');(async()=>{${body}})().then(()=>p.$disconnect()).catch(e=>{console.error(e&&e.message);process.exit(1)})`,
    ],
    { cwd: backend, env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, stdio: 'pipe' },
  )
    .toString()
    .trim()
    .split('\n')
    .pop()!;

test.describe('Driver services with a login-less WhatsApp ctx (API)', () => {
  test('declineAssignment alerts the carrier once and changes nothing on the trip', async ({ request }) => {
    const { truck, driver } = await freshFleet(request);
    const anita = await shipperHead(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId: driver.id })).status()).toBe(200);
    const before = db(`const t=await p.trip.findUnique({where:{id:'${trip.id}'}});console.log(t.status)`);

    const decline = `const d=await p.driver.findUnique({where:{id:'${driver.id}'}});const r=await s.declineAssignment(s.whatsappCtx(d),'${trip.id}');console.log(JSON.stringify({already:r.already}))`;
    expect(JSON.parse(service(decline)).already).toBe(false);
    expect(JSON.parse(service(decline)).already).toBe(true);

    const counts = JSON.parse(
      db(
        `console.log(JSON.stringify({` +
          `audit:await p.auditLog.count({where:{tripId:'${trip.id}',action:'DRIVER_DECLINED',actor:'whatsapp:driver:${driver.id}'}}),` +
          `notices:await p.notification.count({where:{tripId:'${trip.id}',kind:'DRIVER_DECLINED'}}),` +
          `exceptions:await p.tripException.count({where:{tripId:'${trip.id}'}}),` +
          `status:(await p.trip.findUnique({where:{id:'${trip.id}'}})).status}))`,
      ),
    );
    expect(counts.audit).toBe(1);
    expect(counts.notices).toBeGreaterThan(0);
    expect(counts.exceptions).toBe(0);
    expect(counts.status).toBe(before);

    // The decline is the carrier's alone: the shipper's trip detail and activity feed never mention it.
    const detail = await (await anita.get(`/trips/${trip.id}`)).text();
    // The feed lists every trip (other trips have offer_declined rows), so look at this trip's entries only.
    const entries = ((await (await anita.get('/activity?days=90&pagesize=200')).json()).entries as { tripId: string }[]).filter((e) => e.tripId === trip.id);
    expect(entries.length).toBeGreaterThan(0);
    const feed = JSON.stringify(entries);
    for (const body of [detail, feed]) {
      expect(body).not.toContain('DRIVER_DECLINED');
      expect(body.toLowerCase()).not.toContain('declined');
    }
  });
});
