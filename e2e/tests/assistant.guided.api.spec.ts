import { expect, test } from '@playwright/test';
import { LOC, USERS, asUser } from './helpers';
import { reportAt, tomorrow } from './trips.helpers';

/** Guided booking in the chat (GET /assistant/guide/booking-form, POST /assistant/guide/booking) and the waiting tab. */
const VALUES = () => ({
  pickup: 'Sriperumbudur Plant, Chennai',
  drop: 'Kompally DC, Hyderabad',
  pickupDate: tomorrow(),
  reportingAt: reportAt(),
  truckType: '32ft SXL',
  material: 'Wheat atta',
  packageQty: '120',
  packageUnit: 'Bags',
  weight: '9500',
  weightUnit: 'kg',
  sourcingMode: 'Broadcast - carriers quote, you award',
});

test.describe('Guided booking API', () => {
  test('the form holds only this company’s addresses and the master truck types; recent shipments prefill it', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const res = await api.get('/assistant/guide/booking-form');
    expect(res.status()).toBe(200);
    const { form, recent } = await res.json();
    const opts = (k: string) => form.fields.find((f: { key: string }) => f.key === k).options as string[];
    const own = (await (await api.get('/addresses')).json()).addresses as { name: string; city: string; kind: string }[];
    expect(opts('pickup').sort()).toEqual(own.filter((a) => a.kind !== 'DROP').map((a) => `${a.name}, ${a.city}`).sort());
    expect(opts('truckType')).toContain('32ft SXL');
    expect(form.fields.filter((f: { required: boolean }) => !f.required).map((f: { key: string }) => f.key)).toEqual([
      'bodyType', 'quoteWindow', 'budget', 'reference', 'deliveryOrderNo', 'receiverContact', 'notes',
    ]);
    expect(recent.length).toBeGreaterThan(0);
    expect(opts('pickup')).toContain(recent[0].values.pickup);
  });

  test('every saved address is offered, also when the company has more than 20', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const tag = Date.now().toString(36);
    const names = Array.from({ length: 21 }, (_, i) => `Zz many ${tag} ${i}`); // sorted after the seeded ones
    for (const name of names) expect((await api.post('/addresses', { ...LOC, name, city: 'Pune', line1: 'Test road', kind: 'BOTH' })).status()).toBe(201);
    const { form } = await (await api.get('/assistant/guide/booking-form')).json();
    for (const key of ['pickup', 'drop']) {
      const options = form.fields.find((f: { key: string }) => f.key === key).options as string[];
      expect(options).toEqual(expect.arrayContaining(names.map((n) => `${n}, Pune`)));
    }
  });

  test('metadata: recent places, truck capacity hints, body types and fuller recent values', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { form, recent } = await (await api.get('/assistant/guide/booking-form')).json();
    const field = (k: string) => form.fields.find((f: { key: string }) => f.key === k);
    for (const k of ['pickup', 'drop']) {
      const f = field(k);
      expect(f.recentOptions.length).toBeGreaterThan(0);
      expect(f.recentOptions.length).toBeLessThanOrEqual(3);
      expect(new Set(f.recentOptions).size).toBe(f.recentOptions.length);
      for (const o of f.recentOptions) expect(f.options).toContain(o);
    }
    const hints = field('truckType').optionHints as Record<string, string>;
    expect(Object.keys(hints).length).toBeGreaterThan(0);
    for (const [name, text] of Object.entries(hints)) {
      expect(field('truckType').options).toContain(name);
      expect(text).toMatch(/\d T$/);
    }
    const body = field('bodyType');
    expect(body).toMatchObject({ kind: 'choice', required: false });
    expect(body.options.length).toBeGreaterThan(0);
    expect(form.fields.filter((f: { required: boolean }) => !f.required)[0].key).toBe('bodyType');
    const withWeight = recent.find((r: { values: Record<string, unknown> }) => r.values.weight !== undefined);
    expect(withWeight.values.weightUnit).toBe('tonnes');
    expect(typeof withWeight.values.weight).toBe('number');
    for (const r of recent) if (r.values.bodyType) expect(body.options).toContain(r.values.bodyType);
  });

  test('booking-carriers: the lane’s contract carriers, one recommended at most, the company’s default window', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const v = VALUES();
    const q = new URLSearchParams({ pickup: v.pickup, drop: v.drop, truckType: v.truckType, pickupDate: v.pickupDate });
    const res = await api.get(`/assistant/guide/booking-carriers?${q}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ready).toBe(true);
    expect(body.message).toBeNull();
    expect(body.carriers.length).toBeGreaterThan(1);
    expect(body.modes.map((m: { mode: string }) => m.mode)).toContain('CONTRACT');
    for (const m of body.modes) expect(m.label).toBe(m.mode === 'CONTRACT' ? 'Contract - one carrier at its contract rate' : 'Broadcast - carriers quote, you award');
    expect(body.carriers.filter((c: { recommended: boolean }) => c.recommended).length).toBeLessThanOrEqual(1);
    for (const c of body.carriers) {
      expect(c.option.startsWith(`${c.name} — ₹`)).toBe(true);
      expect(typeof c.rate).toBe('number');
      expect(c.overBudget).toBe(false);
    }
    const policy = (await (await api.get('/policies')).json()).policy;
    expect(body.defaultWindowHours).toBe(policy.quoteWindowHours);
    // A budget below the rates flags carriers, never removes them.
    const low = await (await api.get(`/assistant/guide/booking-carriers?${q}&budget=1`)).json();
    expect(low.carriers).toHaveLength(body.carriers.length);
    expect(low.carriers.every((c: { overBudget: boolean }) => c.overBudget)).toBe(true);
  });

  test('booking-carriers: incomplete or wrong input is ready false, never an error', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const v = VALUES();
    const full = { pickup: v.pickup, drop: v.drop, truckType: v.truckType, pickupDate: v.pickupDate };
    const cases: Record<string, string>[] = [
      {},
      { ...full, pickupDate: '' },
      { ...full, pickupDate: '2026-02-31' },
      { ...full, truckType: '' },
      { ...full, truckType: 'Spaceship' },
      { ...full, drop: full.pickup },
      { ...full, pickup: 'Nowhere Depot' },
    ];
    for (const c of cases) {
      const res = await api.get(`/assistant/guide/booking-carriers?${new URLSearchParams(c)}`);
      expect(res.status()).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({ ready: false, modes: [], carriers: [], broadcast: { count: 0, notJoined: 0 } });
      expect(body.defaultWindowHours).toBeGreaterThan(0);
    }
  });

  test('booking-carriers: carriers are refused, and another company’s address label is not resolved', async ({ request }) => {
    const carrier = await asUser(request, USERS.carrier);
    expect([403, 404]).toContain((await carrier.get('/assistant/guide/booking-carriers')).status());

    const lakshmi = await asUser(request, USERS.demoHead);
    const anita = await asUser(request, USERS.shipperHead);
    const lakshmiPlaces = ((await (await lakshmi.get('/addresses')).json()).addresses as { name: string; city: string }[]).map((a) => `${a.name}, ${a.city}`);
    const anitaOnly = ((await (await anita.get('/addresses')).json()).addresses as { name: string; city: string }[])
      .map((a) => `${a.name}, ${a.city}`)
      .find((l) => !lakshmiPlaces.includes(l));
    expect(anitaOnly).toBeTruthy();
    const v = VALUES();
    const q = new URLSearchParams({ pickup: anitaOnly!, drop: v.drop, truckType: v.truckType, pickupDate: v.pickupDate });
    const other = await (await lakshmi.get(`/assistant/guide/booking-carriers?${q}`)).json();
    expect(other).toMatchObject({ ready: false, carriers: [], modes: [] });
  });

  test('Contract with two named carriers goes straight to the card, offered to one of them only', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const v = VALUES();
    const q = new URLSearchParams({ pickup: v.pickup, drop: v.drop, truckType: v.truckType, pickupDate: v.pickupDate });
    const { carriers } = await (await api.get(`/assistant/guide/booking-carriers?${q}`)).json();
    expect(carriers.length).toBeGreaterThan(2);
    const two = carriers.slice(0, 2) as { option: string; name: string; rate: number }[];
    const body = await (
      await api.post('/assistant/guide/booking', {
        values: { ...v, sourcingMode: 'Contract - one carrier at its contract rate', carriers: two.map((c) => c.option).join(', ') },
      })
    ).json();
    expect(body.form).toBeUndefined();
    expect(body.action.kind).toBe('CREATE_BOOKING');
    // One carrier only: one of the two named is chosen; the others are listed to pick instead.
    expect(body.action.select.single).toBe(true);
    const listed = body.action.select.options as { name: string; selected: boolean }[];
    const chosen = listed.filter((o) => o.selected);
    expect(chosen).toHaveLength(1);
    expect(two.map((c) => c.name)).toContain(chosen[0]!.name);
    expect(listed[0]!.selected).toBe(true); // the chosen one comes first
  });

  test('the reporting time chosen in the steps is the one on the card', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const v = VALUES();
    const body = await (await api.post('/assistant/guide/booking', { values: { ...v, reportingAt: `${v.pickupDate}T14:30` } })).json();
    const line = (label: string) => body.action.lines.find((l: { label: string }) => l.label === label)?.value;
    expect(line('Pickup date')).toBe(`${v.pickupDate} 14:30`); // day and time on one line
    expect(line('Reporting at')).toBeUndefined();
  });

  test('body type reaches the card and the confirmed trip; an invalid one is refused', async ({ request }) => {
    const api = await asUser(request, USERS.shipperHead);
    const { form } = await (await api.get('/assistant/guide/booking-form')).json();
    const bodyType = form.fields.find((f: { key: string }) => f.key === 'bodyType').options[0] as string;
    const values = { ...VALUES(), pickup: 'Ambattur DC, Chennai', drop: 'Hosur Plant, Bengaluru', truckType: '32ft MXL' };
    const bad = await (await api.post('/assistant/guide/booking', { values: { ...values, bodyType: 'Floating' } })).json();
    expect(bad.action).toBeUndefined();
    expect(bad.fields?.bodyType ?? bad.error).toBeTruthy();

    const res = await (await api.post('/assistant/guide/booking', { values: { ...values, bodyType, reference: 'GUIDED-BODY-1' } })).json();
    expect(res.action.lines).toEqual(expect.arrayContaining([{ label: 'Body type', value: bodyType }]));
    expect((await api.post(`/assistant/actions/${res.action.id}/confirm`)).status()).toBe(200);
    const booked = (await (await api.get('/trips?days=0&q=GUIDED-BODY-1')).json()).trips;
    expect(booked).toHaveLength(1);
    expect(booked[0].bodyType).toBe(bodyType);
  });

  test('prepares a card in the conversation, books nothing until Confirm, and Confirm books it', async ({ request }) => {
    // Sunrise Foods (seed), so the demo company keeps its fixed set of shipments for the demo tests.
    const api = await asUser(request, USERS.shipperHead);
    const values = { ...VALUES(), pickup: 'Ambattur DC, Chennai', drop: 'Hosur Plant, Bengaluru', truckType: '32ft MXL' };
    const res = await api.post('/assistant/guide/booking', { values: { ...values, reference: 'GUIDED-API-1' } });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.action).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING', confirmLabel: 'Confirm booking' });
    expect(body.action.lines).toEqual(expect.arrayContaining([{ label: 'Weight', value: '9,500 kg (9.5 t)' }]));
    expect((await (await api.get('/trips?days=0&q=GUIDED-API-1')).json()).total).toBe(0);

    // The turn is in the conversation like any other (Past chats show it with its card).
    const conv = await (await api.get(`/assistant/conversations/${body.conversationId}`)).json();
    expect(conv.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant']);
    expect(conv.messages[0].content).toContain('Pickup: Ambattur DC, Chennai');
    expect(conv.messages[1].action.id).toBe(body.action.id);

    const ok = await api.post(`/assistant/actions/${body.action.id}/confirm`);
    expect(ok.status()).toBe(200);
    const booked = (await (await api.get('/trips?days=0&q=GUIDED-API-1')).json()).trips;
    expect(booked).toHaveLength(1);
    expect(booked[0]).toMatchObject({ truckType: '32ft MXL', weightTonnes: 9.5, status: 'QUOTES_REQUESTED' });
  });

  test('missing or invalid details come back as a message, never a booking', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { weight: _w, ...noWeight } = VALUES();
    const r1 = await (await api.post('/assistant/guide/booking', { values: noWeight })).json();
    expect(r1.action).toBeUndefined();
    expect(r1.error).toMatch(/weight/i);
    const r2 = await (await api.post('/assistant/guide/booking', { values: { ...VALUES(), pickup: 'Nowhere Depot' } })).json();
    expect(r2.action).toBeUndefined();
    expect(r2.reply).toMatch(/couldn't prepare/);
    const r3 = await api.post('/assistant/guide/booking', { values: 'nope' });
    expect(r3.status()).toBe(400);
  });

  test('Contract without named carriers: the card picks one contract carrier and lists the others to pick instead', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const body = await (await api.post('/assistant/guide/booking', { values: { ...VALUES(), sourcingMode: 'Contract - one carrier at its contract rate' } })).json();
    expect(body.form).toBeUndefined();
    expect(body.action.status).toBe('PENDING'); // nothing is sent until Confirm
    expect(body.action.select.options.length).toBeGreaterThan(1);
    expect(body.action.select.options.filter((o: { selected: boolean }) => o.selected)).toHaveLength(1);
  });

  test('authorization: carriers cannot use it, and another user’s conversation is not found', async ({ request }) => {
    const carrier = await asUser(request, USERS.carrier);
    expect([403, 404]).toContain((await carrier.get('/assistant/guide/booking-form')).status());
    expect([403, 404]).toContain((await carrier.post('/assistant/guide/booking', { values: VALUES() })).status());

    const lakshmi = await asUser(request, USERS.demoHead);
    const { conversationId } = await (await lakshmi.post('/assistant/guide/booking', { values: VALUES() })).json();
    const anita = await asUser(request, USERS.shipperHead);
    const other = await anita.post('/assistant/guide/booking', { conversationId, values: VALUES() });
    expect(other.status()).toBe(404);
  });

  test('the waiting tab lists only shipments still finding a carrier, for this company only', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const { trips } = await (await api.get('/trips?tab=waiting&days=0')).json();
    expect(trips.length).toBeGreaterThan(0);
    for (const t of trips) expect(['REQUEST_RECEIVED', 'BOOKED', 'QUOTES_REQUESTED']).toContain(t.status);
    // The same rule as the list's own grouping.
    for (const t of trips) expect(t.group).toBe('waiting');
    const anita = await asUser(request, USERS.shipperHead);
    const theirs = (await (await anita.get('/trips?tab=waiting&days=0')).json()).trips as { id: string }[];
    const mine = new Set(trips.map((t: { id: string }) => t.id));
    expect(theirs.some((t) => mine.has(t.id))).toBe(false);
  });
});
