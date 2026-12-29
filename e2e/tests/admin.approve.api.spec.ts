import { execFileSync } from 'child_process';
import path from 'path';
import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { asUser, uniq, USERS } from './helpers';

/** Platform admin: give a carrier that a shipper added its first login (docs/admin). */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };
const SUPPORT = { email: 'support@digitrell.test', password: 'Platform@1234' };

const BACKEND = path.join(__dirname, '..', '..', 'backend');
function db<T = unknown>(body: string): T {
  const script = `const {PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await (async()=>{${body}})();process.stdout.write(JSON.stringify(r??null));})().finally(()=>p.$disconnect());`;
  return JSON.parse(execFileSync('node', ['-e', script], { cwd: BACKEND, env: { ...process.env, DATABASE_URL: testDatabaseUrl() }, encoding: 'utf8' })) as T;
}

async function staff(playwright: Playwright, who = ADMIN): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext();
  expect((await ctx.post(`${P}/auth/login`, { data: who })).status()).toBe(200);
  return ctx;
}
function ids() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = (n: number) => Array.from({ length: n }, () => L[Math.floor(Math.random() * L.length)]).join('');
  const pan = `${pick(5)}${Math.floor(1000 + Math.random() * 9000)}${pick(1)}`;
  return { pan, gstin: `33${pan}1Z5` };
}
const mobile = () => `98${Math.floor(10000000 + Math.random() * 89999999)}`;
const owner = () => {
  const t = uniq();
  return { adminName: `Owner ${t}`, adminEmail: `owner-${t}@approve-${t}.test`, verificationNote: 'Called the owner and saw the GST certificate' };
};

/** The name and contact mobile staff saw, which approval requires (the mobile may be blank). */
const asSeen = (c: { name: string }) => ({ name: c.name, phone: '' });

/** The shipper adds a carrier that is not on DigitRell. */
async function shipperAdds(request: APIRequestContext, extra: Record<string, unknown> = {}) {
  const anita = await asUser(request, USERS.shipperHead);
  const res = await anita.post('/carriers', { name: `Approve Me ${uniq()}`, phone: mobile(), ...extra });
  expect(res.status(), await res.text()).toBe(201);
  return { anita, carrier: (await res.json()).carrier as { id: string; name: string } };
}

