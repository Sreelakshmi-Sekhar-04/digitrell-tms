import { expect, test, type APIRequestContext } from '@playwright/test';
import { LOC, USERS, asUser, uniq } from './helpers';
import { PRIYA } from './lr.helpers';
import { carrierAccepts, carrierPasses, refs, sourcingLane } from './trips.helpers';

// Smart Shipment Booking in the shipper chat assistant, against the deterministic fake model:
// truck recommendation, special handling questions, repeat suggestions, broadcast switch, award by name, idempotent Confirm.
// Run with the fake model's test syntax ("book: k=v; ...", "award: trip=..; carrier=..", "broadcast: trip=..", "recent bookings").

type Client = Awaited<ReturnType<typeof asUser>>;
type Action = { id: string; kind: string; status: string; lines: { label: string; value: string }[]; result?: { message: string; tripId?: string; tripNumber?: string } };
type Chat = { conversationId: string; reply: string; toolsUsed: string[]; action?: Action | null; form?: { fields: { key: string; value?: unknown }[] } | null };

const chat = async (c: Client, message: string, conversationId?: string): Promise<Chat> => {
  const res = await c.post('/assistant/messages', { message, ...(conversationId ? { conversationId } : {}) });
  expect(res.status(), await res.text()).toBe(200);
  return res.json();
};
/** The card of a reply; the reply text is shown when there is none. */
const card = (b: Chat) => {
  expect(b.action, b.reply).toBeTruthy();
  return b.action!;
};
const lineMap = (a: Action) => Object.fromEntries(a.lines.map((l) => [l.label, l.value]));
const cancel = (c: Client, a?: Action | null) => (a ? c.post(`/assistant/actions/${a.id}/cancel`) : Promise.resolve());
const confirm = (c: Client, a: Action) => c.post(`/assistant/actions/${a.id}/confirm`);
const errCode = async (res: { json(): Promise<any> }) => (await res.json()).error.code as string;
const getTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;

/** Prepares an action by chat and checks the card is PENDING. */
const prepared = async (c: Client, message: string, kind: string) => {
  const body = await chat(c, message);
  expect(body.action, body.reply).toBeTruthy();
  expect(body.action).toMatchObject({ kind, status: 'PENDING' });
  return body.action as Action;
};
/** A refused prepare: no card, and a plain reply. */
const refused = async (c: Client, message: string, why: RegExp) => {
  const body = await chat(c, message);
  expect(body.action ?? null, body.reply).toBeNull();
  expect(body.reply).toMatch(why);
  expect(body.reply).not.toContain('{');
  return body;
};

/** The carriers on the card's checklist. */
const carriersOf = (b: Chat) => (b.action as unknown as { select: { options: { name: string }[] } }).select.options;

const istDay = (days = 0) => new Date(Date.now() + 5.5 * 3600_000 + days * 86_400_000).toISOString().slice(0, 10);
const bookMsg = (extra: Record<string, string> = {}) =>
  'book: ' +
  Object.entries({
    pickup: 'Sriperumbudur Plant',
    drop: 'Kompally DC',
    pickupDate: istDay(7),
    material: 'Packed rice bags',
    weight: '8',
    weightUnit: 'tonnes',
    // The assistant asks only pickup, drop, material, pickup date and time, and weight: the rest is suggested.
    ...extra,
  })
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

