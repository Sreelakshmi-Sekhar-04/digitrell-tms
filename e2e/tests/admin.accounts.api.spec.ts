import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { asUser, USERS } from './helpers';

/** Platform admin stage 2: customer accounts (docs/admin). */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };
const SUPPORT = { email: 'support@digitrell.test', password: 'Platform@1234' };
const BACKEND = path.join(__dirname, '..', '..', 'backend');
const q = (v: string) => JSON.stringify(v);

function db<T = unknown>(body: string): T {
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await (async()=>{${body}})();process.stdout.write(JSON.stringify(r??null));})().finally(()=>p.$disconnect());`;
  return JSON.parse(execFileSync('node', ['-e', script], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, encoding: 'utf8' })) as T;
}
async function staff(playwright: Playwright, who = ADMIN): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext();
  expect((await ctx.post(`${P}/auth/login`, { data: who })).status()).toBe(200);
  return ctx;
}
const rnd = () => Math.random().toString(36).slice(2, 7);
/** A GSTIN that passes the format check, with its PAN (characters 3 to 12). */
function ids() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = (n: number) => Array.from({ length: n }, () => L[Math.floor(Math.random() * L.length)]).join('');
  const pan = `${pick(5)}${String(Math.floor(1000 + Math.random() * 9000))}${pick(1)}`;
  return { pan, gstin: `33${pan}1Z5` };
}
const form = (type: 'SHIPPER' | 'CARRIER', over: Record<string, unknown> = {}) => {
  const t = rnd();
  return { type, name: `Acme ${type.toLowerCase()} ${t}`, ...ids(), address: '12 Mount Road, Chennai', phone: '9840012345', adminName: `Admin ${t}`, adminEmail: `admin-${t}@acme-${t}.test`, ...(type === 'SHIPPER' ? { approvalLimit: '500000' } : {}), ...over };
};
const tokenOf = (invitePath: string) => invitePath.split('/').pop()!;

test.describe('Platform admin: customer accounts', () => {
  test('onboard a shipper and a carrier: the invited admin accepts and signs in to the tenant app; the company shows Onboarding', async ({ playwright, request }) => {
    const a = await staff(playwright);
    for (const type of ['SHIPPER', 'CARRIER'] as const) {
      const body = form(type);
      const res = await a.post(`${P}/companies`, { data: body });
      expect(res.status(), await res.text()).toBe(201);
      const out = await res.json();
      expect(out.firstAdmin.role).toBe(type === 'SHIPPER' ? 'LOGISTICS_HEAD' : 'OWNER');
      expect(out.company.status).toBe('INVITED');
      expect(out.invitePath).toMatch(/^\/invite\//);
      // Before the admin joins: Invited and Onboarding.
      let d = await (await a.get(`${P}/companies/${out.company.id}`)).json();
      expect(d.company.status).toBe('INVITED');
      expect(d.company.state).toBe('ONBOARDING');
      expect(d.users[0].status).toBe('INVITED');
      expect(JSON.stringify(d)).not.toMatch(/passwordHash|inviteToken|"token"/);
      // The admin sets their own password through the normal invite flow and signs in.
      const accept = await request.post(`${API_URL}/invites/${tokenOf(out.invitePath)}`, { data: { password: 'Welcome@12345' } });
      expect(accept.status(), await accept.text()).toBe(200);
      const login = await request.post(`${API_URL}/auth/login`, { data: { email: body.adminEmail, password: 'Welcome@12345' } });
      expect(login.status()).toBe(200);
      expect((await login.json()).user.role).toBe(type === 'SHIPPER' ? 'LOGISTICS_HEAD' : 'OWNER');
      d = await (await a.get(`${P}/companies/${out.company.id}`)).json();
      expect(d.company.status).toBe('ACTIVE');
      expect(d.checklist.items.find((i: { key: string }) => i.key === 'admin_joined').done).toBe(true);
      expect(d.company.state).toBe('ONBOARDING');
      if (type === 'CARRIER') expect(d.checklist.items.map((i: { key: string }) => i.key)).toEqual(['admin_invited', 'admin_joined', 'lr_series', 'invoice_series', 'policy']);
    }
  });

  test('a duplicate GSTIN or admin email is refused, and a bad GSTIN or PAN is rejected field by field', async ({ playwright }) => {
    const a = await staff(playwright);
    const body = form('CARRIER');
    expect((await a.post(`${P}/companies`, { data: body })).status()).toBe(201);
    const dupGstin = await a.post(`${P}/companies`, { data: { ...form('SHIPPER'), gstin: body.gstin, pan: body.pan } });
    expect(dupGstin.status()).toBe(409);
    expect((await dupGstin.json()).error.fields.gstin).toBeTruthy();
    const dupEmail = await a.post(`${P}/companies`, { data: { ...form('SHIPPER'), adminEmail: body.adminEmail } });
    expect(dupEmail.status()).toBe(409);
    expect((await dupEmail.json()).error.fields.adminEmail).toBeTruthy();
    const bad = await a.post(`${P}/companies`, { data: { ...form('CARRIER'), gstin: 'NOT-A-GSTIN', pan: 'XYZ', adminEmail: 'nope' } });
    expect(bad.status()).toBe(400);
    expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(['adminEmail', 'gstin', 'pan']);
    const mismatch = await a.post(`${P}/companies`, { data: { ...form('CARRIER'), pan: 'AAAAA1111A' } });
    expect((await mismatch.json()).error.fields.pan).toMatch(/GSTIN/);
    // Two parallel creates with the same GSTIN: exactly one wins.
    const same = ids();
    const both = await Promise.all([a.post(`${P}/companies`, { data: { ...form('CARRIER'), ...same } }), a.post(`${P}/companies`, { data: { ...form('SHIPPER'), ...same } })]);
    expect(both.map((r) => r.status()).sort()).toEqual([201, 409]);
  });

  test('a name already in use is warned about, needs confirmation and is audited; a waiting carrier is pointed to', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const first = form('CARRIER', { name: `Twin Roadways ${rnd()}` });
    const made = await (await a.post(`${P}/companies`, { data: first })).json();
    const again = form('SHIPPER', { name: `  ${first.name.toUpperCase()} ` });
    const warned = await a.post(`${P}/companies`, { data: again });
    expect(warned.status()).toBe(409);
    const fields = (await warned.json()).error.fields;
    expect(fields.duplicateName).toContain(first.name);
    expect(fields.duplicateName).not.toContain('waiting for approval');
    expect(fields.waitingCompanyId).toBeUndefined();
    const sent = await a.post(`${P}/companies`, { data: { ...again, confirmDuplicateName: true } });
    expect(sent.status(), await sent.text()).toBe(201);
    const id = (await sent.json()).company.id as string;
    const row = db<{ data: { sameNameConfirmed: string[] } }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)}, action: 'COMPANY_CREATED' } })`)[0];
    expect(row.data.sameNameConfirmed).toEqual([made.company.id]);

    const anita = await asUser(request, USERS.shipperHead);
    const added = await anita.post('/carriers', { name: `Waiting Twin ${rnd()}`, phone: `98${Math.floor(10000000 + Math.random() * 89999999)}` });
    expect(added.status(), await added.text()).toBe(201);
    const carrier = (await added.json()).carrier as { id: string; name: string };
    const second = await a.post(`${P}/companies`, { data: form('CARRIER', { name: carrier.name.toLowerCase() }) });
    expect(second.status()).toBe(409);
    const warning = (await second.json()).error.fields;
    expect(warning.duplicateName).toContain('waiting for approval: approve that one instead');
    expect(warning.waitingCompanyId).toBe(carrier.id);
  });

  test('support staff can read accounts but every write is 403; a tenant token is 401', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const made = await (await a.post(`${P}/companies`, { data: form('CARRIER') })).json();
    const id = made.company.id as string;
    const s = await staff(playwright, SUPPORT);
    expect((await s.get(`${P}/companies`)).status()).toBe(200);
    expect((await s.get(`${P}/companies/${id}`)).status()).toBe(200);
    const writes = [
      s.post(`${P}/companies`, { data: form('SHIPPER') }),
      s.patch(`${P}/companies/${id}`, { data: { name: 'Renamed' } }),
      s.post(`${P}/companies/${id}/resend-invite`),
      s.put(`${P}/companies/${id}/lr-series`, { data: { prefix: 'ZZ', nextNumber: 1 } }),
      s.put(`${P}/companies/${id}/invoice-series`, { data: { prefix: 'ZZ', nextNumber: 1 } }),
      s.post(`${P}/companies/${id}/suspend`, { data: { reason: 'support tries it' } }),
      s.post(`${P}/companies/${id}/reactivate`),
    ];
    for (const r of await Promise.all(writes)) expect(r.status()).toBe(403);
    expect((await (await a.get(`${P}/companies/${id}`)).json()).company.name).toBe(made.company.name);
    // A tenant (shipper) token is not a staff session.
    const login = await request.post(`${API_URL}/auth/login`, { data: { email: USERS.shipperHead.email, password: USERS.shipperHead.password } });
    const token = (await login.json()).token as string;
    const fresh = await playwright.request.newContext();
    expect((await fresh.get(`${P}/companies`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
    expect((await fresh.get(`${P}/companies`)).status()).toBe(401);
  });

  test('list filters and search; profile edit is audited; status cannot be edited through PATCH', async ({ playwright }) => {
    const a = await staff(playwright);
    const body = form('SHIPPER');
    const made = await (await a.post(`${P}/companies`, { data: body })).json();
    const id = made.company.id as string;
    const byName = await (await a.get(`${P}/companies?q=${encodeURIComponent(body.name)}`)).json();
    expect(byName.companies.map((c: { id: string }) => c.id)).toEqual([id]);
    expect(byName.companies[0]).toMatchObject({ type: 'SHIPPER', state: 'ONBOARDING', status: 'INVITED', users: 1 });
    expect((await (await a.get(`${P}/companies?type=CARRIER&q=${encodeURIComponent(body.name)}`)).json()).companies).toHaveLength(0);
    expect((await (await a.get(`${P}/companies?status=ONBOARDING&q=${encodeURIComponent(body.name)}`)).json()).companies).toHaveLength(1);
    expect((await (await a.get(`${P}/companies?status=LIVE&q=${encodeURIComponent(body.name)}`)).json()).companies).toHaveLength(0);
    const edit = await a.patch(`${P}/companies/${id}`, { data: { name: `${body.name} Ltd`, address: 'New address, Madurai' } });
    expect(edit.status(), await edit.text()).toBe(200);
    expect((await a.patch(`${P}/companies/${id}`, { data: { status: 'ACTIVE' } })).status()).toBe(400);
    expect((await a.patch(`${P}/companies/${id}`, { data: { gstin: 'bad' } })).status()).toBe(400);
    const row = db<{ actor: string; actorType: string; data: { before: { name: string }; after: { name: string } } }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)}, action: 'COMPANY_PROFILE_UPDATED' } })`)[0];
    expect(row.actorType).toBe('PLATFORM');
    expect(row.data.before.name).toBe(body.name);
    expect(row.data.after.name).toBe(`${body.name} Ltd`);
  });

  test('resend invite: a new link works and the old one stops; not after the admin has joined', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const made = await (await a.post(`${P}/companies`, { data: form('CARRIER') })).json();
    const id = made.company.id as string;
    const again = await (await a.post(`${P}/companies/${id}/resend-invite`)).json();
    expect(again.invitePath).not.toBe(made.invitePath);
    expect((await request.get(`${API_URL}/invites/${tokenOf(made.invitePath)}`)).status()).toBe(404);
    expect((await request.get(`${API_URL}/invites/${tokenOf(again.invitePath)}`)).status()).toBe(200);
    expect((await request.post(`${API_URL}/invites/${tokenOf(again.invitePath)}`, { data: { password: 'Welcome@12345' } })).status()).toBe(200);
    expect((await a.post(`${P}/companies/${id}/resend-invite`)).status()).toBe(400);
    const audit = db<{ data: Record<string, unknown> }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)}, action: 'INVITE_RESENT' } })`);
    expect(audit).toHaveLength(1);
    expect(JSON.stringify(audit[0].data)).not.toContain(tokenOf(again.invitePath));
  });

  test('LR series: set, raise, never lower; prefix locked and numbers never reused once an LR is issued; all audited', async ({ playwright }) => {
    const a = await staff(playwright);
    const made = await (await a.post(`${P}/companies`, { data: form('CARRIER') })).json();
    const id = made.company.id as string;
    const put = (data: unknown) => a.put(`${P}/companies/${id}/lr-series`, { data });
    expect((await put({ prefix: 'x', nextNumber: 1 })).status()).toBe(400);
    expect((await put({ prefix: 'AC', nextNumber: 0 })).status()).toBe(400);
    expect((await put({ prefix: 'AC', nextNumber: 5 })).status()).toBe(200);
    const lower = await put({ prefix: 'AC', nextNumber: 3 });
    expect(lower.status()).toBe(400);
    expect((await lower.json()).error.fields.nextNumber).toMatch(/cannot go down/);
    expect((await put({ prefix: 'AC', nextNumber: 12 })).status()).toBe(200);
    // Issue an LR (AC-000020) straight into the test database: the series is then below an issued number and the prefix is locked.
    db(`const t = await p.trip.create({ data: { shipperId: (await p.company.findFirst({ where: { type: 'SHIPPER' } })).id, carrierId: ${q(id)} } }); await p.document.create({ data: { tripId: t.id, kind: 'LR', number: 'AC-000020' } });`);
    const reuse = await put({ prefix: 'AC', nextNumber: 15 });
    expect(reuse.status()).toBe(400);
    expect(JSON.stringify(await reuse.json())).toMatch(/already issued|cannot go down|Use 21/);
    const prefix = await put({ prefix: 'ZZ', nextNumber: 30 });
    expect(prefix.status()).toBe(400);
    expect((await prefix.json()).error.fields.prefix).toMatch(/cannot change/);
    expect((await put({ prefix: 'AC', nextNumber: 30 })).status()).toBe(200);
    const view = (await (await a.get(`${P}/companies/${id}`)).json()).series.lr;
    expect(view).toMatchObject({ prefix: 'AC', nextNumber: 30, issued: 1, locked: true });
    const rows = db<{ data: { before: unknown; after: { nextNumber: number } } }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)}, action: 'LR_SERIES_SET' }, orderBy: { createdAt: 'asc' } })`);
    expect(rows.map((r) => r.data.after.nextNumber)).toEqual([5, 12, 30]);
    // A shipper has no series.
    const shipper = await (await a.post(`${P}/companies`, { data: form('SHIPPER') })).json();
    expect((await a.put(`${P}/companies/${shipper.company.id}/lr-series`, { data: { prefix: 'AC', nextNumber: 1 } })).status()).toBe(400);
  });

  test('invoice series: never lower, never below an issued invoice, prefix locked once one is raised', async ({ playwright }) => {
    const a = await staff(playwright);
    const made = await (await a.post(`${P}/companies`, { data: form('CARRIER') })).json();
    const id = made.company.id as string;
    const put = (data: unknown) => a.put(`${P}/companies/${id}/invoice-series`, { data });
    expect((await put({ prefix: 'INV', nextNumber: 10 })).status()).toBe(200);
    expect((await put({ prefix: 'INV', nextNumber: 9 })).status()).toBe(400);
    db(`const t = await p.trip.create({ data: { shipperId: (await p.company.findFirst({ where: { type: 'SHIPPER' } })).id, carrierId: ${q(id)} } }); await p.invoice.create({ data: { number: 'INV/26-27/0010', tripId: t.id, carrierId: ${q(id)}, freight: 1000, total: 1000, dueDate: new Date() } }); await p.carrierInvoiceSeries.update({ where: { companyId: ${q(id)} }, data: { nextNumber: 11 } });`);
    expect((await put({ prefix: 'INV', nextNumber: 10 })).status()).toBe(400);
    expect((await put({ prefix: 'BILL', nextNumber: 50 })).status()).toBe(400);
    expect((await put({ prefix: 'INV', nextNumber: 40 })).status()).toBe(200);
    expect(db<{ nextNumber: number }>(`return p.carrierInvoiceSeries.findUnique({ where: { companyId: ${q(id)} } })`).nextNumber).toBe(40);
    expect(db<unknown[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)}, action: 'INVOICE_SERIES_SET' } })`)).toHaveLength(2);
  });

  test('suspend and reactivate under /companies: the detail shows the notice impact and the audit has both rows', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const body = form('CARRIER');
    const made = await (await a.post(`${P}/companies`, { data: body })).json();
    const id = made.company.id as string;
    await request.post(`${API_URL}/invites/${tokenOf(made.invitePath)}`, { data: { password: 'Welcome@12345' } });
    expect((await a.post(`${P}/companies/${id}/suspend`, { data: { reason: 'x' } })).status()).toBe(400);
    expect((await a.post(`${P}/companies/${id}/suspend`, { data: { reason: 'Unpaid platform fee' } })).status()).toBe(200);
    const d = await (await a.get(`${P}/companies/${id}`)).json();
    expect(d.company).toMatchObject({ state: 'SUSPENDED', status: 'SUSPENDED', suspendedReason: 'Unpaid platform fee' });
    expect(d.suspendImpact).toEqual({ waitingShipments: 0 });
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: body.adminEmail, password: 'Welcome@12345' } })).status()).toBe(401);
    expect((await a.post(`${P}/companies/${id}/reactivate`)).status()).toBe(200);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: body.adminEmail, password: 'Welcome@12345' } })).status()).toBe(200);
    const actions = db<{ action: string; actorType: string }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(id)} }, orderBy: { createdAt: 'asc' } })`);
    // The admin joining flips the company to ACTIVE (written by the invite flow as a USER row); staff rows are all PLATFORM.
    expect(actions.map((r) => r.action)).toEqual(['COMPANY_CREATED', 'COMPANY_ACTIVATED', 'COMPANY_SUSPENDED', 'COMPANY_REACTIVATED']);
    expect(actions.filter((r) => r.action !== 'COMPANY_ACTIVATED').every((r) => r.actorType === 'PLATFORM')).toBe(true);
  });
});

test.describe('Platform admin: no route decides for a customer', () => {
  test('the platform router has no path or handler that approves, awards, accepts, pays or decides', () => {
    const src = fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', 'platform.routes.ts'), 'utf8');
    const routes = [...src.matchAll(/platformRouter\.(get|post|put|patch|delete)\(\s*'([^']+)'(.*)/g)].map((m) => ({ verb: m[1], path: m[2], rest: m[3] }));
    expect(routes.length).toBeGreaterThan(10);
    const banned = /approv|award|accept|\bpay|payment|decid|reject|settle|confirm|sign-?in-?as|impersonat|set-?password/i;
    // The one exception, matched exactly: onboarding a carrier a shipper added (creates its first login, decides no load or money).
    const onboarding = (r: { verb: string; path: string; rest: string }) => r.verb === 'post' && r.path === '/companies/:id/approve' && r.rest.trim() === ', requirePlatform(PLATFORM_ADMIN), c.approveCompany);';
    const offenders = routes.filter((r) => !onboarding(r) && (banned.test(r.path) || banned.test(r.rest)));
    expect(offenders, `These platform routes look like they decide for a customer: ${JSON.stringify(offenders)}`).toEqual([]);
    // No platform source file may import the modules that decide for a customer.
    const dir = path.join(BACKEND, 'src', 'modules', 'platform');
    const forbidden = /from\s+['"][^'"]*\/(tender|approvals|billing|payments?|invoices?)(\/|['"])/;
    const imports = fs.readdirSync(dir).filter((n) => n.endsWith('.ts')).filter((n) => fs.readFileSync(path.join(dir, n), 'utf8').split('\n').some((l) => forbidden.test(l) || /from\s+['"][^'"]*(invoice\.issue|invoice-issue|\/payment)/i.test(l)));
    expect(imports, 'platform modules must not import tender, approvals, billing, payment or invoice-issue code').toEqual([]);
    // Every write route is behind (the staff invite link, like login, is public and one-time) requirePlatform(PLATFORM_ADMIN) (login excepted).
    for (const r of routes.filter((r) => r.verb !== 'get' && r.path !== '/auth/login' && r.path !== '/auth/logout' && r.path !== '/auth/invite')) expect(r.rest, `${r.verb} ${r.path}`).toContain('requirePlatform(PLATFORM_ADMIN)');
  });
});
