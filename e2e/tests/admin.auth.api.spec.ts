import { execFileSync } from 'child_process';
import { randomBytes, scryptSync } from 'crypto';
import path from 'path';
import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, apiLogin } from './helpers';

/** Seeded DigitRell staff (backend/prisma/seed.ts). */
const STAFF = {
  admin: { email: 'admin@digitrell.test', password: 'Platform@1234' },
  support: { email: 'support@digitrell.test', password: 'Platform@1234' },
};
const P = `${API_URL}/platform`;

/** Runs a small Prisma script against the test database and returns what it prints as JSON. */
function db<T = unknown>(body: string): T {
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await (async()=>{${body}})();process.stdout.write(JSON.stringify(r??null));})().finally(()=>p.$disconnect());`;
  const out = execFileSync('node', ['-e', script], {
    cwd: path.join(__dirname, '..', '..', 'backend'),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    encoding: 'utf8',
  });
  return JSON.parse(out) as T;
}

/** Same format as backend/src/lib/password.ts. */
function hash(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`;
}

/** Signs in with a cookie jar of its own (the session is an httpOnly cookie), so two staff members never share one. */
async function staffLogin(playwright: Playwright, who: { email: string; password: string }) {
  const ctx = await playwright.request.newContext();
  const res = await ctx.post(`${P}/auth/login`, { data: who });
  expect(res.status(), await res.text()).toBe(200);
  const raw = res.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie')!.value;
  return { ctx, raw, token: /dtms_admin=([^;]+)/.exec(raw)![1] };
}
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
const q = (v: string) => JSON.stringify(v);