test.describe('Smart booking: truck recommendation and handling (API)', () => {
  test('no truck named: the server picks it for the carrier, and the shipper’s card shows no truck, packages or availability', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg());
    expect(body.action, body.reply).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING' });
    const lines = lineMap(body.action!);
    for (const label of ['Truck', 'Body type', 'Truck availability', 'Packages']) expect(lines[label], label).toBeUndefined();
    expect(lines['Recommended']).toBeUndefined();
    expect(lines['Check truck']).toBeUndefined();
    expect(lines['Pickup date']).toContain(`${istDay(7)} 09:00`);
    expect(lines['Pickup date']).toMatch(/default/i);
    await cancel(lakshmi, body.action);
  });

  test('a pickup date and time the user gave is one value and not marked as a default', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg({ pickupDate: undefined as never, pickupAt: `${istDay(7)}T14:30` }));
    expect(body.action, body.reply).toBeTruthy();
    expect(lineMap(body.action!)['Pickup date']).toBe(`${istDay(7)} 14:30`);
    expect(lineMap(body.action!)['Reporting at']).toBeUndefined(); // the truck reports at the pickup time
    await cancel(lakshmi, body.action);
  });

  test('a pickup time already past is asked again, no card', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    await refused(lakshmi, bookMsg({ pickupDate: undefined as never, pickupAt: `${istDay(0)}T00:01` }), /already gone by/i);
  });

  test('a truck too small for the weight: the card warns "Check truck" and can still be confirmed or cancelled', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg({ truckType: '32ft SXL', weight: '14' }));
    expect(body.action, body.reply).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING' });
    const lines = lineMap(body.action!);
    expect(lines['Truck']).toBe('32ft SXL');
    expect(lines['Check truck']).toMatch(/below 14 T/);
    expect(lines['Truck']).not.toMatch(/suggested/); // the user's own choice is not replaced or marked
    await cancel(lakshmi, body.action);
  });

  test('a truck that fits has no warning', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg({ truckType: '32ft SXL', weight: '8' }));
    expect(body.action, body.reply).toBeTruthy();
    expect(lineMap(body.action!)['Check truck']).toBeUndefined();
    await cancel(lakshmi, body.action);
  });

  test('40 tonnes: no suitable truck, no card, and the reply names the largest one', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    await refused(lakshmi, bookMsg({ weight: '40' }), /40 t is more than one truck can carry.*biggest truck I have is a 40 ft Trailer/i);
  });

  test('recommend_truck is a read tool: weight 12 t picks the 32ft MXL, 40 t says none suitable; no weight unit is asked for', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const ok = await chat(anita, 'recommend: weight=12; weightUnit=t');
    expect(ok.toolsUsed).toContain('recommend_truck');
    expect(ok.action ?? null).toBeNull();
    expect(ok.reply).toMatch(/^Recommended: 32 ft MXL/);
    const none = await chat(anita, 'recommend: weight=40; weightUnit=t');
    expect(none.reply).toMatch(/None suitable/);
    const noUnit = await chat(anita, 'recommend: weight=12');
    expect(noUnit.reply).toMatch(/unit/i);
  });

  test('frozen material: temperature is asked before any card; once given it goes into the notes', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    await refused(lakshmi, bookMsg({ material: 'Frozen peas' }), /temperature/i);
    const body = await chat(lakshmi, bookMsg({ material: 'Frozen peas', temperature: '2-8 C' }));
    expect(body.action, body.reply).toBeTruthy();
    const lines = lineMap(body.action!);
    expect(lines['Notes']).toContain('Temperature: 2-8 C');
    expect(lines['Body type']).toBeUndefined(); // picked for the carrier, not shown to the shipper
    await cancel(lakshmi, body.action);
  });

  test('refrigerated=false answers the question: no temperature asked', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg({ material: 'Frozen peas', refrigerated: 'false' }));
    expect(body.action, body.reply).toBeTruthy();
    await cancel(lakshmi, body.action);
  });

  test('hazardous and oversized cargo ask for the hazard class and the dimensions', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    await refused(lakshmi, bookMsg({ material: 'Industrial chemicals' }), /hazard class/i);
    const ok = await chat(lakshmi, bookMsg({ material: 'Industrial chemicals', hazardClass: 'Class 8, UN 1789' }));
    expect(ok.action, ok.reply).toBeTruthy();
    expect(lineMap(ok.action!)['Notes']).toContain('Hazard class: Class 8, UN 1789');
    await cancel(lakshmi, ok.action);
    await refused(lakshmi, bookMsg({ material: 'Power transformer' }), /length, width and height/i);
  });

  test('ordinary cargo is not asked for special handling', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg());
    expect(body.reply).not.toMatch(/temperature|hazard|length, width/i);
    await cancel(lakshmi, body.action);
  });
});

