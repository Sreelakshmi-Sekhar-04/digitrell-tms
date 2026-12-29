import { execFileSync, spawn } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { deliveryCode, freshFleet, recordEwayBill } from './lr.helpers';

type N = { kind: string; tripId: string | null; title: string; body?: string | null };
const rnd = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
const eta = () => new Date(Date.now() + 86400_000).toISOString();
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const notices = async (c: { get(p: string): Promise<{ json(): Promise<any> }> }, tripId: string) =>
  ((await (await c.get('/notifications')).json()).notifications as N[]).filter((n) => n.tripId === tripId);
/** Runs a few lines against the test database with the Prisma client (the audit log has no API a carrier can read). */
const db = (code: string) =>
  execFileSync(process.execPath, ['-e', `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{${code}})().finally(()=>p.$disconnect())`], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  }).toString().trim();
const kinds = (l: N[]) => l.map((n) => n.kind);

/** A fresh Kaveri driver with a login: invited, password set, signed in with the phone number. */
async function driverApp(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const f = await freshFleet(request);
  const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  const acc = await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } });
  expect(acc.status(), await acc.text()).toBe(200);
  return { ...f, phone: phone as string, ...(await phoneClient(request, phone, 'Driver@1234')) };
}

const newDriver = (phone: string) => ({
  name: `Login Driver ${rnd(6)}`,
  phone,
  licenceNumber: `TN09${2010 + Math.floor(Math.random() * 10)}${rnd(7)}`,
  licenceClass: 'HGV',
  licenceExpiry: new Date(Date.now() + 700 * 86400_000).toISOString().slice(0, 10),
});

async function phoneClient(request: APIRequestContext, phone: string, password: string) {
  const res = await request.post(`${API_URL}/auth/login`, { data: { phone, password } });
  expect(res.status(), await res.text()).toBe(200);
  const body = await res.json();
  const headers = { Authorization: `Bearer ${body.token}` };
  return {
    me: body.user,
    get: (p: string) => request.get(`${API_URL}${p}`, { headers }),
    post: (p: string, data?: unknown) => request.post(`${API_URL}${p}`, { headers, data }),
    multipart: (p: string, multipart: Record<string, unknown>) => request.post(`${API_URL}${p}`, { headers, multipart: multipart as never }),
  };
}

const assign = (request: APIRequestContext, tripId: string, truckId: string, driverId: string, extra: Record<string, unknown> = {}) =>
  asUser(request, USERS.carrier).then((v) => v.post(`/carrier/loads/${tripId}/assign`, { truckId, driverId, ...extra }));

