import { execFileSync, execSync } from 'child_process';
import { randomBytes, scryptSync } from 'crypto';
import path from 'path';
import { expect, test, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';
import { freshFleet } from './lr.helpers';
import { ownLane, reportAt, tomorrow } from './trips.helpers';

/** Platform admin hardening (docs/admin): cookie session, atomic lockout, suspension effects, staff seeding guard. */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };
const BACKEND = path.join(__dirname, '..', '..', 'backend');
const q = (v: string) => JSON.stringify(v);

function db<T = unknown>(body: string): T {
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await (async()=>{${body}})();process.stdout.write(JSON.stringify(r??null));})().finally(()=>p.$disconnect());`;
  return JSON.parse(execFileSync('node', ['-e', script], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, encoding: 'utf8' })) as T;
}
const hash = (pw: string) => {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`;
};
const cookieOf = (res: { headersArray(): { name: string; value: string }[] }) => res.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie')!.value;

async function adminCtx(playwright: Playwright) {
  const ctx = await playwright.request.newContext();
  const res = await ctx.post(`${P}/auth/login`, { data: ADMIN });
  expect(res.status(), await res.text()).toBe(200);
  return { ctx, token: /dtms_admin=([^;]+)/.exec(cookieOf(res))![1] };
}
const newStaff = (tag: string) => {
  const email = `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@digitrell.test`;
  db(`return p.platformUser.create({ data: { email: ${q(email)}, name: 'Test Staff', role: 'SUPPORT', passwordHash: ${q(hash('StaffTest@123456'))} }, select: { id: true } })`);
  return { email, password: 'StaffTest@123456' };
};

test.describe('Platform admin: session cookie, lockout, expiry', () => {
  test('the session cookie is HttpOnly, SameSite=Strict, scoped to /api/platform, and cleared on logout', async ({ playwright }) => {
    const ctx = await playwright.request.newContext();
    const res = await ctx.post(`${P}/auth/login`, { data: ADMIN });
    const c = cookieOf(res);
    expect(c).toMatch(/^dtms_admin=[0-9a-f]{64}/);
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/Path=\/api\/platform(;|$)/i);
    expect(c).toMatch(/Max-Age=\d+|Expires=/i);
    // Secure is set only when the API runs with NODE_ENV=production (the test API does not).
    expect((await res.json()).token).toBeUndefined();
    const out = await ctx.post(`${P}/auth/logout`);
    expect(out.status()).toBe(204);
    expect(cookieOf(out)).toMatch(/dtms_admin=;/);
  });

  test('a driver token (and any tenant token) is refused on /api/platform; a staff cookie is not a tenant token', async ({ request, playwright }) => {
    const f = await freshFleet(request);
    const vijay = await asUser(request, USERS.carrier);
    const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
    const { invitePath, phone } = await inv.json();
    expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: 'Driver@1234' } })).status()).toBe(200);
    const login = await request.post(`${API_URL}/auth/login`, { data: { phone, password: 'Driver@1234' } });
    const token = (await login.json()).token as string;
    expect((await request.get(`${API_URL}/driver/trips`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(200);
    const fresh = await playwright.request.newContext();
    for (const [method, route] of [['get', '/auth/me'], ['post', '/auth/logout'], ['post', '/accounts/any/suspend']] as const) {
      const viaBearer = await fresh[method](`${P}${route}`, { headers: { Authorization: `Bearer ${token}` }, data: { reason: 'driver tries it' } });
      const viaCookie = await fresh[method](`${P}${route}`, { headers: { Cookie: `dtms_admin=${token}` }, data: { reason: 'driver tries it' } });
      expect(viaBearer.status(), route).toBe(401);
      expect(viaCookie.status(), route).toBe(401);
    }
    const staff = await adminCtx(playwright);
    expect((await request.get(`${API_URL}/driver/trips`, { headers: { Authorization: `Bearer ${staff.token}` } })).status()).toBe(401);
  });

  test('parallel wrong passwords cannot get past five attempts: the account locks and the right password is refused', async ({ request }) => {
    const who = newStaff('par');
    const results = await Promise.all(Array.from({ length: 12 }, () => request.post(`${P}/auth/login`, { data: { email: who.email, password: 'WrongPassword@99' } })));
    const codes = results.map((r) => r.status());
    expect(codes.filter((c) => c === 401).length).toBe(5);
    expect(codes.filter((c) => c === 429).length).toBe(7);
    const row = db<{ lockedUntil: string | null }>(`return p.platformUser.findUnique({ where: { email: ${q(who.email)} }, select: { lockedUntil: true } })`);
    expect(new Date(row.lockedUntil!).getTime()).toBeGreaterThan(Date.now());
    expect((await request.post(`${P}/auth/login`, { data: { email: who.email, password: who.password } })).status()).toBe(429);
  });

  test('an expired or idle staff session gets 401 and is removed', async ({ playwright }) => {
    for (const age of ['expired', 'idle'] as const) {
      const { ctx, token } = await adminCtx(playwright);
      expect((await ctx.get(`${P}/auth/me`)).status()).toBe(200);
      const data = age === 'expired' ? `{ expiresAt: new Date(Date.now() - 1000) }` : `{ lastSeenAt: new Date(Date.now() - 31 * 60000) }`;
      db(`const crypto = require('crypto'); return p.platformSession.updateMany({ where: { tokenHash: crypto.createHash('sha256').update(${q(token)}).digest('hex') }, data: ${data} })`);
      expect((await ctx.get(`${P}/auth/me`)).status(), age).toBe(401);
      expect((await ctx.get(`${P}/auth/me`)).status(), age).toBe(401);
    }
  });
});