test.describe('Smart booking: recent bookings (API)', () => {
  test('suggests the last shipment with route, truck and no price; a rate card ending soon, then expired, is flagged', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.northstar], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const booked = await lane.book('CONTRACT', { carrierIds: [r.northstar] });
      expect(booked.status(), await booked.text()).toBe(201);
      // NorthStar accepts: it is the previous carrier, whose rate card is checked even after it lapses.
      expect((await carrierAccepts(request, (await booked.json()).trip.number, r.northstar)).status()).toBe(200);

      const card = async (validTo: string) => {
        const c = (await (await anita.get(`/rate-cards/${r.northstar}`)).json()).rateCard as { validFrom: string | null; lines: Record<string, unknown>[] };
        const lines = c.lines.map((l) => ({ origin: l.origin, destination: l.destination, truckType: l.truckType, rate: l.rate, detentionPerDay: l.detentionPerDay, freeHours: l.freeHours, transitDays: l.transitDays }));
        const put = await anita.put(`/rate-cards/${r.northstar}`, { validFrom: c.validFrom ?? undefined, validTo, lines });
        expect([200, 201], await put.text()).toContain(put.status());
      };

      const fine = await chat(anita, 'show my recent bookings');
      expect(fine.toolsUsed).toContain('recent_bookings');
      expect(fine.action ?? null).toBeNull();
      expect(fine.reply).toContain(lane.from.name);
      expect(fine.reply).toContain(lane.to.name);
      expect(fine.reply).toContain('19ft');
      // No price from the old shipment comes back (the contract rate was 19,000).
      expect(fine.reply).not.toMatch(/₹|19,?000|rate\b.*\d{2},?\d{3}/);

      await card(istDay(10));
      const soon = await chat(anita, 'repeat my last booking');
      expect(soon.reply).toMatch(/rate card for NorthStar Logistics ends on .* \(10 days\)/);

      await card(istDay(-3));
      const gone = await chat(anita, 'same as last time');
      expect(gone.reply).toMatch(/rate card for NorthStar Logistics expired on/);
      expect(gone.reply).toMatch(/No carrier has a valid contract rate for this lane today/);

      // An address switched off in Masters is flagged.
      expect((await anita.patch(`/addresses/${lane.from.id}`, { isActive: false })).status()).toBe(200);
      const off = await chat(anita, 'recent bookings');
      expect(off.reply).toMatch(new RegExp(`pickup address ${lane.from.name} is no longer active`));
    } finally {
      await lane.restore();
    }
  });

  test("data isolation: another company's recent bookings never show a Sunrise shipment", async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.northstar], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      expect((await lane.book('CONTRACT', { carrierIds: [r.northstar] })).status()).toBe(201);
      const mine = await chat(anita, 'recent bookings');
      expect(mine.reply).toContain(lane.from.name);
      const theirs = await chat(meera, 'recent bookings');
      expect(theirs.toolsUsed).toContain('recent_bookings');
      expect(theirs.reply).not.toContain(lane.from.name);
      expect(theirs.reply).not.toContain(lane.to.name);
      expect(theirs.reply).not.toMatch(/Ambattur|Sunrise|NorthStar|Kaveri|Deccan/);
    } finally {
      await lane.restore();
    }
  });

  test('a carrier user has no recent_bookings tool', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const body = await chat(vijay, 'recent bookings');
    // The fake model still tries the call, but the carrier toolset has no such tool: nothing is returned.
    expect(body.reply).toMatch(/couldn't|unknown/i);
    expect(body.reply).not.toMatch(/recent booking/i);
    expect(body.action ?? null).toBeNull();
  });
});

/** A Broadcast shipment on a lane of its own where NorthStar (contract carrier) has accepted at `rate`. */
async function broadcastWithQuote(request: APIRequestContext, anita: Client, rate: number) {
  const r = await refs(anita);
  const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar], contract: [{ carrierId: r.northstar, rate }] });
  const res = await lane.book('BROADCAST');
  expect(res.status(), await res.text()).toBe(201);
  const trip = (await res.json()).trip as { id: string; number: string };
  const arjun = await asUser(request, USERS.otherCarrier);
  expect((await arjun.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200);
  const quote = ((await getTrip(anita, trip.id)).quotes as { id: string; carrier: string }[]).find((q) => q.carrier === 'NorthStar Logistics')!;
  return { lane, trip, quoteId: quote.id, r };
}

