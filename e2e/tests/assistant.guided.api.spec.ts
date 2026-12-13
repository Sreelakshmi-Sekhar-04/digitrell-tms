import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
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
      'quoteWindow', 'budget', 'reference', 'deliveryOrderNo', 'receiverContact', 'notes',
    ]);
    expect(recent.length).toBeGreaterThan(0);
    expect(opts('pickup')).toContain(recent[0].values.pickup);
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

  test('Contract on a lane with several contract carriers asks only which ones', async ({ request }) => {
    const api = await asUser(request, USERS.demoHead);
    const body = await (await api.post('/assistant/guide/booking', { values: { ...VALUES(), sourcingMode: 'Contract - first to accept wins' } })).json();
    expect(body.action).toBeUndefined();
    const missing = body.form.fields.filter((f: { required: boolean; value?: unknown }) => f.required && f.value === undefined);
    expect(missing.map((f: { key: string }) => f.key)).toEqual(['carriers']);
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
