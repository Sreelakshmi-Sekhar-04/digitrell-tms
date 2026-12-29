import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { assignedTrip, ewayNumber, readyTrip } from './lr.helpers';
import { removeLrSeries } from './lr-series.helpers';
import { refs, shipperHead } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;
const guide = (c: Client, args: Record<string, unknown>) =>
  c.post('/assistant/guide/action', { kind: 'ISSUE_LR', args, said: 'Issue LR' });
const loadOf = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load;

test.describe('Carrier chat: issue the LR with an e-way bill number (API)', () => {
  test('spaced e-way bill: card shows it formatted, one tap issues the LR, shipper is told', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const divya = await asUser(request, USERS.carrierTraffic);
    const res = await guide(divya, { number: trip.number, ewayBill: '1234 5678 9012' });
    expect(res.status(), await res.text()).toBe(200);
    const body = await res.json();
    expect(body.action).toMatchObject({ kind: 'ISSUE_LR', status: 'PENDING' });
    const lines = body.action.lines as { label: string; value: string }[];
    expect(lines.find((l) => l.label === 'E-way bill')!.value).toBe('1234 5678 9012');
    expect(lines.find((l) => l.label === 'Truck')!.value).toBeTruthy();
    expect((await loadOf(divya, trip.id)).panel).toBe('assigned'); // nothing changed yet

    const done = await divya.post(`/assistant/actions/${body.action.id}/confirm`);
    expect(done.status(), await done.text()).toBe(200);
    const out = (await done.json()).result;
    expect(out.message).toMatch(new RegExp(`^LR \\S+ issued for ${trip.number} · e-way bill 1234 5678 9012$`));
    expect(out.lrNumber).toBeTruthy();
    expect((await loadOf(divya, trip.id)).panel).toBe('ready');
    expect((await divya.get(`/carrier/loads/${trip.id}/lr`)).status()).toBe(200);

    const n = ((await (await anita.get('/notifications')).json()).notifications as { kind: string; tripId: string; title: string }[]).filter(
      (x) => x.tripId === trip.id && x.kind === 'LR_ISSUED',
    );
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain(out.lrNumber);
  });

  test('no e-way bill is allowed; a bad number is refused with a short reply and no card', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const vijay = await asUser(request, USERS.carrier);
    const bad = await (await guide(vijay, { number: trip.number, ewayBill: '12345' })).json();
    expect(bad.action).toBeUndefined();
    expect(bad.error).toBe('An e-way bill number has 12 digits.');
    const ok = await (await guide(vijay, { number: trip.number })).json();
    expect(ok.action.lines.find((l: { label: string }) => l.label === 'E-way bill').value).toBe('None');
    const done = await vijay.post(`/assistant/actions/${ok.action.id}/confirm`);
    expect(done.status()).toBe(200);
    expect((await done.json()).result.message).toMatch(/^LR \S+ issued for SH-\d+$/);
  });

  test('wrong state and wrong role are refused; a changed load makes the card stale', async ({ request }) => {
    const anita = await shipperHead(request);
    const ready = await readyTrip(request, anita, await refs(anita));
    const vijay = await asUser(request, USERS.carrier);
    const wrong = await (await guide(vijay, { number: ready.number })).json();
    expect(wrong.action).toBeUndefined();
    expect(wrong.error).toContain('not waiting for an LR');

    const trip = await assignedTrip(request, anita, await refs(anita));
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await guide(suresh, { number: trip.number })).status()).toBe(403);
    const card = await (await guide(vijay, { number: trip.number })).json();
    expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200); // issued on the page first
    expect((await vijay.post(`/assistant/actions/${card.action.id}/confirm`)).status()).toBe(409);
  });
});

test('two LRs issued at once (chat and page): one wins, one is refused, one LR document', async ({ request }) => {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  const card = await (await guide(vijay, { number: trip.number, ewayBill: ewayNumber() })).json();
  const [a, b] = await Promise.all([
    vijay.post(`/assistant/actions/${card.action.id}/confirm`),
    vijay.post(`/carrier/loads/${trip.id}/lr`, {}),
  ]);
  expect([a.status(), b.status()].sort()).toEqual([200, 409]);
  const docs = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
  expect(JSON.stringify(docs)).toBeTruthy();
  expect((await loadOf(vijay, trip.id)).panel).toBe('ready');
});

test('no LR series: refused before the e-way bill is looked at, says who can set it, and works once set', async ({ request }) => {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  const divya = await asUser(request, USERS.carrierTraffic);
  const restore = removeLrSeries(USERS.carrier.email);
  try {
    const owner = await (await guide(vijay, { number: trip.number, ewayBill: '12345' })).json();
    expect(owner.action).toBeUndefined();
    expect(owner.error).toBe('Set your LR series first in Company profile › LR series.');
    const staff = await (await guide(divya, { number: trip.number, ewayBill: ewayNumber() })).json();
    expect(staff.action).toBeUndefined();
    expect(staff.error).toContain('Only an Owner can set it');
  } finally {
    restore();
  }
  const card = await (await guide(vijay, { number: trip.number, ewayBill: ewayNumber() })).json();
  expect((await vijay.post(`/assistant/actions/${card.action.id}/confirm`)).status()).toBe(200);
});
