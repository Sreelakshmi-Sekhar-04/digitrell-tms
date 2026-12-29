import { expect, test, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { driverLogin } from './assistant.docs.helpers';
import { dbJson } from './fleet.helpers';
import { USERS, asUser, uniq } from './helpers';

type User = { email: string; password: string };

/** A shipment won by Kaveri with audit rows of every sort, some of which its log must never show. */
function seedLog() {
  const tag = uniq();
  const number = dbJson<string>(`
    const tag = ${JSON.stringify(tag)};
    const id = async (email) => (await p.user.findUnique({ where: { email } })).id;
    const vijay = await id(${JSON.stringify(USERS.carrier.email)});
    const arjun = await id(${JSON.stringify(USERS.otherCarrier.email)});
    const anita = await id(${JSON.stringify(USERS.shipperHead.email)});
    const kaveri = (await p.user.findUnique({ where: { id: vijay } })).companyId;
    const shipper = (await p.user.findUnique({ where: { id: anita } })).companyId;
    const t = await p.trip.create({ data: { shipperId: shipper, carrierId: kaveri, status: 'INVOICED', awardedAmount: 45000,
      awardedAt: new Date(Date.now() - 3600000), budget: 987654 } });
    const row = (actor, action, data, more) => p.auditLog.create({ data: Object.assign({ actor, action, data, tripId: t.id }, more) });
    const hide = 'HIDDEN' + tag;
    await row(anita, 'AWARDED', { carrier: 'Kaveri Roadlines', amount: 45000, budget: 987654, lost: [hide] });
    await row(anita, 'AWARD_REQUESTED', { carrier: hide, amount: 987654 }, { reason: hide });
    await row(anita, 'BOOKING_EDITED', { note: hide });
    await row('bid-evaluation-agent', 'QUOTES_CLOSED', { quoted: 3, note: hide });
    await row('tender-agent', 'OFFER_DECLINED', { carrier: hide });
    await row(arjun, 'QUOTE_SUBMITTED', { carrier: hide, amount: 987654 }, { reason: hide });
    await row(anita, 'CLAIM_HEAD_APPROVAL', { claim: hide, amount: 1 });
    await row(anita, 'POD_ACCEPTED', { note: hide }, { reason: hide });
    await row(anita, 'DELIVERED', { note: hide }, { actorType: 'PLATFORM', reason: hide });
    await row('tracking-agent', 'TRACK_LOADED', { note: hide }, { createdAt: new Date(Date.now() - 86400000) });
    await row(anita, 'INVOICE_QUERIED', { invoice: 'INV-' + tag }, { reason: '=HYPERLINK(' + tag + ')' });
    await row(vijay, 'DRIVER_ADVANCE_GIVEN', { amount: 1500, driver: 'x' });
    await p.auditLog.create({ data: { actor: anita, action: 'TRUCK_ADDED', data: { number: hide } } });
    await p.auditLog.create({ data: { actor: arjun, action: 'TRUCK_ADDED', data: { number: hide } } });
    await p.auditLog.create({ data: { actor: vijay, action: 'TRUCK_ADDED', data: { number: 'TRK' + tag } } });
    out(t.number);
  `);
  return { tag, number };
}

interface Entry { action: string; who: string; text: string; reason: string | null; record: string | null }
const log = async (request: APIRequestContext, user: User, query = '') => {
  const res = await (await asUser(request, user)).get(`/carrier/activity?${query}`);
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as { total: number; entries: Entry[] };
};
const actions = (r: { entries: Entry[] }) => r.entries.map((e) => e.action).sort();

test.describe('Carrier activity log API', () => {
  test('only allowed rows with safe text: no budget, other carriers, shipper internals or staff', async ({ request }) => {
    const { tag, number } = seedLog();
    const trip = await log(request, USERS.carrier, `q=${number}`);
    expect(actions(trip)).toEqual(['AWARDED', 'DRIVER_ADVANCE_GIVEN', 'INVOICE_QUERIED', 'POD_ACCEPTED']);
    const all = await log(request, USERS.carrier);
    expect(all.entries.map((e) => e.text)).toContain(`Truck TRK${tag} added`);
    expect(JSON.stringify([trip, all])).not.toMatch(/HIDDEN|987654|budget|Anita/);
    const pod = trip.entries.find((e) => e.action === 'POD_ACCEPTED')!;
    expect(pod).toMatchObject({ who: 'Shipper side', reason: null, record: number });

    const other = await log(request, USERS.otherCarrier);
    expect(JSON.stringify(other)).not.toContain(`TRK${tag}`);
    expect(other.entries.some((e) => e.record === number)).toBe(false);
  });

  test('roles: traffic manager has no invoice rows; driver, shipper and anonymous are refused', async ({ request }) => {
    const { number } = seedLog();
    expect(actions(await log(request, USERS.carrierTraffic, `q=${number}`))).toEqual([
      'AWARDED',
      'DRIVER_ADVANCE_GIVEN',
      'POD_ACCEPTED',
    ]);
    expect(actions(await log(request, USERS.carrierAccounts, `q=${number}`))).toContain('INVOICE_QUERIED');

    const driver = await driverLogin(request);
    const shipper = await asUser(request, USERS.shipperHead);
    for (const path of ['/carrier/activity', '/carrier/activity/export.csv']) {
      const asDriver = await request.get(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${driver.token}` } });
      expect(asDriver.status()).toBe(403);
      expect((await shipper.get(path)).status()).toBe(403);
      expect((await request.get(`${API_URL}${path}`)).status()).toBe(401);
    }
  });

  test('filters narrow the list and bad values are 400', async ({ request }) => {
    const { number } = seedLog();
    expect(actions(await log(request, USERS.carrier, `q=${number}&who=team`))).toEqual(['DRIVER_ADVANCE_GIVEN']);
    expect(actions(await log(request, USERS.carrier, `q=${number}&who=others&type=money`))).toEqual([
      'AWARDED',
      'INVOICE_QUERIED',
    ]);
    expect((await log(request, USERS.carrier, `q=${number}&type=fleet`)).total).toBe(0);
    expect((await log(request, USERS.carrier, `q=${number}&page=2`)).entries).toEqual([]);
    const vijay = await asUser(request, USERS.carrier);
    for (const query of ['days=365', 'who=people', 'type=all&type=money', 'q[a]=1']) {
      for (const path of ['/carrier/activity', '/carrier/activity/export.csv']) {
        expect((await vijay.get(`${path}?${query}`)).status(), `${path}?${query}`).toBe(400);
      }
    }
  });

  test('own truck assignment is the team; a claim never sent to the carrier stays hidden', async ({ request }) => {
    const tag = uniq();
    const number = dbJson<string>(`
      const tag = ${JSON.stringify(tag)};
      const vijay = await p.user.findUnique({ where: { email: ${JSON.stringify(USERS.carrier.email)} } });
      const anita = await p.user.findUnique({ where: { email: ${JSON.stringify(USERS.shipperHead.email)} } });
      const ago = (d) => new Date(Date.now() - d * 86400000);
      const t = await p.trip.create({ data: { shipperId: anita.companyId, carrierId: vijay.companyId, status: 'DELIVERED', awardedAt: ago(60) } });
      const row = (actor, action, data, days) => p.auditLog.create({ data: { actor, action, data, tripId: t.id, createdAt: ago(days || 0) } });
      await row('carrier:' + vijay.companyId, 'TRUCK_CONFIRMED', { truck: 'TRK' + tag, driver: 'x' });
      await row(anita.id, 'CLAIM_RAISED', { claim: 'SENT' + tag, amount: 100 }, 40);
      await row(anita.id, 'CLAIM_WITHDRAWN', { claim: 'SENT' + tag });
      await row(anita.id, 'CLAIM_WITHDRAWN', { claim: 'HELD' + tag });
      out(t.number);
    `);
    const all = await log(request, USERS.carrier, `q=${number}`);
    expect(all.entries.map((e) => e.text).sort()).toEqual([
      `Claim SENT${tag} withdrawn`,
      `Truck TRK${tag} confirmed, driver x`,
    ]);
    const team = await log(request, USERS.carrier, `q=${number}&who=team`);
    expect(team.entries).toMatchObject([{ action: 'TRUCK_CONFIRMED', who: 'Your team' }]);
    const csv = await (await asUser(request, USERS.carrier)).get(`/carrier/activity/export.csv?q=${number}`);
    const text = await csv.text();
    expect(text).toContain(',Your team,');
    expect(text).not.toContain(`HELD${tag}`);
  });

  test('export: the same rows, with a formula-like text cell escaped', async ({ request }) => {
    const { tag, number } = seedLog();
    const res = await (await asUser(request, USERS.carrier)).get(`/carrier/activity/export.csv?q=${number}`);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-disposition']).toContain('activity-log.csv');
    const text = await res.text();
    expect(text.trim().split('\r\n')).toHaveLength(5);
    expect(text).toContain(`,'=HYPERLINK(${tag})`);
    expect(text).not.toMatch(/HIDDEN|987654/);
  });
});
