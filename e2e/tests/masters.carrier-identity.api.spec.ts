import { expect, test, type APIRequestContext, type Playwright } from '@playwright/test';
import { API_URL } from '../test-env';
import { asUser, uniq, USERS } from './helpers';
import { HEAD, csvFile } from './bulk.helpers';

/** A shipper may correct a carrier's name and mobile only until platform staff give it a login. */
const P = `${API_URL}/platform`;
const ADMIN = { email: 'admin@digitrell.test', password: 'Platform@1234' };

const mobile = () => `98${Math.floor(10000000 + Math.random() * 89999999)}`;
function approval() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = (n: number) => Array.from({ length: n }, () => L[Math.floor(Math.random() * L.length)]).join('');
  const pan = `${pick(5)}${Math.floor(1000 + Math.random() * 9000)}${pick(1)}`;
  const t = uniq();
  return {
    pan,
    gstin: `33${pan}1Z5`,
    adminName: `Owner ${t}`,
    adminEmail: `owner-${t}@identity-${t}.test`,
    verificationNote: 'Checked the GSTIN and called the owner.',
  };
}

async function staff(playwright: Playwright): Promise<APIRequestContext> {
  const ctx = await playwright.request.newContext();
  expect((await ctx.post(`${P}/auth/login`, { data: ADMIN })).status()).toBe(200);
  return ctx;
}

async function shipperAdds(request: APIRequestContext) {
  const anita = await asUser(request, USERS.shipperHead);
  const res = await anita.post('/carriers', { name: `Rename Me ${uniq()}`, phone: mobile() });
  expect(res.status(), await res.text()).toBe(201);
  return { anita, carrier: (await res.json()).carrier as { id: string; name: string; phone: string } };
}

const listed = async (c: Awaited<ReturnType<typeof asUser>>, id: string) => (await (await c.get(`/carriers/${id}`)).json()).carrier;

test.describe('Masters API: a carrier that has not joined', () => {
  test('waiting for approval until staff approve it, then invited; no user details', async ({ playwright, request }) => {
    const { anita, carrier } = await shipperAdds(request);
    expect(await listed(anita, carrier.id)).toMatchObject({ status: 'INVITED', joinState: 'AWAITING_APPROVAL' });
    const data = approval();
    const verified = { ...data, name: carrier.name, phone: carrier.phone };
    const ok = await (await staff(playwright)).post(`${P}/companies/${carrier.id}/approve`, { data: verified });
    expect(ok.status(), await ok.text()).toBe(201);
    const after = await listed(anita, carrier.id);
    expect(after).toMatchObject({ status: 'INVITED', joinState: 'INVITED' });
    expect(JSON.stringify(after)).not.toContain(data.adminEmail);
  });

  test('adding an existing carrier with another mobile: told so, record unchanged, number kept as contact', async ({ request }) => {
    const { carrier } = await shipperAdds(request);
    const meera = await asUser(request, USERS.otherShipper);
    const typed = mobile();
    const res = await meera.post('/carriers', { name: carrier.name.toLowerCase(), phone: typed });
    expect(res.status(), await res.text()).toBe(201);
    const body = await res.json();
    expect(body.carrier.id).toBe(carrier.id);
    expect(body.carrier.phone).toBe(carrier.phone);
    expect(body.carrier.contactPhone).toContain(typed);
    expect(body.notice).toContain('was not used to change it');
    expect(body.notice).not.toContain(carrier.phone.slice(-10));
  });

  test('with a contact mobile already typed the other number is not saved; same mobile gives no notice', async ({ request }) => {
    const first = await shipperAdds(request);
    const second = await shipperAdds(request);
    const meera = await asUser(request, USERS.otherShipper);
    const contact = mobile();
    const typed = mobile();
    const a = await (await meera.post('/carriers', { name: first.carrier.name, phone: typed, contactPhone: contact })).json();
    expect(a.carrier.contactPhone).toContain(contact);
    expect(a.notice).toContain('was not saved');
    expect(JSON.stringify(a.carrier)).not.toContain(typed);
    const b = await (await meera.post('/carriers', { name: second.carrier.name, phone: second.carrier.phone.slice(-10) })).json();
    expect(b.alreadyOnDigitRell).toBe(true);
    expect(b.notice).toBeUndefined();
  });

  test('a rename racing an add never lists the renamed company under the old name', async ({ request }) => {
    const meera = await asUser(request, USERS.otherShipper);
    for (let i = 0; i < 6; i += 1) {
      const { anita, carrier } = await shipperAdds(request);
      const rename = () => anita.patch(`/carriers/${carrier.id}`, { name: `Moved ${uniq()}` });
      const add = () => meera.post('/carriers', { name: carrier.name, phone: mobile() });
      const [x, y] = await Promise.all(i % 2 ? [add(), rename()] : [rename(), add()]);
      const added = i % 2 ? x : y;
      expect([201, 409], await added.text()).toContain(added.status());
      if (added.status() === 201) expect((await added.json()).carrier.name).toBe(carrier.name);
    }
  });
});