test.describe('Smart booking: switch to broadcast (API)', () => {
  test('a contract shipment nobody accepted: the card changes nothing until Confirm, then every eligible carrier is asked', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const res = await lane.book('CONTRACT', { carrierIds: [r.northstar] });
      expect(res.status(), await res.text()).toBe(201);
      const trip = (await res.json()).trip as { id: string; number: string };

      // Still being offered: not closed, so there is nothing to switch and no card.
      await refused(anita, `broadcast: trip=${trip.number}`, /closed|answered|time is up|every carrier/i);

      expect((await carrierPasses(request, trip.number, r.northstar, 'No truck')).status()).toBe(200);
      let t = await getTrip(anita, trip.id);
      expect(t).toMatchObject({ sourcingMode: 'CONTRACT', canBroadcast: true });
      // Closed with no winner: nothing switches by itself, and asking about quotes does not either.
      const asked = await chat(anita, `quotes for ${trip.number}`);
      expect(asked.toolsUsed).toContain('list_quotes');
      expect(asked.action ?? null).toBeNull();
      expect((await getTrip(anita, trip.id)).sourcingMode).toBe('CONTRACT');

      const action = await prepared(anita, `broadcast: trip=${trip.number}`, 'BROADCAST_NOW');
      expect(lineMap(action)['What happens']).toMatch(/Nothing is awarded automatically/);
      expect((await getTrip(anita, trip.id)).sourcingMode).toBe('CONTRACT'); // the card changed nothing
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(404); // Kaveri was not offered this load yet

      const done = await confirm(anita, action);
      expect(done.status(), await done.text()).toBe(200);
      expect((await done.json()).result.message).toMatch(/Asked 1 carrier to quote/);
      t = await getTrip(anita, trip.id);
      expect(t.sourcingMode).toBe('BROADCAST');
      expect(t.carrier ?? null).toBeNull(); // nothing is awarded
      expect((await vijay.post(`/carrier/loads/${trip.id}/quote`, { amount: 18000 })).status()).toBe(200);
    } finally {
      await lane.restore();
    }
  });

  test('another company and a carrier cannot prepare it', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const meera = await asUser(request, USERS.otherShipper);
    const vijay = await asUser(request, USERS.carrier);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar], contract: [{ carrierId: r.northstar, rate: 19000 }] });
    try {
      const trip = (await (await lane.book('CONTRACT', { carrierIds: [r.northstar] })).json()).trip as { id: string; number: string };
      await carrierPasses(request, trip.number, r.northstar);
      await refused(meera, `broadcast: trip=${trip.number}`, /not found|no trip/i);
      expect((await chat(vijay, `broadcast: trip=${trip.number}`)).action ?? null).toBeNull();
      expect((await getTrip(anita, trip.id)).sourcingMode).toBe('CONTRACT');
    } finally {
      await lane.restore();
    }
  });
});

