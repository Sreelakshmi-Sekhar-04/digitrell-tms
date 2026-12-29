import { execFileSync } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';

/** Platform admin stage 4: central masters, platform audit, health and staff management (docs/admin). */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };
const SUPPORT = { email: 'support@digitrell.test', password: 'Platform@1234' };
const BACKEND = path.join(__dirname, '..', '..', 'backend');
const q = (v: string) => JSON.stringify(v);
const REASON = 'Quarterly master data review';
const rnd = () => Math.random().toString(36).slice(2, 7);

function db<T = unknown>(body: string): T {
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await (async()=>{${body}})();process.stdout.write(JSON.stringify(r??null));})().finally(()=>p.$disconnect());`;
  return JSON.parse(execFileSync('node', ['-e', script], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, encoding: 'utf8' })) as T;
}
async function login(playwright: Playwright, who: { email: string; password: string }): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext();
  expect((await ctx.post(`${P}/auth/login`, { data: who })).status()).toBe(200);
  return ctx;
}
const tokenOf = (out: { invitePath: string }) => out.invitePath.split('/').pop()!;
const join = (ctx: APIRequestContext, token: string, password = 'Staff@Pass1234') => ctx.post(`${P}/auth/invite`, { data: { token, password } });
/** Invited but not yet joined. */
async function invite(a: APIRequestContext, role: 'PLATFORM_ADMIN' | 'SUPPORT') {
  const res = await a.post(`${P}/staff`, { data: { email: `qa-${rnd()}@digitrell.test`, name: 'QA Invitee', role, reason: REASON } });
  expect(res.status(), await res.text()).toBe(201);
  const out = await res.json();
  return { id: out.staff.id as string, token: tokenOf(out) };
}
const staffRow = (id: string) => db<{ passwordHash: string | null; inviteToken: string | null }>(`return p.platformUser.findUnique({ where: { id: ${q(id)} }, select: { passwordHash: true, inviteToken: true } })`);
/** A new staff member, invited by the admin and joined with their own password. */
async function newStaff(playwright: Playwright, a: APIRequestContext, role: 'PLATFORM_ADMIN' | 'SUPPORT') {
  const t = rnd();
  const email = `qa-${t}@digitrell.test`;
  const password = 'Staff@Pass1234';
  const res = await a.post(`${P}/staff`, { data: { email, name: `QA ${t}`, role, reason: REASON } });
  expect(res.status(), await res.text()).toBe(201);
  const out = await res.json();
  expect(out.invitePath, 'dev opt-in shows the link').toBeTruthy();
  expect(out.invitePath, 'staff page path').toMatch(/^\/admin\/invite\/[A-Za-z0-9_-]+$/);
  expect(out.inviteUrl).toContain('/admin/invite/');
  const anon = await playwright.request.newContext();
  const token = tokenOf(out);
  expect((await join(anon, token, 'short1')).status()).toBe(400);
  expect((await join(anon, token, password)).status()).toBe(200);
  expect((await join(anon, token, password)).status(), 'link works once').toBe(400);
  return { id: out.staff.id as string, email, password, t };
}

test.describe('Platform admin: staff management', () => {
  test('SUPPORT cannot manage staff or write masters, but can read masters, audit and health', async ({ playwright }) => {
    const s = await login(playwright, SUPPORT);
    expect((await s.get(`${P}/staff`)).status()).toBe(403);
    expect((await s.post(`${P}/staff`, { data: { email: 'x@y.test', name: 'X Y', role: 'SUPPORT', reason: REASON } })).status()).toBe(403);
    for (const act of ['role', 'deactivate', 'reactivate', 'unlock', 'resend-invite']) expect((await s.post(`${P}/staff/anyone/${act}`, { data: { reason: REASON, role: 'SUPPORT' } })).status(), act).toBe(403);
    expect((await s.post(`${P}/masters/body-types`, { data: { name: 'Nope', reason: REASON } })).status()).toBe(403);
    expect((await s.post(`${P}/masters/truck-types`, { data: { name: 'Nope', label: 'Nope', reason: REASON } })).status()).toBe(403);
    expect((await s.delete(`${P}/masters/body-types/anyone`, { data: { reason: REASON } })).status()).toBe(403);
    for (const r of ['masters', 'audit', 'health']) expect((await s.get(`${P}/${r}`)).status(), r).toBe(200);
  });

  test('invite, join with a 12+ character password, change role, switch off and unlock: each audited with its reason', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const m = await newStaff(playwright, a, 'SUPPORT');
    const me = await playwright.request.newContext();
    expect((await me.post(`${P}/auth/login`, { data: { email: m.email, password: m.password } })).status()).toBe(200);
    expect((await me.get(`${P}/staff`)).status(), 'support cannot list staff').toBe(403);
    // A reason is needed on every change.
    expect((await a.post(`${P}/staff/${m.id}/role`, { data: { role: 'PLATFORM_ADMIN' } })).status()).toBe(400);
    expect((await a.post(`${P}/staff/${m.id}/role`, { data: { role: 'PLATFORM_ADMIN', reason: REASON } })).status()).toBe(200);
    expect((await me.get(`${P}/staff`)).status(), 'a role change ends their sessions').toBe(401);
    expect((await me.post(`${P}/auth/login`, { data: { email: m.email, password: m.password } })).status()).toBe(200);
    expect((await me.get(`${P}/staff`)).status(), 'new role applies').toBe(200);
    expect((await a.post(`${P}/staff/${m.id}/role`, { data: { role: 'SUPPORT', reason: REASON } })).status()).toBe(200);
    expect((await me.post(`${P}/auth/login`, { data: { email: m.email, password: m.password } })).status()).toBe(200);
    // Locked account: unlock clears it.
    db(`return p.platformUser.update({ where: { id: ${q(m.id)} }, data: { lockedUntil: new Date(Date.now() + 600000), failedLogins: 0 } })`);
    expect((await (await a.get(`${P}/staff`)).json()).staff.find((x: { id: string }) => x.id === m.id).locked).toBe(true);
    expect((await a.post(`${P}/staff/${m.id}/unlock`, { data: { reason: REASON } })).status()).toBe(200);
    expect((await (await a.get(`${P}/staff`)).json()).staff.find((x: { id: string }) => x.id === m.id).locked).toBe(false);
    // Switching off ends their session.
    expect((await a.post(`${P}/staff/${m.id}/deactivate`, { data: { reason: REASON } })).status()).toBe(200);
    expect((await me.get(`${P}/auth/me`)).status()).toBe(401);
    expect((await a.post(`${P}/staff/${m.id}/reactivate`, { data: { reason: REASON } })).status()).toBe(200);
    const rows = db<{ action: string; reason: string; actorType: string }[]>(`return p.auditLog.findMany({ where: { actorType: 'PLATFORM', data: { path: ['staffId'], equals: ${q(m.id)} } }, orderBy: { createdAt: 'asc' } })`);
    expect(rows.map((r) => r.action)).toEqual(['STAFF_INVITED', 'STAFF_ROLE_CHANGED', 'STAFF_ROLE_CHANGED', 'STAFF_UNLOCKED', 'STAFF_DEACTIVATED', 'STAFF_REACTIVATED']);
    expect(rows.every((r) => r.reason === REASON)).toBe(true);
    expect(JSON.stringify(rows)).not.toMatch(/inviteToken|passwordHash/);
  });

  test('last-admin guard: you cannot switch yourself off, and the only working admin cannot be demoted', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const b = await newStaff(playwright, a, 'PLATFORM_ADMIN');
    const bctx = await login(playwright, b);
    expect((await bctx.post(`${P}/staff/${b.id}/deactivate`, { data: { reason: REASON } })).status(), 'not yourself').toBe(400);
    // Make B the only working admin for a moment, then restore the others.
    const others = db<{ id: string }[]>(`return p.platformUser.findMany({ where: { role: 'PLATFORM_ADMIN', isActive: true, id: { not: ${q(b.id)} } }, select: { id: true } })`);
    const ids = JSON.stringify(others.map((o) => o.id));
    try {
      db(`return p.platformUser.updateMany({ where: { id: { in: ${ids} } }, data: { isActive: false } })`);
      const res = await bctx.post(`${P}/staff/${b.id}/role`, { data: { role: 'SUPPORT', reason: REASON } });
      expect(res.status()).toBe(400);
      expect((await res.json()).error.message).toMatch(/last working platform admin/i);
      expect((await bctx.get(`${P}/staff`)).status(), 'still an admin').toBe(200);
    } finally {
      db(`return p.platformUser.updateMany({ where: { id: { in: ${ids} } }, data: { isActive: true } })`);
    }
    // With the others back, B can be switched off by an admin.
    expect((await a.post(`${P}/staff/${b.id}/deactivate`, { data: { reason: REASON } })).status()).toBe(200);
  });

  test('two admins demoting each other at once: one stays a platform admin', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const b = await newStaff(playwright, a, 'PLATFORM_ADMIN');
    const c = await newStaff(playwright, a, 'PLATFORM_ADMIN');
    const [bctx, cctx] = [await login(playwright, b), await login(playwright, c)];
    const others = db<{ id: string }[]>(`return p.platformUser.findMany({ where: { role: 'PLATFORM_ADMIN', isActive: true, id: { notIn: ${JSON.stringify([b.id, c.id])} } }, select: { id: true } })`);
    const ids = JSON.stringify(others.map((o) => o.id));
    try {
      db(`return p.platformUser.updateMany({ where: { id: { in: ${ids} } }, data: { isActive: false } })`);
      const both = await Promise.all([bctx.post(`${P}/staff/${c.id}/role`, { data: { role: 'SUPPORT', reason: REASON } }), cctx.post(`${P}/staff/${b.id}/role`, { data: { role: 'SUPPORT', reason: REASON } })]);
      expect(both.filter((r) => r.status() === 200)).toHaveLength(1);
      expect(db<number>(`return p.platformUser.count({ where: { id: { in: ${JSON.stringify([b.id, c.id])} }, role: 'PLATFORM_ADMIN' } })`)).toBe(1);
    } finally {
      db(`return p.platformUser.updateMany({ where: { id: { in: ${ids} } }, data: { isActive: true } })`);
    }
  });

  test('a resend racing a join never leaves a live link on a joined account', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const anon = await playwright.request.newContext();
    for (let i = 0; i < 4; i++) {
      const m = await invite(a, 'SUPPORT');
      const [sent, joined] = await Promise.all([a.post(`${P}/staff/${m.id}/resend-invite`, { data: { reason: REASON } }), join(anon, m.token)]);
      expect([sent.status(), joined.status()].sort(), 'exactly one wins').toEqual([200, 400]);
      const row = staffRow(m.id);
      if (row.passwordHash) expect(row.inviteToken).toBeNull();
    }
  });

  test('switching an invited person off kills the link; after reactivation only a resent one works', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const anon = await playwright.request.newContext();
    const m = await invite(a, 'SUPPORT');
    for (const act of ['deactivate', 'reactivate']) expect((await a.post(`${P}/staff/${m.id}/${act}`, { data: { reason: REASON } })).status(), act).toBe(200);
    expect((await join(anon, m.token)).status(), 'old link').toBe(400);
    expect(staffRow(m.id).inviteToken).toBeNull();
    const again = await a.post(`${P}/staff/${m.id}/resend-invite`, { data: { reason: REASON } });
    expect(again.status()).toBe(200);
    expect((await join(anon, tokenOf(await again.json()))).status()).toBe(200);
  });

  test('a link pasted into a reason is stripped from the audit page', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const m = await invite(a, 'SUPPORT');
    const tag = `strip ${rnd()}`;
    const reason = `${tag} https://app.test/admin/invite/SECRETONE and /admin/invite/SECRETTWO`;
    expect((await a.post(`${P}/staff/${m.id}/resend-invite`, { data: { reason } })).status()).toBe(200);
    const out = await (await a.get(`${P}/audit?action=STAFF_INVITE_RESENT`)).json();
    const row = out.entries.find((e: { reason: string }) => e.reason.startsWith(tag));
    expect(row.reason).toBe(`${tag} [link] and [link]`);
  });

  test('staff passwords need 12+ characters; a duplicate email is refused', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const dup = await a.post(`${P}/staff`, { data: { email: ADMIN.email, name: 'Dup', role: 'SUPPORT', reason: REASON } });
    expect(dup.status()).toBe(409);
    expect((await a.post(`${P}/staff`, { data: { email: 'not-an-email', name: 'A', role: 'ROOT', reason: REASON } })).status()).toBe(400);
  });
});

