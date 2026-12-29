import { expect, test } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { book, refs, reportAt, tomorrow } from './trips.helpers';

/**
 * One-step booking (POST /assistant/guide/booking with quick: true): the user gives pickup, drop, material, weight,
 * date and time; the server suggests the truck, packages, carrier search and carriers. Nothing is booked before Confirm.
 */
type Api = Awaited<ReturnType<typeof asUser>>;
interface Reply {
  conversationId: string;
  error?: string;
  fields?: Record<string, string>;
  form?: unknown;
  values?: Record<string, string>;
  suggested?: string[];
  action?: { id: string; lines: { label: string; value: string }[]; select: { options: { name: string; selected: boolean }[] } };
}
const VALUES = (over: Record<string, string> = {}) => ({
  pickup: 'Ambattur DC, Chennai',
  drop: 'Hosur Plant, Bengaluru',
  material: 'Biscuits (packed cartons)',
  weight: '12',
  weightUnit: 'tonnes',
  pickupDate: tomorrow(),
  reportingAt: reportAt(),
  ...over,
});
async function quick(api: Api, values: Record<string, string>): Promise<Reply> {
  const res = await api.post('/assistant/guide/booking', { quick: true, values });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as Reply;
}
const line = (r: Reply, label: string) => r.action?.lines.find((l) => l.label === label)?.value;