test.describe('Smart booking: award by chat (API)', () => {
  test('happy path: the named carrier is awarded only on Confirm', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const { lane, trip } = await broadcastWithQuote(request, anita, 19000);
    try {
      const action = await prepared(anita, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      expect(lineMap(action)).toMatchObject({ 'Award to': 'NorthStar Logistics' });
      expect(lineMap(action)['What happens']).toMatch(/awarded now/);
      expect((await getTrip(anita, trip.id)).status).not.toBe('AWARDED');
      const done = await confirm(anita, action);
      expect(done.status(), await done.text()).toBe(200);
      expect((await done.json()).result.message).toMatch(/^Awarded .* to NorthStar Logistics/);
      expect(await getTrip(anita, trip.id)).toMatchObject({ status: 'AWARDED', carrier: 'NorthStar Logistics', amount: 19000 });
    } finally {
      await lane.restore();
    }
  });

  test('a carrier the user did not name, or only a fragment of a name, is refused with no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const { lane, trip } = await broadcastWithQuote(request, anita, 19000);
    try {
      for (const pick of ['cheapest', 'best', 'lowest', 'any', 'recommended']) await refused(anita, `award: trip=${trip.number}; carrier=${pick}`, /which carrier|not named|ask/i);
      await refused(anita, `award: trip=${trip.number}; carrier=`, /which carrier|ask/i); // nothing said
      await refused(anita, `award: trip=${trip.number}; carrier=a`, /not named|has not named|ask which/i); // a fragment under 3 characters
      await refused(anita, `award: trip=${trip.number}; carrier=Logistics Ltd`, /No open quote|has not named|ask/i); // not a quote on this shipment
      expect((await getTrip(anita, trip.id)).status).not.toBe('AWARDED');
    } finally {
      await lane.restore();
    }
  });

  test('above the approval limit: Priya (up to 40,000) gets a card that goes to an approver; Confirm awards nothing', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const priya = await asUser(request, PRIYA);
    const { lane, trip } = await broadcastWithQuote(request, anita, 45000);
    try {
      const action = await prepared(priya, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      expect(lineMap(action)['What happens']).toMatch(/above your approval limit.*approver/);
      const done = await confirm(priya, action);
      expect(done.status(), await done.text()).toBe(200);
      expect((await done.json()).result.message).toMatch(/for approval/);
      const t = await getTrip(anita, trip.id);
      expect(t.status).not.toBe('AWARDED');
      expect(t.awardPending).toMatchObject({ carrier: 'NorthStar Logistics', amount: 45000 });
      // Anita's limit covers it: she approves in the inbox.
      expect((await anita.post(`/approvals/${t.awardPending.approvalId}/approve`)).status()).toBe(200);
      expect((await getTrip(anita, trip.id)).status).toBe('AWARDED');
    } finally {
      await lane.restore();
    }
  });

  test('within the limit Priya awards at once', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const priya = await asUser(request, PRIYA);
    const { lane, trip } = await broadcastWithQuote(request, anita, 19000);
    try {
      const action = await prepared(priya, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      expect(lineMap(action)['What happens']).toMatch(/awarded now/);
      expect((await confirm(priya, action)).status()).toBe(200);
      expect((await getTrip(anita, trip.id)).status).toBe('AWARDED');
    } finally {
      await lane.restore();
    }
  });

  test('unauthorized: a booking executive only sends it for approval and cannot approve it; a carrier and another company get no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const karthik = await asUser(request, USERS.shipperExec);
    const meera = await asUser(request, USERS.otherShipper);
    const vijay = await asUser(request, USERS.carrier);
    const { lane, trip } = await broadcastWithQuote(request, anita, 19000);
    try {
      const action = await prepared(karthik, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      expect(lineMap(action)['What happens']).toMatch(/above your approval limit/); // no limit: always an approver
      expect((await confirm(karthik, action)).status()).toBe(200);
      const t = await getTrip(anita, trip.id);
      expect(t.status).not.toBe('AWARDED');
      await refused(karthik, `approve: ref=${trip.number}`, /./); // he cannot approve his own award
      expect((await karthik.post(`/approvals/${t.awardPending.approvalId}/approve`)).status()).toBe(403);
      expect((await getTrip(anita, trip.id)).status).not.toBe('AWARDED');
      // Clean up: the pending approval would otherwise stay in Anita's inbox for later tests.
      expect((await anita.post(`/approvals/${t.awardPending.approvalId}/reject`, { reason: 'Test clean-up' })).status()).toBe(200);

      await refused(meera, `award: trip=${trip.number}; carrier=NorthStar`, /not found|no trip/i);
      expect((await chat(vijay, `award: trip=${trip.number}; carrier=NorthStar`)).action ?? null).toBeNull();
    } finally {
      await lane.restore();
    }
  });

  test('stale card: the approver limit changes between the card and Confirm, so Confirm is 409 ACTION_STALE', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const priya = await asUser(request, PRIYA);
    const { lane, trip } = await broadcastWithQuote(request, anita, 45000);
    const users = (await (await anita.get('/users')).json()).users as { id: string; email: string; approvalLimit: number | null }[];
    const me = users.find((u) => u.email === PRIYA.email)!;
    try {
      const action = await prepared(priya, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      const up = await anita.patch(`/users/${me.id}`, { approvalLimit: 50000 }); // now the award would go straight through
      expect(up.status(), await up.text()).toBe(200);
      const res = await confirm(priya, action);
      expect(res.status()).toBe(409);
      expect(await errCode(res)).toBe('ACTION_STALE');
      expect((await getTrip(anita, trip.id)).status).not.toBe('AWARDED');
    } finally {
      await anita.patch(`/users/${me.id}`, { approvalLimit: me.approvalLimit ?? 40000 });
      await lane.restore();
    }
  });

  test('two over-limit awards at once on one trip make exactly one pending approval', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const priya = await asUser(request, PRIYA);
    const karthik = await asUser(request, USERS.shipperExec);
    const { lane, trip, quoteId } = await broadcastWithQuote(request, anita, 45000);
    try {
      const [a, b] = await Promise.all([priya.post(`/trips/${trip.id}/award`, { quoteId }), karthik.post(`/trips/${trip.id}/award`, { quoteId })]);
      expect([a.status(), b.status()].sort(), `${await a.text()} | ${await b.text()}`).toEqual([200, 409]);
      const lost = a.status() === 409 ? a : b;
      expect(await errCode(lost)).toBe('AWARD_PENDING');
      const items = ((await (await anita.get('/approvals')).json()).approvals as { id: string; ref: string; kind: string }[]).filter((x) => x.ref === trip.number && x.kind === 'AWARD');
      expect(items).toHaveLength(1);
      // Clean up the one pending approval.
      expect((await anita.post(`/approvals/${items[0].id}/reject`, { reason: 'Test clean-up' })).status()).toBe(200);
    } finally {
      await lane.restore();
    }
  });
});