test.describe('Masters API: % and _ in a carrier name are plain characters', () => {
  test('wildcard names never find or reveal another carrier: add, rename and bulk', async ({ request }) => {
    const { anita, carrier } = await shipperAdds(request);
    const meera = await asUser(request, USERS.otherShipper);
    const theirs = await (await meera.get('/carriers')).json();
    const names = ['%', `${carrier.name.slice(0, -1)}_`, `${carrier.name.slice(0, 6)}%`];
    for (const name of names) {
      // A fresh number: the only thing that could match is the name.
      const res = await meera.post('/carriers', { name, phone: mobile() });
      const body = await res.text();
      expect(body).not.toContain(carrier.name);
      if (res.status() === 201) {
        expect(JSON.parse(body)).toMatchObject({ alreadyOnDigitRell: theirs.carriers.some((c: { name: string }) => c.name === name), carrier: { name } });
      }
      const renamed = await anita.patch(`/carriers/${carrier.id}`, { name });
      for (const other of theirs.carriers as { name: string }[]) {
        if (other.name !== name) expect(await renamed.text()).not.toContain(`${other.name} is already registered`);
      }
      if (renamed.status() === 200) await anita.patch(`/carriers/${carrier.id}`, { name: carrier.name });
      const bulk = await anita.upload('/carriers/bulk/check', csvFile(HEAD.carriers, [[name, mobile()]]));
      expect(bulk.status()).toBe(200);
      expect((await bulk.json()).rows[0].status).not.toBe('INVALID');
    }
  });

  test('a name with an underscore is added, and found again only by that exact name', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const t = uniq();
    const near = await anita.post('/carriers', { name: `AxC ${t}`, phone: mobile() });
    expect(near.status()).toBe(201);
    const real = await anita.post('/carriers', { name: `A_C ${t}`, phone: mobile() });
    expect(real.status(), await real.text()).toBe(201);
    const id = (await real.json()).carrier.id;
    const again = await (await meera.post('/carriers', { name: `a_c ${t}`, phone: mobile() })).json();
    expect(again).toMatchObject({ alreadyOnDigitRell: true, carrier: { id } });
  });
});

test.describe('Masters API: carrier name and mobile around platform approval', () => {
  test('allowed before approval, refused after; own details stay editable', async ({ playwright, request }) => {
    const { anita, carrier } = await shipperAdds(request);
    const renamed = `Renamed ${uniq()}`;
    const before = await anita.patch(`/carriers/${carrier.id}`, { name: renamed, phone: mobile() });
    expect(before.status(), await before.text()).toBe(200);
    const saved = (await before.json()).carrier;
    expect(saved).toMatchObject({ name: renamed, canEditIdentity: true });

    const log = await (await anita.get('/activity?type=all')).json();
    expect(log.entries.map((e: { action: string }) => e.action)).toContain('CARRIER_UPDATED');
    expect(JSON.stringify(log)).not.toContain(carrier.phone);

    const a = await staff(playwright);
    const ok = await a.post(`${P}/companies/${carrier.id}/approve`, { data: { ...approval(), name: renamed, phone: saved.phone } });
    expect(ok.status(), await ok.text()).toBe(201);

    const locked = (await (await anita.get(`/carriers/${carrier.id}`)).json()).carrier;
    expect(locked).toMatchObject({ status: 'INVITED', canEditIdentity: false });
    for (const change of [{ name: `Hijack ${uniq()}` }, { phone: mobile() }]) {
      const res = await anita.patch(`/carriers/${carrier.id}`, change);
      expect(res.status(), await res.text()).toBe(400);
      expect(Object.keys((await res.json()).error.fields)).toEqual(Object.keys(change));
    }
    const own = await anita.patch(`/carriers/${carrier.id}`, { notes: 'Prefers morning loading', name: renamed });
    expect(own.status(), await own.text()).toBe(200);
    expect((await own.json()).carrier).toMatchObject({ name: renamed, phone: saved.phone, notes: 'Prefers morning loading' });
  });

  test('a rename racing an approval never overwrites the approved name', async ({ playwright, request }) => {
    const a = await staff(playwright);
    for (let i = 0; i < 6; i += 1) {
      const { anita, carrier } = await shipperAdds(request);
      const approved = { name: `Verified ${uniq()}`, phone: mobile() };
      const mine = `Shipper Version ${uniq()}`;
      const approve = () => a.post(`${P}/companies/${carrier.id}/approve`, { data: { ...approval(), ...approved } });
      const rename = () => anita.patch(`/carriers/${carrier.id}`, { name: mine, phone: mobile() });
      // Alternate which request is sent first.
      const [x, y] = await Promise.all(i % 2 ? [approve(), rename()] : [rename(), approve()]);
      const [ok, edit] = i % 2 ? [x, y] : [y, x];
      expect(ok.status(), await ok.text()).toBe(201);
      expect([200, 400, 409], await edit.text()).toContain(edit.status());
      const after = (await (await anita.get(`/carriers/${carrier.id}`)).json()).carrier;
      expect(after.name).toBe(approved.name);
      expect(after.phone).toContain(approved.phone);
    }
  });
});