test.describe('One-step booking API', () => {
  test('the form comes with the next five pickup times, all in the future', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const { slots } = (await (await api.get('/assistant/guide/booking-form')).json()) as { slots: { iso: string; label: string }[] };
    expect(slots).toHaveLength(5);
    const now = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 16);
    for (const s of slots) {
      expect(s.iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
      expect(s.iso > now).toBe(true);
      expect(s.label).toBeTruthy();
    }
  });

  test('five answers make a full card: usual truck, packages scaled from the last booking, carriers ticked; Confirm books it', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const material = `Quick biscuits ${uniq()}`;
    await book(api, await refs(api), { materials: [{ name: material, packageQty: 100, packageUnit: 'Cartons' }], weightTonnes: 10, truckType: '32ft MXL' });
    const r = await quick(api, VALUES({ material, weight: '5' }));
    expect(r.error).toBeUndefined();
    // A smaller truck would carry 5 t, but this is what the company books for these goods here.
    expect(r.values).toMatchObject({ truckType: '32ft MXL', packageQty: '50', packageUnit: 'Cartons', weight: '5' });
    expect(r.suggested).toEqual(expect.arrayContaining(['truckType', 'packageQty', 'packageUnit', 'sourcingMode']));
    // Worked out for the carrier: not shown to the shipper.
    for (const label of ['Truck', 'Body type', 'Packages', 'Truck availability']) expect(line(r, label), label).toBeUndefined();
    expect(line(r, 'Pickup date')).toBe(`${tomorrow()} 09:00`);
    expect(line(r, 'Reporting at')).toBeUndefined();
    expect(r.action!.select.options.length).toBeGreaterThan(0);
    // Contract: one carrier is chosen (the others can be picked instead); Broadcast: everyone is asked.
    const single = (r.action!.select as { single?: boolean }).single;
    expect(r.action!.select.options.filter((o) => o.selected).length).toBe(single ? 1 : r.action!.select.options.length);

    const count = async () => ((await (await api.get(`/trips?days=0&q=${encodeURIComponent(material)}`)).json()) as { total: number }).total;
    const before = await count();
    expect((await api.post(`/assistant/actions/${r.action!.id}/confirm`)).status()).toBe(200);
    const { trips } = (await (await api.get('/trips?days=0')).json()) as { trips: { id: string }[] };
    const made = (await (await api.get(`/trips/${trips[0]!.id}`)).json()).trip;
    expect(made.materials[0]).toMatchObject({ name: material, packageQty: 50, packageUnit: 'Cartons' });
    expect(made.truckType).toBe('32ft MXL');
    expect(before).toBeLessThanOrEqual(1);
  });

  test('a material never booked: the AI estimates the packages; neither is shown to the shipper', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const ai = await quick(api, VALUES({ material: `Jaggery ${uniq()}`, weight: '10' }));
    expect(ai.values).toMatchObject({ packageQty: '200', packageUnit: 'Bags' });
    expect(line(ai, 'Packages')).toBeUndefined();
    const none = await quick(api, VALUES({ material: `no-estimate ${uniq()}`, weight: '10' }));
    expect(none.action).toBeTruthy();
    expect(line(none, 'Packages')).toBeUndefined();
  });

  test('what the user changed is kept, not suggested over', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const r = await quick(api, VALUES({ packageQty: '77', packageUnit: 'Pallets', sourcingMode: 'Broadcast - carriers quote, you award', notes: 'Gate 2' }));
    expect(line(r, 'Packages')).toBe('77 Pallets');
    expect(line(r, 'Carrier search')).toMatch(/^Broadcast/);
    expect(line(r, 'Notes')).toContain('Gate 2');
    for (const k of ['packageQty', 'packageUnit', 'sourcingMode']) expect(r.suggested).not.toContain(k);
  });

  test('what a tapped past trip brings along is booked but not shown on the card', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const res = await api.post('/assistant/guide/booking', {
      quick: true,
      autoFilled: ['truckType', 'packageQty', 'packageUnit', 'pickup'],
      values: VALUES({ truckType: '32ft MXL', packageQty: '42', packageUnit: 'Pallets' }),
    });
    const r = (await res.json()) as Reply;
    expect(r.values).toMatchObject({ truckType: '32ft MXL', packageQty: '42', packageUnit: 'Pallets' });
    for (const label of ['Truck', 'Packages']) expect(line(r, label), label).toBeUndefined();
    expect(line(r, 'Pickup')).toBe('Ambattur DC, Chennai');
  });

  test('special cargo is not asked about: the card reminds the user until a note is written', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const r = await quick(api, VALUES({ material: 'Frozen peas' }));
    expect(line(r, 'Check cargo')).toContain('temperature');
    expect(r.values!.bodyType).toBe('Reefer');
    const noted = await quick(api, VALUES({ material: 'Frozen peas', notes: 'Keep at -18 C' }));
    expect(line(noted, 'Check cargo')).toBeUndefined();
  });

  test('refusals name the answer, in the user’s words, and prepare nothing', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const cases: [Record<string, string>, string, RegExp][] = [
      [VALUES({ weight: '58' }), 'weight', /more than one truck can carry/],
      [VALUES({ pickupDate: '2020-01-01', reportingAt: '2020-01-01T09:00' }), 'reportingAt', /already passed/],
      [VALUES({ drop: 'Nowhere Depot' }), 'drop', /saved drop address/],
    ];
    for (const [values, key, words] of cases) {
      const r = await quick(api, values);
      expect(r.action).toBeUndefined();
      expect(r.form).toBeUndefined();
      expect(r.fields?.[key]).toMatch(words);
      expect(r.error).not.toMatch(/pickupAt|weightUnit|tell the user/i);
    }
    const empty = await quick(api, { pickup: 'Ambattur DC, Chennai' });
    expect(Object.keys(empty.fields ?? {}).sort()).toEqual(['drop', 'material', 'reportingAt', 'weight']);
  });

  test('past bookings of a route: newest first, at most three, one per goods and weight, only that route and company', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const r = await refs(api);
    const tag = uniq();
    const load = (...names: string[]) =>
      book(api, r, { materials: names.map((name) => ({ name, packageQty: 40, packageUnit: 'Bags' })), weightTonnes: 6 });
    await load(`Route rice ${tag}`);
    await load(`Route salt ${tag}`);
    // Another kind of shipment with the same main goods and weight: still one suggestion.
    await load(`Route salt ${tag}`, 'Pallet wrap');
    const of = async (who: Api, pickup: string, drop: string) => {
      const res = await who.get(`/assistant/guide/route-templates?pickup=${encodeURIComponent(pickup)}&drop=${encodeURIComponent(drop)}`);
      expect(res.status(), await res.text()).toBe(200);
      return ((await res.json()) as { recent: { label: string; card: unknown; values: Record<string, string | number> }[] }).recent;
    };
    const { pickup, drop } = VALUES();
    const recent = await of(api, pickup, drop);
    expect(recent.length).toBeLessThanOrEqual(3);
    expect(recent.slice(0, 2).map((x) => x.values.material)).toEqual([`Route salt ${tag}`, `Route rice ${tag}`]);
    for (const x of recent) expect(x.values).toMatchObject({ pickup, drop });
    expect(JSON.stringify(recent)).not.toMatch(/rate|price|amount|budget/i);
    // What the chat shows of a past trip has no truck or packages.
    for (const x of recent) expect(JSON.stringify([x.label, x.card])).not.toMatch(/32ft|\bbags\b|cartons/i);
    expect(await of(api, pickup, 'Nowhere Depot')).toEqual([]);
    expect(await of(api, '', '')).toEqual([]);
    // The places are another company's: nothing of this route is shown.
    expect(JSON.stringify(await of(await asUser(request, USERS.demoHead), pickup, drop))).not.toContain(tag);
    const carrier = await asUser(request, USERS.carrier);
    expect([403, 404]).toContain((await carrier.get('/assistant/guide/route-templates?pickup=a&drop=b')).status());
  });

  test('carriers cannot use it, and history of another company is never used', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const material = `Private goods ${uniq()}`;
    await book(anita, await refs(anita), { materials: [{ name: material, packageQty: 33, packageUnit: 'Crates' }], weightTonnes: 10 });
    const carrier = await asUser(request, USERS.carrier);
    expect([403, 404]).toContain((await carrier.post('/assistant/guide/booking', { quick: true, values: VALUES() })).status());
    const lakshmi = await asUser(request, USERS.demoHead);
    const r = await quick(lakshmi, VALUES({ material, pickup: 'Sriperumbudur Plant, Chennai', drop: 'Kompally DC, Hyderabad', weight: '8' }));
    expect(r.values).toMatchObject({ packageQty: '160', packageUnit: 'Bags' });
    const other = await quick(lakshmi, VALUES());
    expect(other.action).toBeUndefined();
  });
});