test.describe('Smart booking: Confirm is idempotent (API)', () => {
  test('two Confirms of the same booking at once create exactly one trip', async ({ request }) => {
    // Anita, not the demo company: the demo data spec counts that company's trips.
    const lakshmi = await asUser(request, USERS.shipperHead);
    const body = await chat(lakshmi, bookMsg({ pickup: 'Ambattur DC', drop: 'Hosur Plant', weight: '14', reference: `IDEM-${uniq()}` }));
    expect(body.action, body.reply).toBeTruthy();
    expect(lineMap(body.action!)['Truck']).toBeUndefined();
    const [a, b] = await Promise.all([confirm(lakshmi, body.action!), confirm(lakshmi, body.action!)]);
    expect([a.status(), b.status()].sort(), `${await a.text()} | ${await b.text()}`).toEqual([200, 409]);
    const ok = a.status() === 200 ? a : b;
    const number = (await ok.json()).result.tripNumber as string;
    const trips = ((await (await lakshmi.get('/trips')).json()).trips as { number: string }[]).filter((t) => t.number === number);
    expect(trips).toHaveLength(1);
    // And a later Confirm is still refused: one booking only.
    expect((await confirm(lakshmi, body.action!)).status()).toBe(409);
  });

  test('two Confirms of the same award at once award once', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const { lane, trip } = await broadcastWithQuote(request, anita, 19000);
    try {
      const action = await prepared(anita, `award: trip=${trip.number}; carrier=NorthStar`, 'AWARD_QUOTE');
      const [a, b] = await Promise.all([confirm(anita, action), confirm(anita, action)]);
      expect([a.status(), b.status()].sort(), `${await a.text()} | ${await b.text()}`).toEqual([200, 409]);
      expect((await getTrip(anita, trip.id)).status).toBe('AWARDED');
    } finally {
      await lane.restore();
    }
  });
});