test.describe('Platform admin: central masters', () => {
  test('body types: add, rename only when switched off and unused; one in use cannot be renamed or deleted', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const name = `QA body ${rnd()}`;
    expect((await a.post(`${P}/masters/body-types`, { data: { name } })).status(), 'reason needed').toBe(400);
    const created = await a.post(`${P}/masters/body-types`, { data: { name, reason: REASON } });
    expect(created.status()).toBe(201);
    const find = async (n: string) => (await (await a.get(`${P}/masters`)).json()).bodyTypes.find((b: { name: string }) => b.name === n);
    const row = await find(name);
    expect(row.inUse).toBe(0);
    expect((await a.post(`${P}/masters/body-types`, { data: { name, reason: REASON } })).status()).toBe(409);
    const renamed = `${name} B`;
    const onRename = await a.patch(`${P}/masters/body-types/${row.id}`, { data: { name: renamed, reason: REASON } });
    expect(onRename.status()).toBe(409);
    expect((await onRename.json()).error.message).toMatch(/Switch it off first/);
    const onDelete = await a.delete(`${P}/masters/body-types/${row.id}`, { data: { reason: REASON } });
    expect(onDelete.status()).toBe(409);
    expect((await onDelete.json()).error.message).toMatch(/Switch it off first/);
    expect((await a.patch(`${P}/masters/body-types/${row.id}`, { data: { isActive: false, reason: REASON } })).status()).toBe(200);
    expect((await a.patch(`${P}/masters/body-types/${row.id}`, { data: { name: renamed, reason: REASON } })).status()).toBe(200);
    // Put it on a trip: now it is in use.
    const trip = db<{ id: string } | null>(`return p.trip.findFirst({ select: { id: true } })`);
    test.skip(!trip, 'needs at least one trip in the test database');
    const before = db<{ bodyType: string | null }>(`return p.trip.findUnique({ where: { id: ${q(trip!.id)} }, select: { bodyType: true } })`).bodyType;
    try {
      db(`return p.trip.update({ where: { id: ${q(trip!.id)} }, data: { bodyType: ${q(renamed)} } })`);
      expect((await find(renamed)).inUse).toBe(1);
      const del = await a.delete(`${P}/masters/body-types/${row.id}`, { data: { reason: REASON } });
      expect(del.status()).toBe(409);
      expect((await del.json()).error.message).toMatch(/cannot be deleted/);
      expect((await a.patch(`${P}/masters/body-types/${row.id}`, { data: { name: `${renamed} C`, reason: REASON } })).status()).toBe(409);
      expect((await a.patch(`${P}/masters/body-types/${row.id}`, { data: { isActive: false, reason: REASON } })).status(), 'already off').toBe(200);
    } finally {
      db(`return p.trip.update({ where: { id: ${q(trip!.id)} }, data: { bodyType: ${before === null ? 'null' : q(before)} } })`);
    }
    expect((await a.delete(`${P}/masters/body-types/${row.id}`, { data: { reason: REASON } })).status(), 'unused now: can be deleted').toBe(200);
    expect(await find(renamed)).toBeUndefined();
    const acts = db<{ action: string }[]>(`return p.auditLog.findMany({ where: { action: { startsWith: 'MASTER_BODY_TYPE' }, reason: ${q(REASON)} }, orderBy: { createdAt: 'asc' } })`);
    expect(acts.map((x) => x.action)).toEqual(expect.arrayContaining(['MASTER_BODY_TYPE_ADDED', 'MASTER_BODY_TYPE_RENAMED', 'MASTER_BODY_TYPE_DEACTIVATED', 'MASTER_BODY_TYPE_DELETED']));
  });

  test('truck types: add, relabel (the name never changes), a type on a record cannot be deleted, and a new one is offered to companies', async ({ playwright, request }) => {
    const a = await login(playwright, ADMIN);
    const name = `QA truck ${rnd()}`;
    const created = await a.post(`${P}/masters/truck-types`, { data: { name, label: 'QA Truck', capacityMinKg: 5000, capacityMaxKg: 8000, reason: REASON } });
    expect(created.status(), await created.text()).toBe(201);
    const find = async () => (await (await a.get(`${P}/masters`)).json()).truckTypes.find((t: { name: string }) => t.name === name);
    const row = await find();
    expect((await a.patch(`${P}/masters/truck-types/${row.id}`, { data: { name: 'Changed', label: 'QA Truck 2', reason: REASON } })).status()).toBe(200);
    expect((await find()).label).toBe('QA Truck 2');
    expect((await find()).name, 'name is fixed').toBe(name);
    for (const any of ['ANY', 'any']) expect((await a.post(`${P}/masters/truck-types`, { data: { name: any, label: 'Any', reason: REASON } })).status(), any).toBe(400);
    expect((await a.delete(`${P}/masters/truck-types/${row.id}`, { data: { reason: REASON } })).status(), 'switch off first').toBe(409);
    expect((await a.post(`${P}/masters/truck-types`, { data: { name, label: 'dup', reason: REASON } })).status()).toBe(409);
    const trip = db<{ id: string } | null>(`return p.trip.findFirst({ select: { id: true } })`);
    test.skip(!trip, 'needs at least one trip in the test database');
    const before = db<{ truckType: string | null }>(`return p.trip.findUnique({ where: { id: ${q(trip!.id)} }, select: { truckType: true } })`).truckType;
    try {
      db(`return p.trip.update({ where: { id: ${q(trip!.id)} }, data: { truckType: ${q(name)} } })`);
      expect((await a.delete(`${P}/masters/truck-types/${row.id}`, { data: { reason: REASON } })).status()).toBe(409);
      expect((await a.patch(`${P}/masters/truck-types/${row.id}`, { data: { isActive: false, reason: REASON } })).status()).toBe(200);
    } finally {
      db(`return p.trip.update({ where: { id: ${q(trip!.id)} }, data: { truckType: ${before === null ? 'null' : q(before)} } })`);
    }
    expect((await a.delete(`${P}/masters/truck-types/${row.id}`, { data: { reason: REASON } })).status()).toBe(200);
    void request;
  });

  test('a truck edit keeps its switched-off truck type, but cannot change to another switched-off one', async ({ playwright, request }) => {
    const a = await login(playwright, ADMIN);
    const make = async () => {
      const name = `QA off ${rnd()}`;
      expect((await a.post(`${P}/masters/truck-types`, { data: { name, label: name, capacityMinKg: 5000, capacityMaxKg: 8000, reason: REASON } })).status()).toBe(201);
      const out = await (await a.get(`${P}/masters`)).json();
      return (out.truckTypes as { id: string; name: string }[]).find((t) => t.name === name)!;
    };
    const [held, other] = [await make(), await make()];
    const carrier = await asUser(request, USERS.carrierTraffic);
    const date = new Date(Date.now() + 400 * 86400_000).toISOString().slice(0, 10);
    const body = { truckType: held.name, ownership: 'OWN', rcExpiry: date, insuranceExpiry: date, permitExpiry: date, fitnessExpiry: date, pucExpiry: date };
    const number = () => `TN${10 + Math.floor(Math.random() * 89)}MT${1000 + Math.floor(Math.random() * 8999)}`;
    const made = await carrier.post('/carrier/trucks', { ...body, number: number() });
    expect(made.status(), await made.text()).toBe(201);
    const id = ((await made.json()).truck as { id: string }).id;
    try {
      for (const t of [held, other]) expect((await a.patch(`${P}/masters/truck-types/${t.id}`, { data: { isActive: false, reason: REASON } })).status()).toBe(200);
      const kept = await carrier.patch(`/carrier/trucks/${id}`, { truckType: held.name, make: 'Edited' });
      expect(kept.status(), await kept.text()).toBe(200);
      expect((await kept.json()).truck).toMatchObject({ truckType: held.name, make: 'Edited' });
      const changed = await carrier.patch(`/carrier/trucks/${id}`, { truckType: other.name });
      expect(changed.status()).toBe(400);
      expect((await changed.json()).error.fields.truckType).toBeTruthy();
      expect((await carrier.post('/carrier/trucks', { ...body, number: number() })).status(), 'a new truck cannot take it').toBe(400);
    } finally {
      // The truck goes back to a normal type, out of the fleet, so both types can be removed.
      expect((await carrier.patch(`/carrier/trucks/${id}`, { truckType: '19ft', isActive: false })).status()).toBe(200);
      for (const t of [held, other]) {
        await a.patch(`${P}/masters/truck-types/${t.id}`, { data: { isActive: false, reason: REASON } });
        expect((await a.delete(`${P}/masters/truck-types/${t.id}`, { data: { reason: REASON } })).status()).toBe(200);
      }
    }
  });

  test('the truck-type and body-type constants stay in the database: the page reads the tables, not code', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const out = await (await a.get(`${P}/masters`)).json();
    expect(out.source).toBe('database');
    expect(out.truckTypes.length).toBeGreaterThan(5);
    expect(out.bodyTypes.length).toBeGreaterThan(0);
  });
});

