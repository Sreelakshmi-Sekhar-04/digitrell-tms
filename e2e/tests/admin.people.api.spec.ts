import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL, testDatabaseUrl } from '../test-env';
import { USERS, asUser } from './helpers';

/** Platform admin stage 3: people search and read-only support views (docs/admin). */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };
const SUPPORT = { email: 'support@digitrell.test', password: 'Platform@1234' };
const BACKEND = path.join(__dirname, '..', '..', 'backend');
const q = (v: string) => JSON.stringify(v);
const REASON = 'Customer called about a missing shipment';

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
function ids() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = (n: number) => Array.from({ length: n }, () => L[Math.floor(Math.random() * L.length)]).join('');
  const pan = `${pick(5)}${String(Math.floor(1000 + Math.random() * 9000))}${pick(1)}`;
  return { pan, gstin: `33${pan}1Z5` };
}

/** A fresh shipper whose first admin has joined; returns what the tests need. */
async function onboard(a: APIRequestContext, request: APIRequestContext) {
  const t = rnd();
  const email = `head-${t}@people-${t}.test`;
  const res = await a.post(`${P}/companies`, { data: { type: 'SHIPPER', name: `People ${t}`, ...ids(), address: '1 Test Road, Chennai', phone: '9840012345', adminName: `Head ${t}`, adminEmail: email, approvalLimit: '1000' } });
  expect(res.status(), await res.text()).toBe(201);
  const out = await res.json();
  expect((await request.post(`${API_URL}/invites/${out.invitePath.split('/').pop()}`, { data: { password: 'Welcome@12345' } })).status()).toBe(200);
  return { companyId: out.company.id as string, adminId: out.firstAdmin.id as string, email, password: 'Welcome@12345', name: `Head ${t}`, t };
}
const auditRows = (companyId: string, action: string) =>
  db<{ actor: string; actorType: string; reason: string; data: Record<string, unknown> }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(companyId)}, action: ${q(action)} }, orderBy: { createdAt: 'asc' } })`);

test.describe('Platform admin: people', () => {
  test('search masks phones to the last four, matches a full phone only, and never returns secrets', async ({ playwright }) => {
    const s = await staff(playwright, SUPPORT);
    const u = db<{ name: string; phone: string }>(`return p.user.findFirst({ where: { phone: { not: null }, role: { not: 'DRIVER' } }, select: { name: true, phone: true } })`);
    const byName = await (await s.get(`${P}/people?q=${encodeURIComponent(u.name)}`)).json();
    const hit = byName.people.find((x: { name: string }) => x.name === u.name);
    expect(hit.phone).toMatch(/\*/);
    expect(hit.phone.slice(-4)).toBe(u.phone.slice(-4));
    expect(hit.phone).not.toBe(u.phone);
    expect(JSON.stringify(byName)).not.toMatch(/passwordHash|inviteToken|"token"|sessions/);
    // Exact phone finds the person; a partial number finds nobody.
    const exact = await (await s.get(`${P}/people?q=${encodeURIComponent(u.phone)}`)).json();
    expect(exact.people.some((x: { name: string }) => x.name === u.name)).toBe(true);
    const partial = await (await s.get(`${P}/people?q=${encodeURIComponent(u.phone.slice(-6))}`)).json();
    expect(partial.people.filter((x: { name: string }) => x.name === u.name)).toEqual([]);
    expect((await s.get(`${P}/people?q=ab`)).status()).toBe(400);
  });

  test('% and _ are plain characters: they cannot be used to list addresses or names', async ({ playwright }) => {
    const s = await staff(playwright, SUPPORT);
    for (const term of ['%@%', '%%%', '___', '_@_']) {
      const res = await s.get(`${P}/people?q=${encodeURIComponent(term)}`);
      expect(res.status(), term).toBe(200);
      for (const x of (await res.json()).people as { name: string; email: string | null }[])
        expect(`${x.name} ${x.email ?? ''}`, term).toContain(term);
    }
  });

  test('a driver who has not joined is found by the full mobile, masked, though their login holds none', async ({ playwright, request }) => {
    const s = await staff(playwright, SUPPORT);
    const vijay = await asUser(request, USERS.carrier);
    const digits = String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
    const name = `Unjoined ${rnd()}`;
    const res = await vijay.post('/carrier/drivers', { name, phone: `+9196${digits}`, licenceNumber: `TN092018${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`, licenceClass: 'HGV', licenceExpiry: '2030-01-01' });
    expect(res.status(), await res.text()).toBe(201);
    const found = await (await s.get(`${P}/people?q=96${digits}`)).json();
    expect(found.people).toEqual([expect.objectContaining({ name, kind: 'DRIVER', status: 'INVITED', phone: expect.stringContaining(digits.slice(-4)) })]);
    expect(found.people[0].phone).toMatch(/\*/);
  });

  test('SUPPORT cannot act on people; a platform admin needs a reason, and every action is audited with it', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const sup = await staff(playwright, SUPPORT);
    const c = await onboard(a, request);
    for (const act of ['resend-invite', 'reset-link', 'unlock', 'deactivate', 'reactivate']) {
      expect((await sup.post(`${P}/people/${c.adminId}/${act}`, { data: { reason: REASON } })).status(), act).toBe(403);
      expect((await a.post(`${P}/people/${c.adminId}/${act}`, { data: {} })).status(), `${act} without reason`).toBe(400);
    }
    expect((await request.post(`${P}/people/${c.adminId}/unlock`, { data: { reason: REASON } })).status()).toBe(401);
    const un = await a.post(`${P}/people/${c.adminId}/unlock`, { data: { reason: REASON } });
    expect(un.status(), await un.text()).toBe(200);
    const row = auditRows(c.companyId, 'PERSON_UNLOCKED')[0];
    expect(row.actorType).toBe('PLATFORM');
    expect(row.reason).toBe(REASON);
  });

  test('unlock clears a locked sign-in; a reset link ends sessions, sets no password and is shown only under the dev opt-in', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const c = await onboard(a, request);
    for (let i = 0; i < 5; i++) await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: 'wrong-password-1' } });
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: c.password } })).status()).toBe(429);
    expect((await a.post(`${P}/people/${c.adminId}/unlock`, { data: { reason: REASON } })).status()).toBe(200);
    const login = await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: c.password } });
    expect(login.status()).toBe(200);
    const token = (await login.json()).token as string;
    // Reset link: sessions end, the old password is untouched, the link is the normal invite link.
    const before = db<{ passwordHash: string }>(`return p.user.findUnique({ where: { id: ${q(c.adminId)} }, select: { passwordHash: true } })`).passwordHash;
    const rl = await a.post(`${P}/people/${c.adminId}/reset-link`, { data: { reason: REASON } });
    expect(rl.status(), await rl.text()).toBe(200);
    const body = await rl.json();
    expect(body.sentTo).toBe(c.email);
    expect(body.sessionsEnded).toBeGreaterThanOrEqual(1);
    expect(body.invitePath).toMatch(/^\/invite\//); // the e2e server runs with PLATFORM_SHOW_INVITE_LINKS=1
    expect(JSON.stringify(body)).not.toMatch(/passwordHash/);
    expect(db<{ passwordHash: string }>(`return p.user.findUnique({ where: { id: ${q(c.adminId)} }, select: { passwordHash: true } })`).passwordHash).toBe(before);
    expect((await request.get(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
    const row = auditRows(c.companyId, 'PERSON_RESET_LINK_SENT')[0];
    expect(row.reason).toBe(REASON);
    expect(JSON.stringify(row.data)).not.toMatch(/inviteToken|\/invite\//);
    // The person sets their own password from the link.
    expect((await request.post(`${API_URL}/invites/${body.invitePath.split('/').pop()}`, { data: { password: 'Another@12345' } })).status()).toBe(200);
  });

  test('without the opt-in no link is returned: the only place links are built is gated on PLATFORM_SHOW_INVITE_LINKS outside production', () => {
    const svc = fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', 'platform.companies.service.ts'), 'utf8');
    expect(svc).toMatch(/inviteLinkOf = .*env\.platformShowInviteLinks/);
    expect(fs.readFileSync(path.join(BACKEND, 'src', 'config', 'env.ts'), 'utf8')).toMatch(/platformShowInviteLinks: !isProduction && process\.env\.PLATFORM_SHOW_INVITE_LINKS === '1'/);
    // Staff invite links are built in one place too, behind the same opt-in.
    const staffLine = /^export const staffInviteLink = \(plain: string\) => \(env\.platformShowInviteLinks \? \{ invitePath: `\/admin\/invite\/\$\{plain\}`, inviteUrl: `\$\{env\.appUrl\}\/admin\/invite\/\$\{plain\}` \} : \{ invitePath: null, inviteUrl: null \}\);\r?$/m;
    const staffSvc = fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', 'platform.staff.service.ts'), 'utf8');
    expect(staffSvc).toMatch(staffLine);
    // The plain staff token is made on one line and only ever handed to that gated builder.
    const plainLine = /^ *return \{ plain: inv\.inviteToken, data: \{ inviteToken: hashToken\(inv\.inviteToken\), inviteExpiresAt: inv\.inviteExpiresAt \} \};\r?$/m;
    expect(staffSvc).toMatch(plainLine);
    expect(staffSvc.match(/\.plain\b/g)?.length).toBe(staffSvc.match(/staffInviteLink\(inv\.plain\)/g)?.length);
    // Every link in a platform response goes through inviteLinkOf or staffInviteLink.
    for (const f of fs.readdirSync(path.join(BACKEND, 'src', 'modules', 'platform')).filter((n) => n.endsWith('.ts')))
      if (f !== 'platform.companies.service.ts') expect(fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', f), 'utf8').replace(staffLine, '').replace(plainLine, ''), f).not.toMatch(/inviteToken\s*[,}]|\/invite\/\$\{/);
  });

  test('the last active top-role admin of a company cannot be deactivated; others can, and their sessions end', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const c = await onboard(a, request);
    const last = await a.post(`${P}/people/${c.adminId}/deactivate`, { data: { reason: REASON } });
    expect(last.status()).toBe(400);
    expect((await last.json()).error.message).toMatch(/last active/i);
    // A second logistics head and an approver.
    const t = rnd();
    const mk = (role: string, n: string) => db<string>(`return (await p.user.create({ data: { companyId: ${q(c.companyId)}, name: ${q(n)}, email: ${q(`${n}-${t}@people-${t}.test`)}, role: ${q(role)}, passwordHash: 'not-a-real-hash', isActive: true } })).id`);
    const second = mk('LOGISTICS_HEAD', 'second');
    const approver = mk('APPROVER', 'approver');
    expect((await a.post(`${P}/people/${approver}/deactivate`, { data: { reason: REASON } })).status()).toBe(200);
    expect((await a.post(`${P}/people/${c.adminId}/deactivate`, { data: { reason: REASON } })).status()).toBe(200);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: c.password } })).status()).toBe(401);
    // Now the second head is the last one.
    expect((await a.post(`${P}/people/${second}/deactivate`, { data: { reason: REASON } })).status()).toBe(400);
    expect((await a.post(`${P}/people/${c.adminId}/reactivate`, { data: { reason: REASON } })).status()).toBe(200);
    expect((await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: c.password } })).status()).toBe(200);
    expect(auditRows(c.companyId, 'PERSON_DEACTIVATED').map((r) => r.reason)).toEqual([REASON, REASON]);
  });

  test('resend invite works for someone who has not joined and refuses someone who has', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const c = await onboard(a, request);
    expect((await a.post(`${P}/people/${c.adminId}/resend-invite`, { data: { reason: REASON } })).status()).toBe(400);
    const t = rnd();
    const pending = db<string>(`return (await p.user.create({ data: { companyId: ${q(c.companyId)}, name: 'Pending', email: ${q(`pending-${t}@people-${t}.test`)}, role: 'APPROVER', inviteToken: ${q('tok-' + t)}, inviteExpiresAt: new Date(Date.now() - 1000) } })).id`);
    const res = await a.post(`${P}/people/${pending}/resend-invite`, { data: { reason: REASON } });
    expect(res.status(), await res.text()).toBe(200);
    expect(auditRows(c.companyId, 'PERSON_INVITE_RESENT')[0].reason).toBe(REASON);
  });
});

test.describe('Platform admin: read-only support views', () => {
  const shipperId = () => db<string>(`return (await p.company.findFirst({ where: { name: ${q(USERS.demoHead.company)} } })).id`);
  // A carrier with loads (a fresh database may have none: then only the shipper half runs).
  const carrierId = () => db<string | null>(`return (await p.trip.findFirst({ where: { carrierId: { not: null } }, select: { carrierId: true } }))?.carrierId ?? null`);
  const views = (companyId: string) => db<{ actor: string; actorType: string; reason: string; data: { view: string } }[]>(`return p.auditLog.findMany({ where: { companyId: ${q(companyId)}, action: 'SUPPORT_VIEW' }, orderBy: { createdAt: 'asc' } })`);

  test('a reason is required, SUPPORT can view, and every view writes a SUPPORT_VIEW row with it', async ({ playwright, request }) => {
    const s = await staff(playwright, SUPPORT);
    const id = shipperId();
    expect((await request.get(`${P}/support/${id}/shipments?reason=${encodeURIComponent(REASON)}`)).status()).toBe(401);
    expect((await s.get(`${P}/support/${id}/shipments`)).status()).toBe(400);
    expect((await s.get(`${P}/support/${id}/shipments?reason=hi`)).status()).toBe(400);
    const before = views(id).length;
    const r = `${REASON} ${rnd()}`;
    const list = await s.get(`${P}/support/${id}/shipments?reason=${encodeURIComponent(r)}`);
    expect(list.status(), await list.text()).toBe(200);
    const body = await list.json();
    expect(body.shipments.length).toBeGreaterThan(0);
    const tripId = body.shipments[0].id as string;
    expect((await s.get(`${P}/support/${id}/shipments/${tripId}?reason=${encodeURIComponent(r)}`)).status()).toBe(200);
    expect((await s.get(`${P}/support/${id}/audit?reason=${encodeURIComponent(r)}`)).status()).toBe(200);
    expect((await s.get(`${P}/support/${id}/chats?reason=${encodeURIComponent(r)}`)).status()).toBe(200);
    const rows = views(id).slice(before);
    expect(rows.map((x) => x.data.view)).toEqual(['shipments', 'shipment', 'audit', 'chats']);
    for (const x of rows) {
      expect(x.reason).toBe(r);
      expect(x.actorType).toBe('PLATFORM');
    }
  });

  test('support views show what the company itself sees: a shipper sees no other shipper trips, a carrier only the loads it was offered, and neither shows budgets or other carriers quotes', async ({ playwright }) => {
    const s = await staff(playwright, SUPPORT);
    const rq = `reason=${encodeURIComponent(REASON)}`;
    const carrier = carrierId();
    for (const [id, owner] of [[shipperId(), 'shipper'], ...(carrier ? [[carrier, 'carrier']] : [])] as [string, string][]) {
      const body = await (await s.get(`${P}/support/${id}/shipments?${rq}`)).json();
      expect(body.shipments.length, owner).toBeGreaterThan(0);
      const text = JSON.stringify(body);
      expect(text).not.toMatch(/"(budget|margin|quotes|score|passwordHash)[A-Za-z]*"/i);
      const detail = await (await s.get(`${P}/support/${id}/shipments/${body.shipments[0].id}?${rq}`)).json();
      expect(Array.isArray(detail.timeline)).toBe(true);
      expect(JSON.stringify(detail)).not.toMatch(/budget|margin|"quotes"|passwordHash/i);
    }
    // A shipment of another company is a 404 here.
    const other = db<{ id: string }>(`return p.trip.findFirst({ where: { shipper: { name: { not: ${q(USERS.demoHead.company)} } } }, select: { id: true } })`);
    if (other) expect((await s.get(`${P}/support/${shipperId()}/shipments/${other.id}?${rq}`)).status()).toBe(404);
  });

  test('no write route is reachable from the support views, and support routes are GET only', async ({ playwright }) => {
    const s = await staff(playwright, SUPPORT);
    const a = await staff(playwright);
    const id = shipperId();
    for (const verb of ['post', 'put', 'patch', 'delete'] as const)
      for (const who of [s, a]) {
        const res = await who[verb](`${P}/support/${id}/shipments`, { data: { reason: REASON } });
        expect(res.status(), `${verb} support`).toBe(404);
      }
    const src = fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', 'platform.routes.ts'), 'utf8');
    const supportRoutes = [...src.matchAll(/platformRouter\.(\w+)\(\s*'(\/support[^']*)'/g)];
    expect(supportRoutes.length).toBeGreaterThan(3);
    expect(supportRoutes.filter((m) => m[1] !== 'get')).toEqual([]);
    // The support service has no write call at all.
    const svc = fs.readFileSync(path.join(BACKEND, 'src', 'modules', 'platform', 'platform.support.service.ts'), 'utf8');
    expect(svc.replace(/platformAudit/g, '')).not.toMatch(/\.(create|update|updateMany|upsert|delete|deleteMany|\$executeRaw|\$transaction)\(/);
  });
});

test.describe('Platform admin: stage 3 review fixes', () => {
  test('support chat view hides internal tails and masks mobile numbers', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const c = await onboard(a, request);
    const conv = db<{ id: string }>(`return p.assistantConversation.create({ data: { companyId: ${q(c.companyId)}, userId: ${q(c.adminId)}, title: 'Test chat' } })`);
    db(`return p.assistantMessage.create({ data: { conversationId: ${q(conv.id)}, role: 'user', content: 'Call the driver on 9840012345 please\\n[quick:pickup=Chennai]' } })`);
    db(`return p.assistantMessage.create({ data: { conversationId: ${q(conv.id)}, role: 'assistant', content: 'Noted +91 98400 12345.\\n[form asked: weight; already known: material]' } })`);
    const out = await (await a.get(`${P}/support/${c.companyId}/chats/${conv.id}?reason=${encodeURIComponent(REASON)}`)).json();
    const text = JSON.stringify(out);
    expect(text).not.toMatch(/\[quick:|\[form asked|9840012345|98400 12345/);
    expect(out.messages[0].content).toContain('******2345');
  });

  test('people search: email by full address or local-part prefix only; the search is audited without emails or phones', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const sup = await staff(playwright, SUPPORT);
    const c = await onboard(a, request);
    const domain = c.email.split('@')[1];
    // A fragment of the domain lists nobody; the full address and a local-part prefix find the person.
    expect((await (await sup.get(`${P}/people?q=${encodeURIComponent(domain)}`)).json()).people).toEqual([]);
    expect((await (await sup.get(`${P}/people?q=${encodeURIComponent('@' + domain)}`)).json()).people).toEqual([]);
    expect((await (await sup.get(`${P}/people?q=${encodeURIComponent(c.email)}`)).json()).people.some((x: { id: string }) => x.id === c.adminId)).toBe(true);
    expect((await (await sup.get(`${P}/people?q=${encodeURIComponent(c.email.slice(0, 8))}`)).json()).people.some((x: { id: string }) => x.id === c.adminId)).toBe(true);
    const rows = db<{ action: string; data: Record<string, unknown> }[]>(`return p.auditLog.findMany({ where: { action: 'PEOPLE_SEARCH', actorType: 'PLATFORM' }, orderBy: { createdAt: 'desc' }, take: 6 })`);
    expect(rows.length).toBeGreaterThan(3);
    const json = JSON.stringify(rows);
    expect(json).not.toContain(c.email);
    expect(json).toContain('results');
  });

  test('a company whose only other top-role person never joined still cannot lose its last working admin', async ({ playwright, request }) => {
    const a = await staff(playwright);
    const c = await onboard(a, request);
    // Invite a second person with the top role, who never joins.
    const login = await request.post(`${API_URL}/auth/login`, { data: { email: c.email, password: c.password } });
    expect(login.status()).toBe(200);
    db(`return p.user.create({ data: { companyId: ${q(c.companyId)}, name: 'Never joined', email: 'nj-${c.t}@people-${c.t}.test', role: 'LOGISTICS_HEAD', roles: ['LOGISTICS_HEAD'], isActive: true } })`);
    const res = await a.post(`${P}/people/${c.adminId}/deactivate`, { data: { reason: REASON } });
    expect(res.status()).toBe(400);
  });

  test('every platform response is no-store', async ({ playwright }) => {
    const a = await staff(playwright);
    const res = await a.get(`${P}/companies`);
    expect(res.headers()['cache-control']).toBe('no-store');
    expect((await playwright.request.newContext().then((c) => c.get(`${P}/auth/me`))).headers()['cache-control']).toBe('no-store');
  });
});