test.describe('Smart booking: five fields, suggestions and edits (API)', () => {
  test('"book a truck" asks only pickup, drop, material, pickup date and time, weight, with tonnes prefilled', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, 'I want to book a truck');
    expect(body.action ?? null).toBeNull();
    expect(body.form, body.reply).toBeTruthy();
    expect(body.form!.fields.map((f) => f.key)).toEqual(['pickup', 'drop', 'material', 'weight', 'weightUnit', 'pickupAt']);
    expect(body.form!.fields.find((f) => f.key === 'weightUnit')!.value).toMatch(/tonne/i);
  });

  test('a bare weight is taken as tonnes and shown as such', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg({ weightUnit: undefined as never }));
    expect(body.action, body.reply).toBeTruthy();
    expect(lineMap(body.action!)['Weight']).toBe('8 t');
    await cancel(lakshmi, body.action);
  });

  test('a lane with contract carriers gets Contract (suggested) and a checklist of the carriers with their current rates', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg());
    const lines = lineMap(body.action!);
    expect(lines['Carrier search']).toMatch(/^Contract: offered to .+ only, at its contract rate/);
    const asked = carriersOf(body);
    expect(asked.length).toBeGreaterThan(1);
    for (const o of asked) expect(JSON.stringify(o)).toMatch(/₹[\d,]+.*contract rate/);
    await cancel(lakshmi, body.action);
  });

  test('card text is plain: no garbled characters (mojibake) in any line', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const body = await chat(lakshmi, bookMsg());
    expect(JSON.stringify(card(body).lines)).not.toMatch(/[\u00c2\u00e2][\u0080-\u00bf\u20ac\u2020\u201a]/);
    await cancel(lakshmi, body.action);
  });

  test('a lane without a contract rate gets Broadcast (suggested) and the names of the carriers asked, no prices', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.northstar], contract: [] });
    try {
      const body = await chat(anita, bookMsg({ pickup: lane.from.name, drop: lane.to.name, weight: '5' }));
      expect(body.action, body.reply).toMatchObject({ kind: 'CREATE_BOOKING', status: 'PENDING' });
      const lines = lineMap(body.action!);
      expect(lines['Truck']).toBeUndefined();
      expect(lines['Carrier search']).toMatch(/^Broadcast: carriers quote/);
      expect(carriersOf(body).map((o) => o.name).sort()).toEqual(['Kaveri Roadlines', 'NorthStar Logistics']);
      expect(JSON.stringify([body.action!.lines, carriersOf(body)])).not.toContain('₹');
      await cancel(anita, body.action);
    } finally {
      await lane.restore();
    }
  });

  test('a route with no carrier at all: the reason is in the chat and there is no card', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const lane = await sourcingLane(anita, { laneCarriers: [], contract: [] });
    try {
      await refused(anita, bookMsg({ pickup: lane.from.name, drop: lane.to.name, weight: '5' }), /couldn't find a carrier/i);
    } finally {
      await lane.restore();
    }
  });

  test('packages: a count the server worked out is not shown; one the user names is', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const base = { pickup: 'Ambattur DC', drop: 'Hosur Plant', weight: '14' };
    const guessed = await chat(anita, bookMsg({ ...base, material: `no-estimate rice ${uniq()}` }));
    expect(guessed.action, guessed.reply).toBeTruthy();
    expect(lineMap(guessed.action!)['Packages']).toBeUndefined();
    await cancel(anita, guessed.action);

    const named = await chat(anita, bookMsg({ ...base, material: `Rice ${uniq()}`, packageQty: '200', packageUnit: 'Bags' }));
    expect(lineMap(named.action!)['Packages']).toBe('200 Bags'); // said by the user: not marked as suggested
    await cancel(anita, named.action);
  });

  test("packages: a material booked before reuses that unit and scales the count to the new weight", async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const material = `Rice ${uniq()}`;
    const base = { pickup: 'Ambattur DC', drop: 'Hosur Plant', material };
    const first = await chat(anita, bookMsg({ ...base, weight: '14', packageQty: '100', packageUnit: 'Bags' }));
    expect(first.action, first.reply).toBeTruthy();
    expect((await confirm(anita, first.action!)).status()).toBe(200);

    const again = await chat(anita, bookMsg({ ...base, weight: '15.4' })); // 10 % heavier
    expect(again.action, again.reply).toBeTruthy();
    expect(lineMap(again.action!)['Packages']).toBeUndefined();
    const done = await confirm(anita, again.action!);
    expect(done.status()).toBe(200);
    // The booking, and so the carrier, has it.
    const { trip } = await (await anita.get(`/trips/${(await done.json()).result.tripId}`)).json();
    expect(trip.materials[0]).toMatchObject({ packageQty: 110, packageUnit: 'Bags' });
    expect(trip.truckType).toBeTruthy();
  });

  test('chat edits prepare the card again: "make it broadcast", "use 32ft", "200 bags"; the old card can no longer be confirmed', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.demoHead);
    const first = await chat(lakshmi, bookMsg());
    expect(lineMap(card(first))['Carrier search']).toMatch(/^Contract: offered to .+ only, at its contract rate/);

    const broadcast = await chat(lakshmi, bookMsg({ sourcingMode: 'broadcast' }), first.conversationId);
    expect(broadcast.action, broadcast.reply).toBeTruthy();
    expect(broadcast.action!.id).not.toBe(first.action!.id);
    expect(lineMap(broadcast.action!)['Carrier search']).toMatch(/^Broadcast: /); // asked for, so not "(suggested)"
    expect(carriersOf(broadcast).length).toBeGreaterThan(0);
    expect((await confirm(lakshmi, first.action!)).status()).toBe(409); // replaced

    const truck = await chat(lakshmi, bookMsg({ truckType: '32ft SXL' }), first.conversationId);
    expect(lineMap(card(truck))['Truck']).toBe('32ft SXL'); // named by the user: no longer "(suggested)"
    const bags = await chat(lakshmi, bookMsg({ packageQty: '200', packageUnit: 'Bags' }), first.conversationId);
    expect(lineMap(card(bags))['Packages']).toBe('200 Bags');
    expect((await confirm(lakshmi, truck.action!)).status()).toBe(409);
    await cancel(lakshmi, bags.action);
  });
});