test.describe('Platform admin: staff sign-in and separation from tenants', () => {
  test('staff can sign in, see themselves and sign out; the token is stored only as a hash', async ({ playwright }) => {
    const request = await playwright.request.newContext();
    const res = await request.post(`${P}/auth/login`, { data: { email: '  ADMIN@digitrell.test ', password: STAFF.admin.password } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.token).toBeUndefined();
    const token = /dtms_admin=([0-9a-f]{64})/.exec(res.headersArray().find((h) => h.name.toLowerCase() === 'set-cookie')!.value)![1];
    expect(body.user).toMatchObject({ email: 'admin@digitrell.test', role: 'PLATFORM_ADMIN' });
    expect(body.user.passwordHash).toBeUndefined();
    expect(db<number>(`return p.platformSession.count({ where: { tokenHash: ${q(token)} } })`)).toBe(0);

    const me = await request.get(`${P}/auth/me`, {});
    expect(me.status()).toBe(200);
    expect((await me.json()).user.role).toBe('PLATFORM_ADMIN');

    expect((await request.post(`${P}/auth/logout`)).status()).toBe(204);
    expect((await request.get(`${P}/auth/me`)).status()).toBe(401);
    // The old cookie value is dead on the server too, not just cleared in the browser.
    expect((await (await playwright.request.newContext()).get(`${P}/auth/me`, { headers: { Cookie: `dtms_admin=${token}` } })).status()).toBe(401);
    // A Bearer header is not a staff credential any more.
    const again = await staffLogin(playwright, STAFF.admin);
    expect((await (await playwright.request.newContext()).get(`${P}/auth/me`, { headers: bearer(again.token) })).status()).toBe(401);
  });

  test('a staff password shorter than 12 characters is refused before any check; wrong and unknown give the same 401', async ({ request }) => {
    const short = await request.post(`${P}/auth/login`, { data: { email: STAFF.admin.email, password: 'Short@123' } });
    expect(short.status()).toBe(400);
    expect((await short.json()).error.fields.password).toContain('12 characters');

    const wrong = await request.post(`${P}/auth/login`, { data: { email: STAFF.support.email, password: 'WrongPassword@99' } });
    const unknown = await request.post(`${P}/auth/login`, { data: { email: 'nobody@digitrell.test', password: 'WrongPassword@99' } });
    expect(wrong.status()).toBe(401);
    expect(unknown.status()).toBe(401);
    expect((await wrong.json()).error.message).toBe((await unknown.json()).error.message);
    // A tenant user's email does not open the admin.
    expect((await request.post(`${P}/auth/login`, { data: { email: USERS.shipperHead.email, password: 'Shipper@123456' } })).status()).toBe(401);
  });

  test('five wrong passwords lock the staff account (stored on the account), even for the right password', async ({ request }) => {
    const email = `lock-${Date.now()}@digitrell.test`;
    const pw = 'LockTest@123456';
    db(`return p.platformUser.create({ data: { email: ${q(email)}, name: 'Lock Test', role: 'SUPPORT', passwordHash: ${q(hash(pw))} }, select: { id: true } })`);
    for (let i = 0; i < 5; i++) expect((await request.post(`${P}/auth/login`, { data: { email, password: 'WrongPassword@99' } })).status()).toBe(401);
    expect((await request.post(`${P}/auth/login`, { data: { email, password: pw } })).status()).toBe(429);
    const row = db<{ lockedUntil: string | null }>(`return p.platformUser.findUnique({ where: { email: ${q(email)} }, select: { lockedUntil: true } })`);
    expect(new Date(row.lockedUntil!).getTime()).toBeGreaterThan(Date.now());
    expect(db<number>(`return p.auditLog.count({ where: { action: 'PLATFORM_LOGIN_LOCKED', actorType: 'PLATFORM' } })`)).toBeGreaterThan(0);
    // Lock cleared: the right password works again.
    db(`return p.platformUser.update({ where: { email: ${q(email)} }, data: { lockedUntil: null }, select: { id: true } })`);
    expect((await request.post(`${P}/auth/login`, { data: { email, password: pw } })).status()).toBe(200);
  });

  test('a staff token is refused on shipper, carrier and driver routes', async ({ request, playwright }) => {
    const t = (await staffLogin(playwright, STAFF.admin)).token;
    for (const route of ['/auth/me', '/trips', '/addresses', '/carrier/trucks', '/carrier/shipments', '/driver/trips', '/notifications', '/assistant/conversations'])
      expect((await request.get(`${API_URL}${route}`, { headers: bearer(t) })).status(), route).toBe(401);
  });

  test('tenant tokens are refused on every platform route', async ({ request }) => {
    for (const user of [USERS.shipperHead, USERS.carrier]) {
      const t = await apiLogin(request, user);
      expect((await request.get(`${P}/auth/me`, { headers: bearer(t) })).status()).toBe(401);
      expect((await request.post(`${P}/accounts/any/suspend`, { headers: bearer(t), data: { reason: 'tenant tries' } })).status()).toBe(401);
      expect((await request.post(`${P}/auth/logout`, { headers: bearer(t) })).status()).toBe(401);
    }
  });

  test('SUPPORT is read-only: it cannot suspend or reactivate an account, a platform admin can (audited)', async ({ request, playwright }) => {
    const support = (await staffLogin(playwright, STAFF.support)).ctx;
    const admin = (await staffLogin(playwright, STAFF.admin)).ctx;
    const me = await (await request.get(`${API_URL}/auth/me`, { headers: bearer(await apiLogin(request, USERS.otherCarrier)) })).json();
    const companyId = me.user.companyId as string;

    expect((await support.post(`${P}/accounts/${companyId}/suspend`, { data: { reason: 'Support tries to suspend' } })).status()).toBe(403);
    expect((await admin.post(`${P}/accounts/${companyId}/suspend`, { data: { reason: 'no' } })).status()).toBe(400);

    const ok = await admin.post(`${P}/accounts/${companyId}/suspend`, { data: { reason: 'Unpaid subscription (test)' } });
    expect(ok.status()).toBe(200);
    expect((await ok.json()).company).toMatchObject({ status: 'SUSPENDED', suspendedReason: 'Unpaid subscription (test)' });
    expect((await support.post(`${P}/accounts/${companyId}/reactivate`)).status()).toBe(403);
    const back = await admin.post(`${P}/accounts/${companyId}/reactivate`);
    expect(back.status()).toBe(200);
    expect((await back.json()).company.status).not.toBe('SUSPENDED');

    const rows = db<{ action: string; actorType: string; companyId: string; reason: string | null; data: { after?: { status: string } } }[]>(
      `return p.auditLog.findMany({ where: { companyId: ${q(companyId)}, action: { in: ['COMPANY_SUSPENDED', 'COMPANY_REACTIVATED'] } }, orderBy: { createdAt: 'asc' } })`,
    );
    const suspended = rows.filter((r) => r.action === 'COMPANY_SUSPENDED').pop()!;
    expect(suspended).toMatchObject({ actorType: 'PLATFORM', companyId, reason: 'Unpaid subscription (test)' });
    expect(suspended.data.after!.status).toBe('SUSPENDED');
    expect(rows.some((r) => r.action === 'COMPANY_REACTIVATED' && r.actorType === 'PLATFORM')).toBe(true);
  });

  test("a suspended company's users cannot sign in and their open sessions end; reactivating lets them back", async ({ request, playwright }) => {
    const admin = (await staffLogin(playwright, STAFF.admin)).ctx;
    const tenant = await apiLogin(request, USERS.otherShipper);
    const companyId = (await (await request.get(`${API_URL}/auth/me`, { headers: bearer(tenant) })).json()).user.companyId as string;

    expect((await admin.post(`${P}/accounts/${companyId}/suspend`, { data: { reason: 'Account on hold (test)' } })).status()).toBe(200);
    try {
      expect((await request.get(`${API_URL}/auth/me`, { headers: bearer(tenant) })).status()).toBe(401);
      expect((await request.get(`${API_URL}/trips`, { headers: bearer(tenant) })).status()).toBe(401);
      expect((await request.post(`${API_URL}/auth/login`, { data: { email: USERS.otherShipper.email, password: USERS.otherShipper.password } })).status()).toBe(401);
    } finally {
      expect((await admin.post(`${P}/accounts/${companyId}/reactivate`)).status()).toBe(200);
    }
    const again = await apiLogin(request, USERS.otherShipper);

    // Even a session the suspension did not end (status set directly) is refused on the next request.
    const before = db<{ status: string }>(`return p.company.findUnique({ where: { id: ${q(companyId)} }, select: { status: true } })`).status;
    db(`return p.company.update({ where: { id: ${q(companyId)} }, data: { status: 'SUSPENDED' }, select: { id: true } })`);
    try {
      expect((await request.get(`${API_URL}/auth/me`, { headers: bearer(again) })).status()).toBe(401);
    } finally {
      db(`return p.company.update({ where: { id: ${q(companyId)} }, data: { status: ${q(before)} }, select: { id: true } })`);
    }
  });
});