test.describe('Platform admin: suspending a company', () => {
  test('a suspended carrier is no longer offered loads; a shipper still waiting on it is told, and nothing is cancelled', async ({ request, playwright }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const lane = await ownLane(anita, 2);
    const [first, second] = lane.carriers;
    const book = async () => {
      const res = await anita.post('/bookings', { ...lane.booking, pickupDate: tomorrow(), reportingAt: reportAt() });
      expect(res.status(), await res.text()).toBe(201);
      return (await res.json()).trip as { id: string; number: string; status: string; offeredTo: { id: string } | { id: string }[] };
    };
    const offered = (t: { offeredTo: { id: string } | { id: string }[] }) => (Array.isArray(t.offeredTo) ? t.offeredTo : [t.offeredTo]).map((o) => o.id);

    const waiting = await book();
    expect(offered(waiting)).toContain(first.id);

    const { ctx } = await adminCtx(playwright);
    const res = await ctx.post(`${P}/accounts/${first.id}/suspend`, { data: { reason: 'Insurance lapsed (test)' } });
    expect(res.status(), await res.text()).toBe(200);

    // The shipper hears about the shipment waiting on it, on that shipment, and decides for itself.
    const notes = (await (await anita.get('/notifications')).json()).notifications as { kind: string; tripId: string; title: string; body: string }[];
    const note = notes.find((n) => n.kind === 'CARRIER_SUSPENDED' && n.tripId === waiting.id);
    expect(note, 'bell notice on the waiting shipment').toBeTruthy();
    expect(note!.body).toContain(first.name);
    expect(note!.body + note!.title).not.toContain('Insurance lapsed');
    const open = await (await anita.get(`/trips/${waiting.id}`)).json();
    expect(open.trip.status).toBe('QUOTES_REQUESTED');
    expect(db<number>(`return p.quote.count({ where: { tripId: ${q(waiting.id)}, carrierId: ${q(first.id)}, status: { in: ['REQUESTED', 'QUEUED', 'QUOTED'] } } })`)).toBeGreaterThan(0);
    const audit = db<{ data: { shippersNotified: string[] } }>(`return p.auditLog.findFirst({ where: { action: 'COMPANY_SUSPENDED', companyId: ${q(first.id)} } })`);
    expect(audit.data.shippersNotified).toContain(waiting.number);

    // A new booking skips the suspended carrier.
    const next = await book();
    expect(offered(next)).not.toContain(first.id);
    expect(offered(next)).toContain(second.id);
    // So does the booking availability check.
    const avail = await anita.get(`/bookings/availability?${new URLSearchParams({ pickupAddressId: lane.booking.pickupAddressId, dropAddressId: lane.booking.dropAddressId, truckType: '19ft', pickupDate: tomorrow() })}`);
    if (avail.ok()) expect(JSON.stringify(await avail.json())).not.toContain(first.id);
  });

  test('an invite link of a suspended company is refused before any password is set', async ({ request, playwright }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const lane = await ownLane(anita, 1);
    const company = lane.carriers[0].id as string;
    const token = randomBytes(16).toString('hex');
    const email = `inv-${Date.now()}@suspended.test`;
    db(`return p.user.create({ data: { companyId: ${q(company)}, name: 'Late Invitee', email: ${q(email)}, role: 'LOGISTICS_HEAD', inviteToken: ${q(token)}, inviteExpiresAt: new Date(Date.now() + 86400000) }, select: { id: true } })`);
    const { ctx } = await adminCtx(playwright);
    expect((await ctx.post(`${P}/accounts/${company}/suspend`, { data: { reason: 'Contract ended (test)' } })).status()).toBe(200);
    const open = await request.get(`${API_URL}/invites/${token}`);
    const set = await request.post(`${API_URL}/invites/${token}`, { data: { password: 'Sneaky@123456' } });
    expect(open.status()).toBe(404);
    expect(set.status()).toBe(404);
    expect((await set.json()).error.message).toContain('expired');
    const u = db<{ passwordHash: string | null; inviteToken: string | null }>(`return p.user.findUnique({ where: { email: ${q(email)} }, select: { passwordHash: true, inviteToken: true } })`);
    expect(u.passwordHash).toBeNull();
    expect(u.inviteToken).toBe(token);
  });
});

test.describe('Platform admin: staff seeding guard', () => {
  test('the staff seed refuses in production, and a re-run never resets an existing staff password or lockout', async () => {
    const run = (env: Record<string, string>) =>
      execSync('npx ts-node prisma/seed-staff.ts', { cwd: BACKEND, env: { ...process.env, DATABASE_URL: testDatabaseUrl(), ...env }, encoding: 'utf8' });
    const who = newStaff('seed');
    db(`return p.platformUser.update({ where: { email: ${q(who.email)} }, data: { failedLogins: 3 }, select: { id: true } })`);
    const snap = () => db<{ passwordHash: string; failedLogins: number }>(`return p.platformUser.findUnique({ where: { email: ${q(who.email)} }, select: { passwordHash: true, failedLogins: true } })`);
    const before = snap();
    const admin = () => db<string>(`return (await p.platformUser.findUnique({ where: { email: 'admin@digitrell.test' }, select: { passwordHash: true } })).passwordHash`);
    const adminBefore = admin();

    expect(run({ NODE_ENV: 'production', SEED_STAFF: '' })).toContain('Skipping DigitRell staff');
    run({ NODE_ENV: 'development' });
    expect(admin()).toBe(adminBefore);
    expect(snap()).toEqual(before);
  });
});