test.describe('Smart booking: pickup and drop from the user\'s own words (API)', () => {
  /** "Book a truck", then the form answer with only a spoken line; the fake model sends the form back with empty pickup and drop. */
  const said = async (c: Client, spoken: string) => {
    const first = await chat(c, 'Book a truck');
    expect(first.form, first.reply).toBeTruthy();
    return chat(c, `Weight unit: tonnes\nSpoken: ${spoken}`, first.conversationId);
  };
  const value = (b: Chat, key: string) => b.form!.fields.find((f) => f.key === key)?.value;

  test('"Chennai to Bangalore" fills Ambattur DC and Hosur Plant, so the next question is the material', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.shipperHead);
    const body = await said(lakshmi, 'Chennai to Bangalore');
    expect(body.form, body.reply).toBeTruthy();
    expect(value(body, 'pickup')).toBe('Ambattur DC, Chennai');
    expect(value(body, 'drop')).toBe('Hosur Plant, Bengaluru');
    expect(value(body, 'material')).toBeUndefined();
    expect(body.reply).toContain('Got it, Ambattur DC, Chennai → Hosur Plant, Bengaluru');
    expect(body.reply).not.toMatch(/fix one thing/i);
  });

  test('"to Bangalore from Chennai" puts Chennai as the pickup', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.shipperHead);
    const body = await said(lakshmi, 'to Bangalore from Chennai');
    expect(value(body, 'pickup')).toBe('Ambattur DC, Chennai');
    expect(value(body, 'drop')).toBe('Hosur Plant, Bengaluru');
  });

  test('one place needs a clear cue; without one nothing is filled and the reply says it was not caught', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.shipperHead);
    const from = await said(lakshmi, 'from Chennai');
    expect(value(from, 'pickup')).toBe('Ambattur DC, Chennai');
    expect(value(from, 'drop')).toBeUndefined();
    const bare = await said(lakshmi, 'Bangalore');
    expect(value(bare, 'pickup')).toBeUndefined();
    expect(value(bare, 'drop')).toBeUndefined();
    expect(bare.reply).toMatch(/didn't catch/i);
    expect(bare.reply).not.toMatch(/fix one thing/i);
  });

  test('a city with two eligible addresses is never guessed; the other side is still filled', async ({ request }) => {
    const lakshmi = await asUser(request, USERS.shipperHead);
    const extra = (await (await lakshmi.post('/addresses', { ...LOC, name: `Guindy Yard ${uniq()}`, city: 'Chennai', line1: 'Guindy Industrial Estate', kind: 'PICKUP' })).json()).address;
    try {
      const body = await said(lakshmi, 'Chennai to Bangalore');
      expect(value(body, 'pickup')).toBeUndefined();
      expect(value(body, 'drop')).toBe('Hosur Plant, Bengaluru');
    } finally {
      await lakshmi.patch(`/addresses/${extra.id}`, { isActive: false });
    }
  });
});

test.describe('Smart booking: an open form answered in prose (API)', () => {
  const FAKE_FALLBACK = /I can look up a trip by its number/;

  test('a typed route with no tool call still brings the form back, route filled, and the prose is not kept', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const first = await chat(anita, 'Book a truck');
    expect(first.form, first.reply).toBeTruthy();
    const body = await chat(anita, 'Chennai to Bangalore', first.conversationId);
    expect(body.form, body.reply).toBeTruthy();
    const f = (k: string) => body.form!.fields.find((x) => x.key === k)?.value;
    expect(f('pickup')).toBe('Ambattur DC, Chennai');
    expect(f('drop')).toBe('Hosur Plant, Bengaluru');
    expect(body.reply).toContain('Got it, Ambattur DC, Chennai → Hosur Plant, Bengaluru');
    expect(body.reply).not.toMatch(FAKE_FALLBACK);
    const saved = await (await anita.get(`/assistant/conversations/${first.conversationId}`)).json();
    expect(JSON.stringify(saved.messages)).not.toMatch(FAKE_FALLBACK);
  });

  test('a real question while the form is open gets its text answer, not a form', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const first = await chat(anita, 'Book a truck');
    const body = await chat(anita, 'what is a 32ft SXL?', first.conversationId);
    expect(body.form ?? null).toBeNull();
    expect(body.action ?? null).toBeNull();
    expect(body.reply).toMatch(FAKE_FALLBACK);
  });
});