test.describe('Platform admin: approve a carrier a shipper added', () => {
  test('waiting, approved, link accepted: the carrier signs in as the same company on the shipper list', async ({ playwright, request }) => {
    const tax = ids();
    const { anita, carrier } = await shipperAdds(request, { gstin: tax.gstin, internalNote: 'secret-note-xyz' });
    const a = await staff(playwright);
    const list = await (await a.get(`${P}/companies?status=WAITING_APPROVAL&q=${encodeURIComponent(carrier.name)}`)).json();
    expect(list.companies.map((c: { id: string }) => c.id)).toEqual([carrier.id]);
    expect(list.companies[0].waitingApproval).toBe(true);
    expect(list.waitingApproval).toBeGreaterThan(0);
    expect((await (await a.get(`${P}/companies?status=WAITING_APPROVAL&type=SHIPPER`)).json()).companies).toEqual([]);

    const detail = await (await a.get(`${P}/companies/${carrier.id}`)).json();
    expect(detail.company.waitingApproval).toBe(true);
    expect(detail.approval.addedBy.map((s: { name: string }) => s.name)).toEqual([USERS.shipperHead.company]);
    expect(detail.approval.gstin).toBe(tax.gstin);
    expect(JSON.stringify(detail)).not.toContain('secret-note-xyz');

    // The GSTIN the shipper recorded is not on the company yet, so it must be sent; a password sent by staff is ignored.
    const who = { ...owner(), ...asSeen(carrier), adminPhone: mobile() };
    const bare = await a.post(`${P}/companies/${carrier.id}/approve`, { data: who });
    expect(bare.status()).toBe(400);
    expect(Object.keys((await bare.json()).error.fields)).toEqual(['gstin']);
    const res = await a.post(`${P}/companies/${carrier.id}/approve`, { data: { ...who, ...tax, password: 'StaffChose@123' } });
    expect(res.status(), await res.text()).toBe(201);
    const out = await res.json();
    expect(out.company).toMatchObject({ id: carrier.id, type: 'CARRIER', status: 'INVITED' });
    expect(out.firstAdmin).toMatchObject({ role: 'OWNER', email: who.adminEmail });
    expect(out.invitePath).toMatch(/^\/invite\//);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: who.adminEmail, password: 'StaffChose@123' } })).status()).not.toBe(200);
    const after = await (await a.get(`${P}/companies/${carrier.id}`)).json();
    expect(after.company).toMatchObject({ waitingApproval: false, gstin: tax.gstin });
    expect(after.approval).toBeNull();
    const audit = await (await a.get(`${P}/audit?company=${carrier.id}`)).json();
    expect(audit.entries.every((e: { companyId: string }) => e.companyId === carrier.id)).toBe(true);
    const row = audit.entries.find((e: { action: string }) => e.action === 'COMPANY_APPROVED');
    expect(row.reason).toBe(who.verificationNote);
    expect(row.data.firstAdmin).toMatchObject({ name: who.adminName, email: who.adminEmail });
    expect(row.data.firstAdmin.phone).toContain(who.adminPhone.slice(-4));
    expect(row.data.firstAdmin.phone).not.toContain(who.adminPhone);

    // The one-time token is neither in the stored audit row nor in the account detail.
    const token = out.invitePath.split('/').pop() as string;
    const raw = JSON.stringify(db(`return p.auditLog.findMany({ where: { companyId: '${carrier.id}' } })`));
    expect(raw).toContain('COMPANY_APPROVED');
    expect(raw).not.toContain(token);
    expect(JSON.stringify(after)).not.toContain(token);
    const accept = await request.post(`${API_URL}/invites/${token}`, { data: { password: 'Welcome@12345' } });
    expect(accept.status(), await accept.text()).toBe(200);
    const login = await request.post(`${API_URL}/auth/login`, { data: { email: who.adminEmail, password: 'Welcome@12345' } });
    expect(login.status()).toBe(200);
    expect((await login.json()).user.role).toBe('OWNER');
    expect((await (await a.get(`${P}/companies/${carrier.id}`)).json()).company.status).toBe('ACTIVE');
    const mine = (await (await anita.get('/carriers')).json()).carriers.find((c: { id: string }) => c.id === carrier.id);
    expect(mine.status).toBe('ACTIVE');
  });

  test('support and tenant sessions are refused; two approvals in parallel make one owner, and a later one is 409', async ({ playwright, request }) => {
    const { carrier } = await shipperAdds(request);
    const url = `${P}/companies/${carrier.id}/approve`;
    const s = await staff(playwright, SUPPORT);
    const body = () => ({ ...owner(), ...asSeen(carrier), ...ids() });
    expect((await s.post(url, { data: body() })).status()).toBe(403);
    const tenant = await request.post(`${API_URL}/auth/login`, { data: { email: USERS.shipperHead.email, password: USERS.shipperHead.password } });
    const fresh = await playwright.request.newContext();
    expect((await fresh.post(url, { headers: { Authorization: `Bearer ${(await tenant.json()).token}` }, data: body() })).status()).toBe(401);

    const a = await staff(playwright);
    const both = await Promise.all([a.post(url, { data: body() }), a.post(url, { data: body() })]);
    expect(both.map((r) => r.status()).sort()).toEqual([201, 409]);
    expect((await a.post(url, { data: body() })).status()).toBe(409);
    const d = await (await a.get(`${P}/companies/${carrier.id}`)).json();
    expect(d.users).toHaveLength(1);
  });

  test('the verification note is required; support gets no GSTIN or PAN; shippers who disagree are flagged and not prefilled', async ({ playwright, request }) => {
    const first = ids();
    const second = ids();
    const { carrier } = await shipperAdds(request, { gstin: first.gstin, pan: first.pan });
    const meera = await asUser(request, USERS.otherShipper);
    const listed = await meera.post('/carriers', { name: carrier.name, phone: mobile(), gstin: second.gstin });
    expect(listed.status(), await listed.text()).toBe(201);
    expect((await listed.json()).carrier.id).toBe(carrier.id);

    const a = await staff(playwright);
    const admin = (await (await a.get(`${P}/companies/${carrier.id}`)).json()).approval;
    expect(admin).toMatchObject({ gstin: null, gstinDisputed: true, pan: first.pan, panDisputed: false });
    expect(admin.addedBy.map((s: { gstin: string }) => s.gstin)).toEqual([first.gstin, second.gstin]);
    const s = await staff(playwright, SUPPORT);
    const seen = await (await s.get(`${P}/companies/${carrier.id}`)).json();
    expect(seen.approval.addedBy.map((x: { name: string }) => x.name)).toEqual([USERS.shipperHead.company, USERS.otherShipper.company]);
    for (const secret of [first.gstin, first.pan, second.gstin]) expect(JSON.stringify(seen)).not.toContain(secret);

    const res = await a.post(`${P}/companies/${carrier.id}/approve`, { data: { ...owner(), ...asSeen(carrier), ...first, verificationNote: '  ' } });
    expect(res.status()).toBe(400);
    expect(Object.keys((await res.json()).error.fields)).toEqual(['verificationNote']);
  });

  test('a name another company already has is warned about and needs confirmation', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const { carrier } = await shipperAdds(request);
    // The clashing name is a carrier of this test's own: renaming to a seeded name would leave two of it in the shipper's list.
    const twin = (await shipperAdds(request)).carrier.name as string;
    const url = `${P}/companies/${carrier.id}/approve`;
    const body = { ...owner(), ...ids(), phone: '', name: twin.toUpperCase() };
    const warned = await a.post(url, { data: body });
    expect(warned.status()).toBe(409);
    expect((await warned.json()).error.fields.duplicateName).toContain(twin);
    expect((await (await a.get(`${P}/companies/${carrier.id}`)).json()).company.waitingApproval).toBe(true);
    // % and _ are ordinary characters, not wildcards.
    const sent = await a.post(url, { data: { ...body, confirmDuplicateName: true } });
    expect(sent.status(), await sent.text()).toBe(201);
    const other = await shipperAdds(request);
    const wild = await a.post(`${P}/companies/${other.carrier.id}/approve`, { data: { ...owner(), ...ids(), phone: '', name: `${twin.slice(0, -3)}%` } });
    expect(wild.status(), await wild.text()).toBe(201);
  });

  test('GSTIN, email and mobile clashes name the field and leave the carrier waiting; other companies are refused', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const taken = { ...ids(), phone: mobile() };
    const takenOwner = { ...owner(), adminPhone: mobile() };
    const first = await a.post(`${P}/companies`, { data: { type: 'CARRIER', name: `Taken ${uniq()}`, ...taken, ...takenOwner } });
    expect(first.status(), await first.text()).toBe(201);
    const { carrier } = await shipperAdds(request);
    const url = `${P}/companies/${carrier.id}/approve`;
    for (const [field, body] of [
      ['gstin', { ...owner(), gstin: taken.gstin, pan: taken.pan }],
      ['adminEmail', { ...owner(), ...ids(), adminEmail: takenOwner.adminEmail }],
      ['adminPhone', { ...owner(), ...ids(), adminPhone: takenOwner.adminPhone }],
    ] as const) {
      const res = await a.post(url, { data: { ...asSeen(carrier), ...body } });
      expect(res.status(), field).toBe(409);
      expect((await res.json()).error.fields[field]).toBeTruthy();
    }
    expect((await (await a.get(`${P}/companies/${carrier.id}`)).json()).company.waitingApproval).toBe(true);

    // Suspended (still nobody to sign in), shipper and unknown companies are refused.
    expect((await a.post(`${P}/companies/${carrier.id}/suspend`, { data: { reason: 'not a real carrier' } })).status()).toBe(200);
    const suspended = await a.post(url, { data: { ...owner(), ...asSeen(carrier), ...ids() } });
    expect(suspended.status()).toBe(409);
    expect((await suspended.json()).error.message).toMatch(/suspended/i);
    const shipper = await a.post(`${P}/companies`, { data: { type: 'SHIPPER', name: `Ship ${uniq()}`, ...ids(), ...owner(), approvalLimit: '1000' } });
    const shipperId = (await shipper.json()).company.id;
    expect((await a.post(`${P}/companies/${shipperId}/approve`, { data: { ...owner(), ...ids() } })).status()).toBe(409);
    expect((await a.post(`${P}/companies/nope/approve`, { data: owner() })).status()).toBe(404);
  });

  test('name and mobile must be sent; a blank mobile is accepted', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const { carrier } = await shipperAdds(request);
    const url = `${P}/companies/${carrier.id}/approve`;
    for (const field of ['name', 'phone'] as const) {
      const data: Record<string, unknown> = { ...owner(), ...ids(), ...asSeen(carrier) };
      delete data[field];
      const res = await a.post(url, { data });
      expect(res.status(), field).toBe(400);
      expect(Object.keys((await res.json()).error.fields)).toEqual([field]);
    }
    expect((await (await a.get(`${P}/companies/${carrier.id}`)).json()).company.waitingApproval).toBe(true);
    const ok = await a.post(url, { data: { ...owner(), ...ids(), ...asSeen(carrier) } });
    expect(ok.status(), await ok.text()).toBe(201);
  });

  test('a profile edit racing an approval with the same GSTIN never fails with a server error', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const other = await a.post(`${P}/companies`, { data: { type: 'CARRIER', name: `Edited ${uniq()}`, ...ids(), ...owner() } });
    expect(other.status(), await other.text()).toBe(201);
    const otherId = (await other.json()).company.id as string;
    for (let i = 0; i < 8; i += 1) {
      const { carrier } = await shipperAdds(request);
      const tax = ids();
      // Half the rounds edit the carrier being approved (the deadlock case), half another company (a true clash).
      const same = i % 4 < 2;
      const approve = () => a.post(`${P}/companies/${carrier.id}/approve`, { data: { ...owner(), ...asSeen(carrier), ...tax } });
      const edit = () => a.patch(`${P}/companies/${same ? carrier.id : otherId}`, { data: tax });
      const [x, y] = await Promise.all(i % 2 ? [approve(), edit()] : [edit(), approve()]);
      const [ok, patched] = i % 2 ? [x, y] : [y, x];
      if (same) expect([ok.status(), patched.status()], `${await ok.text()} ${await patched.text()}`).toEqual([201, 200]);
      else expect([[201, 409], [409, 200]], `${await ok.text()} ${await patched.text()}`).toContainEqual([ok.status(), patched.status()]);
    }
  });
});