test.describe('Driver logins (API)', () => {
  test('invite, set a password, sign in with the phone number (any +91 or spacing); email login of others still works', async ({ request }) => {
    const d = await driverApp(request);
    expect(d.me).toMatchObject({ role: 'DRIVER', companyName: 'Kaveri Roadlines', driverId: d.driver.id });
    const digits = d.phone.replace('+91', '');
    for (const typed of [digits, `0${digits}`, `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`, `91${digits}`]) {
      const r = await request.post(`${API_URL}/auth/login`, { data: { phone: typed, password: 'Driver@1234' } });
      expect(r.status(), typed).toBe(200);
    }
    expect((await request.post(`${API_URL}/auth/login`, { data: { phone: d.phone, password: 'wrong-pass1' } })).status()).toBe(401);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: USERS.carrier.email, password: USERS.carrier.password } })).status()).toBe(200);
    // The invite link works once.
    const vijay = await asUser(request, USERS.carrier);
    const again = await vijay.post(`/carrier/drivers/${d.driver.id}/invite`);
    expect(again.status()).toBe(201);
    const list = (await (await vijay.get('/carrier/drivers')).json()).drivers as { id: string; login: string }[];
    expect(list.find((x) => x.id === d.driver.id)!.login).toBe('ACTIVE');
    // Only the owner or traffic manager invites.
    expect((await (await asUser(request, USERS.carrierAccounts)).post(`/carrier/drivers/${d.driver.id}/invite`)).status()).toBe(403);
    // A driver login is not a company user: it is not in the users list.
    const users = (await (await vijay.get('/carrier/users')).json()).users as { name: string }[];
    expect(users.map((u) => u.name)).not.toContain(d.driver.name);
  });

  test('adding a driver makes their login and one-time link; the link sets a password; a new link ends the first', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const phone = `+9194${rnd(8)}`;
    const res = await vijay.post('/carrier/drivers', newDriver(phone));
    expect(res.status(), await res.text()).toBe(201);
    const { driver, appLogin } = await res.json();
    expect(driver.login).toBe('INVITED');
    expect(appLogin).toEqual({ invitePath: expect.stringMatching(/^\/invite\/.+/), phone });
    const token = appLogin.invitePath.split('/').pop() as string;
    // The login has no password yet, and neither audit entry holds the token.
    expect(db(`process.stdout.write(String((await p.user.findUnique({where:{driverId:'${driver.id}'}})).passwordHash === null))`)).toBe('true');
    const audits = db(`console.log(JSON.stringify(await p.auditLog.findMany({where:{action:{in:['DRIVER_ADDED','DRIVER_INVITED']},createdAt:{gt:new Date(Date.now()-60000)}}})))`);
    expect(audits).toContain('DRIVER_ADDED');
    expect(audits).toContain('DRIVER_INVITED');
    expect(audits).not.toContain(token);
    // Another carrier cannot get a link for this driver.
    expect((await (await asUser(request, USERS.otherCarrier)).post(`/carrier/drivers/${driver.id}/invite`)).status()).toBe(404);
    // A resend from the saved driver ends the first link.
    const again = await vijay.post(`/carrier/drivers/${driver.id}/invite`);
    expect(again.status()).toBe(201);
    expect((await request.post(`${API_URL}/invites/${token}`, { data: { password: 'Driver@1234' } })).status()).toBe(404);
    const next = (await again.json()).invitePath.split('/').pop();
    expect((await request.post(`${API_URL}/invites/${next}`, { data: { password: 'Driver@1234' } })).status()).toBe(200);
    expect((await phoneClient(request, phone, 'Driver@1234')).me).toMatchObject({ role: 'DRIVER', driverId: driver.id });

    // The first link of a new driver works as it is.
    const second = `+9194${rnd(8)}`;
    const b = await (await vijay.post('/carrier/drivers', newDriver(second))).json();
    expect((await request.post(`${API_URL}/invites/${b.appLogin.invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } })).status()).toBe(200);
    await phoneClient(request, second, 'Driver@1234');
  });

  test("a mobile another login uses still saves the driver, without a login, and does not say whose it is", async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const phone = `+9193${rnd(8)}`;
    // Another company's user holds the number.
    db(`const u = await p.user.findUnique({where:{email:'${USERS.otherCarrier.email}'}}); await p.user.create({data:{companyId:u.companyId,name:'Owner Who Drives',phone:'${phone}',role:'OWNER'}})`);
    const res = await vijay.post('/carrier/drivers', newDriver(phone));
    expect(res.status(), await res.text()).toBe(201);
    const { driver, appLogin } = await res.json();
    expect(driver.login).toBe('NONE');
    expect(appLogin).toEqual({ invitePath: null, reason: expect.stringContaining('already in use') });
    expect(appLogin.reason).not.toMatch(/NorthStar|Owner Who Drives/);
    const list = (await (await vijay.get('/carrier/drivers')).json()).drivers as { id: string; login: string }[];
    expect(list.find((x) => x.id === driver.id)!.login).toBe('NONE');
    expect(db(`process.stdout.write(String(await p.user.count({where:{driverId:'${driver.id}'}})))`)).toBe('0');
    expect((await vijay.post(`/carrier/drivers/${driver.id}/invite`)).status()).toBe(409);
  });

  const tokenOf = (path: string) => path.split('/').pop() as string;
  const accept = (request: APIRequestContext, token: string) => request.post(`${API_URL}/invites/${token}`, { data: { password: 'Driver@1234' } });
  const signIn = (request: APIRequestContext, phone: string) => request.post(`${API_URL}/auth/login`, { data: { phone, password: 'Driver@1234' } });

  test('a corrected number ends the old link; a new one shows and signs in with the new number', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const wrong = `+9194${rnd(8)}`;
    const right = `+9194${rnd(8)}`;
    const { driver, appLogin } = await (await vijay.post('/carrier/drivers', newDriver(wrong))).json();
    const first = tokenOf(appLogin.invitePath);
    expect(db(`process.stdout.write(String((await p.user.findUnique({where:{driverId:'${driver.id}'}})).phone))`)).toBe('null');
    const saved = await vijay.patch(`/carrier/drivers/${driver.id}`, { phone: right });
    expect(saved.status()).toBe(200);
    expect((await saved.json()).appNotice).toEqual({ linkStopped: true, stillSignsInWith: null });
    expect((await request.get(`${API_URL}/invites/${first}`)).status()).toBe(404);
    expect((await accept(request, first)).status()).toBe(404);
    const next = tokenOf((await (await vijay.post(`/carrier/drivers/${driver.id}/invite`)).json()).invitePath);
    expect((await (await request.get(`${API_URL}/invites/${next}`)).json()).invite.phone).toBe(right);
    expect((await accept(request, next)).status()).toBe(200);
    expect((await signIn(request, right)).status()).toBe(200);
    expect((await signIn(request, wrong)).status()).toBe(401);

    // With a password set, a new number is warned about and the old one keeps signing in until a reset.
    const third = `+9194${rnd(8)}`;
    const again = await (await vijay.patch(`/carrier/drivers/${driver.id}`, { phone: third })).json();
    expect(again.appNotice).toEqual({ linkStopped: false, stillSignsInWith: right });
    expect((await signIn(request, right)).status()).toBe(200);
  });

  test('deactivate then reactivate leaves the old link dead', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const { driver, appLogin } = await (await vijay.post('/carrier/drivers', newDriver(`+9194${rnd(8)}`))).json();
    const token = tokenOf(appLogin.invitePath);
    const off = await (await vijay.patch(`/carrier/drivers/${driver.id}`, { isActive: false })).json();
    expect(off.appNotice).toEqual({ linkStopped: true, stillSignsInWith: null });
    expect((await request.get(`${API_URL}/invites/${token}`)).status()).toBe(404);
    expect((await vijay.patch(`/carrier/drivers/${driver.id}`, { isActive: true })).status()).toBe(200);
    expect((await request.get(`${API_URL}/invites/${token}`)).status()).toBe(404);
    expect((await accept(request, token)).status()).toBe(404);
  });

  test('an unused driver login does not hold the number; once a user takes it the accept is a 409 and the link is kept', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const phone = `+9193${rnd(8)}`;
    const { driver, appLogin } = await (await vijay.post('/carrier/drivers', newDriver(phone))).json();
    const token = tokenOf(appLogin.invitePath);
    const owner = await vijay.post('/carrier/users', { name: `Driving Owner ${rnd(4)}`, phone, email: `owner${rnd(8)}@kaveri.test`, roles: ['ACCOUNTS'] });
    expect(owner.status(), await owner.text()).toBe(201);
    const taken = await accept(request, token);
    expect(taken.status(), await taken.text()).toBe(409);
    expect((await request.get(`${API_URL}/invites/${token}`)).status()).toBe(200);
    const audits = (action: string, path: string) =>
      db(`process.stdout.write(JSON.stringify((await p.auditLog.findFirst({where:{action:'${action}',data:{path:['${path}'],equals:'${path === 'id' ? driver.id : driver.name}'}}})).data))`);
    expect(JSON.parse(audits('DRIVER_ADDED', 'id')).appLogin).toBe(true);
    const loginId = db(`process.stdout.write((await p.user.findUnique({where:{driverId:'${driver.id}'}})).id)`);
    expect(JSON.parse(audits('DRIVER_INVITED', 'driver')).userId).toBe(loginId);
  });

  test('parallel adds of one mobile: one is saved, the other gets a 409', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    for (let i = 0; i < 3; i++) {
      const phone = `+9194${rnd(8)}`;
      const res = await Promise.all([vijay.post('/carrier/drivers', newDriver(phone)), vijay.post('/carrier/drivers', newDriver(phone))]);
      expect(res.map((r) => r.status()).sort()).toEqual([201, 409]);
    }
  });

  const loginOf = (driverId: string) =>
    JSON.parse(db(`process.stdout.write(JSON.stringify(await p.user.findUnique({where:{driverId:'${driverId}'},select:{phone:true,passwordHash:true}})))`)) as { phone: string | null; passwordHash: string | null };

  test('an accept running beside a number change: the old link never lands on the new number, and the notice is right', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    // The delays let each side win some rounds (accept spends a while hashing the password before it writes).
    for (const delay of [0, 20, 60, 120, 250, 500]) {
      const old = `+9194${rnd(8)}`;
      const next = `+9194${rnd(8)}`;
      const { driver, appLogin } = await (await vijay.post('/carrier/drivers', newDriver(old))).json();
      const [acc, patch] = await Promise.all([
        accept(request, tokenOf(appLogin.invitePath)),
        new Promise((r) => setTimeout(r, delay)).then(() => vijay.patch(`/carrier/drivers/${driver.id}`, { phone: next })),
      ]);
      expect(patch.status(), await patch.text()).toBe(200);
      expect([200, 404], await acc.text()).toContain(acc.status());
      const { appNotice } = await patch.json();
      const login = loginOf(driver.id);
      if (acc.status() === 200) {
        expect(login.phone).toBe(old);
        expect(appNotice?.stillSignsInWith).toBe(old);
      } else {
        expect(login).toEqual({ phone: null, passwordHash: null });
        expect(appNotice).toEqual({ linkStopped: true, stillSignsInWith: null });
      }
    }
  });

  test('an unused login from before still holding a number releases it on correction, and the audit says the link stopped', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const old = `+9194${rnd(8)}`;
    const { driver } = await (await vijay.post('/carrier/drivers', newDriver(old))).json();
    db(`await p.user.update({where:{driverId:'${driver.id}'},data:{phone:'${old}'}})`);
    expect((await vijay.patch(`/carrier/drivers/${driver.id}`, { phone: `+9194${rnd(8)}` })).status()).toBe(200);
    expect(loginOf(driver.id).phone).toBeNull();
    const row = db(`process.stdout.write(JSON.stringify((await p.auditLog.findFirst({where:{action:'DRIVER_UPDATED',data:{path:['id'],equals:'${driver.id}'}}})).data))`);
    expect(JSON.parse(row).linkStopped).toBe(true);
  });

  test('a number taken while the accept is writing: 409 and the link is not used up', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const phone = `+9194${rnd(8)}`;
    const { appLogin } = await (await vijay.post('/carrier/drivers', newDriver(phone))).json();
    const token = tokenOf(appLogin.invitePath);
    // Another transaction takes the number and commits late: accept's own check cannot see it, the unique index does.
    const code = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{email:'${USERS.otherCarrier.email}'}});await p.$transaction(async(tx)=>{await tx.user.create({data:{companyId:u.companyId,name:'Late Holder',phone:'${phone}',role:'ACCOUNTS'}});process.stdout.write('held');await new Promise(r=>setTimeout(r,4000));},{timeout:20000});})().finally(()=>p.$disconnect())`;
    const holder = spawn('node', ['-e', code], { cwd: path.join(__dirname, '..', '..', 'backend'), env: { ...process.env, DATABASE_URL: testDatabaseUrl() } });
    const done = new Promise((r) => holder.on('close', r));
    await new Promise((r) => holder.stdout.once('data', r));
    const res = await accept(request, token);
    expect(await done).toBe(0);
    expect(res.status(), await res.text()).toBe(409);
    expect((await request.get(`${API_URL}/invites/${token}`)).status()).toBe(200);
  });

  test('a driver sees only their own trips; detail has no money; other drivers, carriers and shippers get 404 or 403', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const d1 = await driverApp(request);
    const d2 = await driverApp(request);
    const r = await refs(anita);
    const t1 = await awardedTrip(request, anita, r, { pune: true });
    const t2 = await awardedTrip(request, anita, r, { pune: true });
    expect((await assign(request, t1.id, d1.truck.id, d1.driver.id)).status()).toBe(200);
    expect((await assign(request, t2.id, d2.truck.id, d2.driver.id)).status()).toBe(200);
    const other = await awardedTrip(request, anita, r); // Deccan's trip

    const list = (await (await d1.get('/driver/trips')).json()).trips as { id: string }[];
    expect(list.map((t) => t.id)).toEqual([t1.id]);
    expect((await d1.get(`/driver/trips/${t2.id}`)).status()).toBe(404); // another driver of the same carrier
    expect((await d1.get(`/driver/trips/${other.id}`)).status()).toBe(404); // another carrier's trip
    expect((await d1.get('/driver/trips/nope')).status()).toBe(404);

    const detail = (await (await d1.get(`/driver/trips/${t1.id}`)).json()).trip;
    expect(detail).toMatchObject({ number: t1.number, status: 'TRUCK_CONFIRMED', allowed: { pod: false }, acknowledgedAt: null });
    expect(detail.pickup.city).toBeTruthy();
    expect(detail.truckNumber).toBeTruthy();
    const text = JSON.stringify(detail);
    expect(text).not.toMatch(/rate|amount|invoice|budget|freight|advance|margin|notes|quote|carrierId|shipper/i);
    expect(Object.keys(detail).sort()).toEqual(
      ['acknowledgedAt', 'allowed', 'deliveryCode', 'drop', 'eta', 'ewayBillNumber', 'expectedDeliveryAt', 'id', 'label', 'lrNumber', 'material', 'materials', 'number', 'oversized', 'pickup', 'pickupDate', 'pickupEta', 'podUploaded', 'receiverContact', 'reportingAt', 'status', 'steps', 'truckNumber', 'weightKg'].sort(),
    );
  });

  test('every carrier, shipper and assistant route refuses a driver (403)', async ({ request }) => {
    const anita = await shipperHead(request);
    const d = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await assign(request, trip.id, d.truck.id, d.driver.id)).status()).toBe(200);
    const id = trip.id;
    const gets = [
      '/carrier/loads', `/carrier/loads/${id}`, `/carrier/loads/${id}/money`, `/carrier/loads/${id}/lr`, '/carrier/home', '/carrier/approvals',
      '/carrier/trucks', '/carrier/drivers', '/carrier/fleet/availability', '/carrier/rate-cards', '/carrier/profile', '/carrier/lr-series',
      '/carrier/policies', '/carrier/users', '/carrier/shippers', '/carrier/insights/summary',
      '/trips', '/carriers', '/policies', '/users', '/lanes', '/rate-cards', '/approvals', '/insights/summary', '/assistant/conversations',
    ];
    for (const p of gets) expect((await d.get(p)).status(), `GET ${p}`).toBe(403);
    const posts = [
      `/carrier/loads/${id}/assign`, `/carrier/loads/${id}/lr`, `/carrier/loads/${id}/events`, `/carrier/loads/${id}/delivered`, `/carrier/loads/${id}/exceptions`,
      `/carrier/loads/${id}/invoice`, `/carrier/loads/${id}/advances`, `/carrier/loads/${id}/accept`, `/carrier/loads/${id}/quote`, `/carrier/loads/${id}/decline`,
      '/carrier/trucks', '/carrier/drivers', `/carrier/drivers/${d.driver.id}/invite`, '/carrier/users', '/carrier/rate-cards', '/assistant/chat', '/assistant/guide/action',
    ];
    for (const p of posts) expect((await d.post(p, {})).status(), `POST ${p}`).toBe(403);
    // The driver's own routes and the bell still work.
    expect((await d.get('/driver/trips')).status()).toBe(200);
    expect((await d.get('/notifications')).status()).toBe(200);
    // And nobody else reaches /driver.
    expect((await (await asUser(request, USERS.carrier)).get('/driver/trips')).status()).toBe(403);
    expect((await anita.get('/driver/trips')).status()).toBe(403);
  });

  test('steps follow the state rules; carrier and shipper are told; POD and acknowledge work', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const vijay = await asUser(request, USERS.carrier);
    const d = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await assign(request, trip.id, d.truck.id, d.driver.id)).status()).toBe(200);
    const base = `/driver/trips/${trip.id}`;

    // Assignment reached the driver, with truck and route; acknowledging tells the carrier once.
    const mine = await notices(d, trip.id);
    const assigned = mine.find((n) => n.kind === 'DRIVER_ASSIGNED')!;
    expect(assigned.title).toMatch(new RegExp(`^${trip.number} assigned: Pune → Hyderabad, .*[A-Z]{2} ?\\d{1,2}`));
    expect(assigned.title.length).toBeLessThanOrEqual(90);
    expect((await d.post(`${base}/ack`, {})).status()).toBe(200);
    expect((await d.post(`${base}/ack`, {})).status()).toBe(200);
    expect((await notices(vijay, trip.id)).filter((n) => n.kind === 'DRIVER_ACKNOWLEDGED')).toHaveLength(1);
    expect((await (await d.get(base)).json()).trip.acknowledgedAt).toBeTruthy();

    // Not ready yet: no LR, so no step is allowed. Then the carrier issues it and the driver is told.
    expect((await d.post(`${base}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(409);
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, { ewayBill: '123456789012' })).status()).toBe(200);
    expect(kinds(await notices(d, trip.id))).toContain('LR_ISSUED');
    const ewb = await recordEwayBill(request, trip.id);
    const ready = (await (await d.get(base)).json()).trip;
    expect(ready).toMatchObject({ ewayBillNumber: ewb, allowed: { reachedPickup: true, loaded: false } });
    expect(ready.lrNumber).toBeTruthy();

    expect((await d.post(`${base}/events`, { type: 'LOADED', eta: eta() })).status()).toBe(409); // pickup first
    expect((await d.post(`${base}/events`, { type: 'REACHED_PICKUP', location: 'Chakan' })).status()).toBe(200);
    // No ETA is needed: the shipper set the delivery time at booking.
    expect((await d.post(`${base}/events`, { type: 'LOADED', eta: eta() })).status()).toBe(200);
    expect((await d.post(`${base}/events`, { type: 'LOCATION', location: 'Solapur' })).status()).toBe(200);
    expect((await d.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0 })).status()).toBe(409); // drop first
    expect((await d.post(`${base}/problem`, { kind: 'DELAY', description: 'x'.repeat(201) })).status()).toBe(400);
    expect((await d.post(`${base}/problem`, { kind: 'DELAY', description: 'Traffic near Solapur' })).status()).toBe(201);
    expect((await d.post(`${base}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    // The driver needs the consignee's code: only its status is shown, never the code itself.
    const atDrop = await (await d.get(base)).json();
    expect(atDrop.trip.deliveryCode).toMatchObject({ recipient: 'CONSIGNEE', confirmedAt: null });
    const otp = await deliveryCode(request, trip.id);
    expect(JSON.stringify(atDrop)).not.toContain(otp);
    expect((await d.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0 })).status()).toBe(400); // no code
    expect((await d.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0, otp: otp === '000000' ? '111111' : '000000' })).status()).toBe(400); // wrong code
    expect((await d.post(`${base}/delivery-code`)).status()).toBe(409); // one was just sent
    expect((await d.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0, otp })).status()).toBe(200);
    expect((await d.post(`${base}/pod`, {})).status()).toBe(400); // a photo is required
    const pod = await d.multipart(`${base}/pod`, { photo: { name: 'pod.png', mimeType: 'image/png', buffer: PNG } });
    expect(pod.status(), await pod.text()).toBe(200);
    expect((await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load.execution.pod).toMatchObject({ uploaded: true });

    // Shipper: each step once. Carrier: what its driver did, by name. Neither sees the other's internals.
    const s = await notices(anita, trip.id);
    for (const k of ['TRUCK_ASSIGNED', 'LR_ISSUED', 'REACHED_PICKUP', 'IN_TRANSIT', 'TRIP_DELAYED', 'REACHED_DROP', 'DELIVERED', 'POD_UPLOADED'])
      expect(s.filter((n) => n.kind === k), k).toHaveLength(1);
    const c = await notices(vijay, trip.id);
    expect(c.filter((n) => n.kind === 'DRIVER_UPDATE').length).toBeGreaterThanOrEqual(5);
    expect(c.find((n) => n.kind === 'DRIVER_UPDATE' && n.title.includes('reached pickup'))!.title).toContain(d.driver.name.split(' ')[0]);
    expect(JSON.stringify(s)).not.toMatch(/driver advance|margin|budget/i);
    // The driver's bell holds only the driver's notices.
    expect(kinds(await notices(d, trip.id)).every((k) => ['DRIVER_ASSIGNED', 'LR_ISSUED', 'DRIVER_UNASSIGNED', 'TRIP_RESCHEDULED', 'TRIP_CANCELLED'].includes(k))).toBe(true);
  });

  test('change driver, reschedule and cancel reach the driver; the old driver is told they are off', async ({ request }) => {
    const anita = await shipperHead(request);
    const a = await driverApp(request);
    const b = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await assign(request, trip.id, a.truck.id, a.driver.id)).status()).toBe(200);
    // Same truck and driver, new pickup time: rescheduled.
    expect((await assign(request, trip.id, a.truck.id, a.driver.id, { pickupEta: new Date(Date.now() + 4 * 3600_000).toISOString() })).status()).toBe(200);
    expect(kinds(await notices(a, trip.id))).toEqual(expect.arrayContaining(['DRIVER_ASSIGNED', 'TRIP_RESCHEDULED']));
    // Another driver takes over.
    expect((await assign(request, trip.id, a.truck.id, b.driver.id)).status()).toBe(200);
    const off = (await notices(a, trip.id)).find((n) => n.kind === 'DRIVER_UNASSIGNED')!;
    expect(off.title).toBe(`You're off ${trip.number}`);
    expect(kinds(await notices(b, trip.id))).toContain('DRIVER_ASSIGNED');
    expect((await a.get(`/driver/trips/${trip.id}`)).status()).toBe(404); // access ends with the assignment
    expect((await a.get('/driver/trips')).status()).toBe(200);
    expect(((await (await a.get('/driver/trips')).json()).trips as unknown[]).length).toBe(0);
    // The shipper cancels: the driver on it is told.
    expect((await anita.post(`/trips/${trip.id}/cancel`, { reason: 'ORDER_CANCELLED', note: 'Buyer postponed' })).status()).toBe(200);
    expect(kinds(await notices(b, trip.id))).toContain('TRIP_CANCELLED');
    expect((await b.get(`/driver/trips/${trip.id}`)).status()).toBe(404);
  });

  test('reset: the old session dies when the new link is used; audit and a notice for the driver; the old password stops working', async ({ request }) => {
    const d = await driverApp(request);
    const vijay = await asUser(request, USERS.carrier);
    const inv = await vijay.post(`/carrier/drivers/${d.driver.id}/invite`);
    expect(inv.status()).toBe(201);
    const { invitePath, hadLogin } = await inv.json();
    expect(hadLogin).toBe(true);
    // Until the link is used the driver is not disturbed.
    expect((await d.get('/driver/trips')).status()).toBe(200);
    const acc = await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Newpass@5678' } });
    expect(acc.status(), await acc.text()).toBe(200);
    expect((await d.get('/driver/trips')).status()).toBe(401); // the old session is gone
    expect((await request.post(`${API_URL}/auth/login`, { data: { phone: d.phone, password: 'Driver@1234' } })).status()).toBe(401);
    const fresh = await phoneClient(request, d.phone, 'Newpass@5678');
    expect((await fresh.get('/driver/trips')).status()).toBe(200);
    const bell = ((await (await fresh.get('/notifications')).json()).notifications as N[]).find((n) => n.kind === 'DRIVER_PASSWORD_RESET');
    expect(bell?.title).toBe('Your password was reset by Vijay Kumar');
    const row = JSON.parse(db(`console.log(JSON.stringify(await p.auditLog.findMany({where:{action:'DRIVER_LOGIN_RESET',data:{path:['userId'],equals:'${fresh.me.id}'}}})))`)) as { actor: string; data: Record<string, string>; createdAt: string }[];
    expect(row).toHaveLength(1);
    expect(row[0].data).toMatchObject({ requestedBy: 'Vijay Kumar' });
    expect(row[0].data.requestedAt).toBeTruthy();
  });

  test('re-inviting onto a mobile number someone else uses is a 409, not a 500', async ({ request }) => {
    const a = await driverApp(request);
    const b = await driverApp(request);
    // B's login now holds the number that A's record is changed to.
    const taken = `+9190${rnd(8)}`;
    db(`await p.user.update({where:{driverId:'${b.driver.id}'},data:{phone:'${taken}'}}); await p.driver.update({where:{id:'${a.driver.id}'},data:{phone:'${taken}'}})`);
    const vijay = await asUser(request, USERS.carrier);
    const res = await vijay.post(`/carrier/drivers/${a.driver.id}/invite`);
    expect(res.status(), await res.text()).toBe(409);
    expect((await res.json()).error?.message ?? (await res.json()).message).toMatch(/already uses this mobile number/);
  });

  test('a driver POD upload is never QR-matched, so it waits for the shipper', async ({ request }) => {
    const anita = await shipperHead(request);
    await setPolicy(anita);
    const d = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await assign(request, trip.id, d.truck.id, d.driver.id)).status()).toBe(200);
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, { ewayBill: '123456789012' })).status()).toBe(200);
    const base = `/driver/trips/${trip.id}`;
    for (const body of [{ type: 'REACHED_PICKUP' }, { type: 'LOADED', eta: eta() }, { type: 'REACHED_DROP' }]) expect((await d.post(`${base}/events`, body)).status()).toBe(200);
    expect((await d.post(`${base}/delivered`, { goodQty: 10, damagedQty: 0, otp: await deliveryCode(request, trip.id) })).status()).toBe(200);
    const pod = await d.multipart(`${base}/pod`, { photo: { name: 'pod.png', mimeType: 'image/png', buffer: PNG } });
    expect(pod.status(), await pod.text()).toBe(200);
    const rows = JSON.parse(db(`console.log(JSON.stringify(await p.auditLog.findMany({where:{tripId:'${trip.id}',action:'POD_RECEIVED'}})))`)) as { data: { qrMatched: boolean; clean: boolean } }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toMatchObject({ qrMatched: false, clean: false });
    expect((await notices(anita, trip.id)).find((n) => n.kind === 'POD_UPLOADED')).toBeTruthy();
  });

  test('phone sign-in is for drivers only; one lockout counter however the number is typed', async ({ request }) => {
    // A shipper and a carrier user with a mobile number still cannot sign in by phone (same generic 401).
    db(`await p.user.update({where:{email:'anita@sunrisefoods.test'},data:{phone:'+919000000101'}}); await p.user.update({where:{email:'vijay@kaveri.test'},data:{phone:'+919000000102'}})`);
    for (const [phone, u] of [['9000000101', USERS.shipperHead], ['9000000102', USERS.carrier]] as const) {
      const r = await request.post(`${API_URL}/auth/login`, { data: { phone, password: u.password } });
      expect(r.status(), phone).toBe(401);
      expect(await r.text()).toContain('Mobile number or password is incorrect.');
    }
    const d = await driverApp(request);
    const digits = d.phone.replace('+91', '');
    const typed = [digits, `0${digits}`, `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`, `91${digits}`, digits];
    for (const t of typed) expect((await request.post(`${API_URL}/auth/login`, { data: { phone: t, password: 'wrong-pass1' } })).status(), t).toBe(401);
    const locked = await request.post(`${API_URL}/auth/login`, { data: { phone: `+91${digits}`, password: 'Driver@1234' } });
    expect(locked.status()).toBe(429);
    const text = await locked.text();
    expect(text).toContain('mobile number');
    expect(text).not.toContain('email');
  });

  test('two parallel accepts of one link: exactly one succeeds', async ({ request }) => {
    const f = await freshFleet(request);
    const vijay = await asUser(request, USERS.carrier);
    const { invitePath } = await (await vijay.post(`/carrier/drivers/${f.driver.id}/invite`)).json();
    const url = `${API_URL}/invites/${invitePath.split('/').pop()}`;
    const res = await Promise.all([request.post(url, { data: { password: 'First@1234' } }), request.post(url, { data: { password: 'Second@1234' } })]);
    expect(res.map((r) => r.status()).sort()).toEqual([200, 404]);
  });

  test('a new link changes nothing until it is used; then phone, name and an OFF login follow the Driver record', async ({ request }) => {
    const d = await driverApp(request);
    const vijay = await asUser(request, USERS.carrier);
    const newPhone = `+9190${rnd(8)}`;
    db(`await p.driver.update({where:{id:'${d.driver.id}'},data:{phone:'${newPhone}',name:'Renamed Driver'}}); await p.user.update({where:{driverId:'${d.driver.id}'},data:{isActive:false}})`);
    const inv = await vijay.post(`/carrier/drivers/${d.driver.id}/invite`);
    expect(inv.status(), await inv.text()).toBe(201);
    const login = () => JSON.parse(db(`console.log(JSON.stringify(await p.user.findFirst({where:{driverId:'${d.driver.id}'},select:{phone:true,name:true,isActive:true}})))`)) as { phone: string; name: string; isActive: boolean };
    expect(login()).toMatchObject({ phone: d.phone, isActive: false }); // untouched by the invite
    expect(login().name).not.toBe('Renamed Driver');
    const { invitePath } = await inv.json();
    expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Newpass@5678' } })).status()).toBe(200);
    expect(login()).toMatchObject({ phone: newPhone, name: 'Renamed Driver', isActive: true });
    expect((await request.post(`${API_URL}/auth/login`, { data: { phone: newPhone, password: 'Newpass@5678' } })).status()).toBe(200);
  });

  test('a swapped-in driver does not inherit the old driver\'s acknowledgement', async ({ request }) => {
    const anita = await shipperHead(request);
    const a = await driverApp(request);
    const b = await driverApp(request);
    const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
    expect((await assign(request, trip.id, a.truck.id, a.driver.id)).status()).toBe(200);
    expect((await a.post(`/driver/trips/${trip.id}/ack`, {})).status()).toBe(200);
    expect((await assign(request, trip.id, a.truck.id, b.driver.id)).status()).toBe(200);
    expect((await (await b.get(`/driver/trips/${trip.id}`)).json()).trip.acknowledgedAt).toBeNull();
    expect((await b.post(`/driver/trips/${trip.id}/ack`, {})).status()).toBe(200);
    expect((await (await b.get(`/driver/trips/${trip.id}`)).json()).trip.acknowledgedAt).toBeTruthy();
  });

  test('a deactivated driver is blocked at once, even with a live session', async ({ request }) => {
    const d = await driverApp(request);
    expect((await d.get('/driver/trips')).status()).toBe(200);
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.patch(`/carrier/drivers/${d.driver.id}`, { isActive: false })).status()).toBe(200);
    expect((await d.get('/driver/trips')).status()).toBe(401);
    const login = await request.post(`${API_URL}/auth/login`, { data: { phone: d.phone, password: 'Driver@1234' } });
    expect(login.status()).toBe(401);
    expect((await vijay.post(`/carrier/drivers/${d.driver.id}/invite`, {})).status()).toBe(409); // inactive drivers cannot be invited
    expect((await vijay.patch(`/carrier/drivers/${d.driver.id}`, { isActive: true })).status()).toBe(200);
    expect((await request.post(`${API_URL}/auth/login`, { data: { phone: d.phone, password: 'Driver@1234' } })).status()).toBe(200);
  });
});