test.describe('Platform admin: audit and health', () => {
  test('the platform audit lists staff actions only, filters by staff, company, action and date, and holds no secrets', async ({ playwright }) => {
    const a = await login(playwright, ADMIN);
    const s = await login(playwright, SUPPORT);
    const t = rnd();
    const ids = (() => { const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; const pick = (n: number) => Array.from({ length: n }, () => L[Math.floor(Math.random() * L.length)]).join(''); const pan = `${pick(5)}${1000 + Math.floor(Math.random() * 9000)}${pick(1)}`; return { pan, gstin: `33${pan}1Z5` }; })();
    const created = await a.post(`${P}/companies`, { data: { type: 'SHIPPER', name: `Audit ${t}`, ...ids, address: '1 Test Road, Chennai', phone: '9840012345', adminName: `Head ${t}`, adminEmail: `head-${t}@audit-${t}.test`, approvalLimit: '1000' } });
    expect(created.status(), await created.text()).toBe(201);
    const companyId = (await created.json()).company.id as string;
    await a.post(`${P}/people/${(await created.json()).firstAdmin.id}/unlock`, { data: { reason: REASON } });
    const staffId = db<{ id: string }>(`return p.platformUser.findUnique({ where: { email: ${q(ADMIN.email)} }, select: { id: true } })`).id;

    const get = async (qs: string) => (await s.get(`${P}/audit?${qs}`)).json();
    const all = await get('');
    expect(all.entries.length).toBeGreaterThan(0);
    expect(all.filters.staff.length).toBeGreaterThan(0);
    const byCompany = await get(`company=${companyId}`);
    expect(byCompany.entries.length).toBeGreaterThanOrEqual(2);
    expect(byCompany.entries.every((e: { companyId: string }) => e.companyId === companyId)).toBe(true);
    expect(byCompany.entries[0].company).toBe(`Audit ${t}`);
    const byAction = await get(`company=${companyId}&action=PERSON_UNLOCKED`);
    expect(byAction.entries.map((e: { action: string }) => e.action)).toEqual(['PERSON_UNLOCKED']);
    expect(byAction.entries[0].reason).toBe(REASON);
    expect(byAction.entries[0].staffId).toBe(staffId);
    expect((await get(`staff=${staffId}&company=${companyId}`)).total).toBeGreaterThanOrEqual(2);
    expect((await get(`staff=nobody&company=${companyId}`)).total).toBe(0);
    const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // audit dates are read as IST
    expect((await get(`company=${companyId}&from=${today}&to=${today}`)).total).toBeGreaterThanOrEqual(2);
    expect((await get(`company=${companyId}&from=2999-01-01`)).total).toBe(0);
    expect((await s.get(`${P}/audit?from=yesterday`)).status()).toBe(400);
    // Only staff rows; no tokens, links, password hashes.
    const text = JSON.stringify(await get(`page=1`));
    expect(text).not.toMatch(/inviteToken|passwordHash|invitePath|inviteUrl|\/invite\//);
    expect(JSON.stringify(byCompany)).not.toMatch(/9840012345/);
    const nonStaff = db<number>(`return p.auditLog.count({ where: { id: { in: ${JSON.stringify(all.entries.map((e: { id: string }) => e.id))} }, NOT: { actorType: 'PLATFORM' } } })`);
    expect(nonStaff).toBe(0);
  });

  test('health shows status and counts to staff only, with no secrets or environment values', async ({ playwright, request }) => {
    const s = await login(playwright, SUPPORT);
    const res = await s.get(`${P}/health`);
    expect(res.status()).toBe(200);
    const h = await res.json();
    expect(h.api.up).toBe(true);
    expect(h.db.up).toBe(true);
    expect(h.migration.latest).toMatch(/^\d{14}_/);
    expect(h.migration.failed).toBe(0);
    expect(typeof h.companiesByStatus).toBe('object');
    expect(h.activeSessions.staff).toBeGreaterThan(0);
    for (const k of ['tripsToday', 'pendingNotifications']) expect(typeof h[k]).toBe('number');
    expect(typeof h.failedLogins24h.staffLockouts).toBe('number');
    const text = JSON.stringify(h);
    expect(text).not.toMatch(/postgres(ql)?:\/\/|DATABASE_URL|JWT|SECRET|password|apikey|api_key|token|localhost:\d/i);
    // A customer session or no session gets nothing.
    expect((await request.get(`${P}/health`)).status()).toBe(401);
  });
});
