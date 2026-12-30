import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { refs, shipperHead } from './trips.helpers';
import { assignedTrip, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import { db } from './driver.notify.helpers';
import { driverSays, mockNext, mockRequests, mockReset } from './whatsapp.mock';

// Drivers act on WhatsApp: each reply runs the same driver service as the app, on the real trip.

const TEXT = '/api/ext/v3/conversations/messages/text';
const INTERACTIVE = '/api/ext/v3/conversations/messages/interactive';
type Body = { target: string; text?: string; type?: string; button_message?: { body: string; buttons: { text: string }[] }; list_message?: { sections: { rows: { title: string }[] }[] } };
type Ev = { status: string; outcome: string | null; driverId: string | null; tripId: string | null; processedAt: string | null };

const q = (code: string) => JSON.parse(db(`console.log(JSON.stringify(await (async()=>{${code}})()))`));
const phoneOf = (driverId: string) => db(`console.log((await p.driver.findUnique({where:{id:'${driverId}'}})).phone)`).replace(/\D/g, '');
const event = (id: string): Ev | null => q(`return p.whatsAppEvent.findUnique({where:{waEventKey:'in:${id}'}})`);

/** Waits until the webhook has processed the message (replies are sent before the event is finished). */
async function settled(id: string): Promise<Ev> {
  await expect.poll(() => event(id)?.processedAt ?? null, { timeout: 15_000 }).not.toBeNull();
  return event(id)!;
}
async function say(request: APIRequestContext, phone: string, m: Parameters<typeof driverSays>[2]) {
  return settled(await driverSays(request, phone, m));
}
/** Everything sent to this number in the session (texts, buttons and lists), oldest first. */
const sentTo = async (request: APIRequestContext, phone: string) =>
  (await mockRequests(request)).filter((r) => r.method === 'POST' && (r.path === TEXT || r.path === INTERACTIVE) && (r.body as Body).target === phone).map((r) => r.body as Body);
const texts = async (request: APIRequestContext, phone: string) => (await sentTo(request, phone)).filter((b) => b.text !== undefined).map((b) => b.text!);
const lastButtons = async (request: APIRequestContext, phone: string) =>
  (await sentTo(request, phone)).filter((b) => b.button_message).pop()?.button_message?.buttons.map((b) => b.text);

/** The assignment template has been answered, so the driver's buttons belong to that trip. */
const templateDone = (driverId: string) =>
  expect.poll(() => q(`return (await p.whatsAppOutbox.findMany({where:{driverId:'${driverId}',kind:'TRIP_ASSIGNED',state:'QUEUED'}})).length`)).toBe(0);
const auditCount = (tripId: string, action: string) => q(`return p.auditLog.count({where:{tripId:'${tripId}',action:'${action}'}})`) as number;
const tripRow = (tripId: string) => q(`return p.trip.findUnique({where:{id:'${tripId}'},select:{status:true,driverId:true,shipperId:true,carrierId:true}})`) as { status: string; driverId: string; shipperId: string; carrierId: string };
const notices = (tripId: string, companyId: string, kind?: string) =>
  q(`return p.notification.count({where:{tripId:'${tripId}',companyId:'${companyId}'${kind ? `,kind:'${kind}'` : ''}}})`) as number;

async function ready(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await readyTrip(request, anita, await refs(anita));
  await templateDone(trip.driver.id);
  return { anita, trip, phone: phoneOf(trip.driver.id) };
}

test.describe('WhatsApp driver actions (API)', () => {
  test.beforeEach(async ({ request }) => {
    await mockReset(request);
  });

  test('unknown number gets one generic reply and no trip data', async ({ request }) => {
    const n = '919999900001';
    db(`await p.whatsAppUnknownReply.deleteMany({})`);
    const a = await say(request, n, { text: 'hello' });
    const b = await say(request, n, { text: 'Loaded SH-1001' });
    expect([a.outcome, b.outcome]).toEqual(['UNKNOWN_NUMBER', 'UNKNOWN_NUMBER']);
    expect(a.driverId).toBeNull();
    const got = await sentTo(request, n);
    expect(got).toHaveLength(1);
    expect(got[0].text).toBe("This number isn't registered with a carrier on DigitRell.");
    expect(got[0].text).not.toContain('SH-');
    // Two at once from another unknown number: still one reply (the gate is one statement).
    const m = '919999900002';
    const ids = await Promise.all([1, 2].map(() => driverSays(request, m, { text: 'hi' })));
    for (const id of ids) expect((await settled(id)).outcome).toBe('UNKNOWN_NUMBER');
    expect(await sentTo(request, m)).toHaveLength(1);
  });

  test('phone formats match; two drivers on one number match neither', async ({ request }) => {
    const a = await freshFleet(request);
    const b = await freshFleet(request);
    const c = await freshFleet(request);
    db(
      `await p.driver.update({where:{id:'${a.driver.id}'},data:{phone:'9876543210'}});` +
        `await p.driver.update({where:{id:'${b.driver.id}'},data:{phone:'+91 98765 43219'}});` +
        `await p.driver.update({where:{id:'${c.driver.id}'},data:{phone:'919876543219'}});`,
    );
    try {
      const plain = await say(request, '919876543210', { text: 'hi' });
      expect(plain.outcome).not.toBe('UNKNOWN_NUMBER');
      expect(plain.driverId).toBe(a.driver.id);
      // b and c are the same number written two ways: neither is picked, nothing is sent.
      const both = await say(request, '919876543219', { text: 'hi' });
      expect(both.outcome).toBe('AMBIGUOUS_NUMBER');
      expect(both.driverId).toBeNull();
      expect(await sentTo(request, '919876543219')).toHaveLength(0);
      db(`await p.driver.update({where:{id:'${c.driver.id}'},data:{isActive:false}})`);
      expect((await say(request, '919876543219', { text: 'hi' })).driverId).toBe(b.driver.id);
    } finally {
      db(`await p.driver.updateMany({where:{id:{in:['${a.driver.id}','${b.driver.id}','${c.driver.id}']}},data:{isActive:false}})`);
    }
  });

  test('accept acknowledges once', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await templateDone(trip.driver.id);
    const phone = phoneOf(trip.driver.id);
    const t = tripRow(trip.id);
    const ev = await say(request, phone, { button: 'Accept' });
    expect(ev).toMatchObject({ status: 'PROCESSED', outcome: 'ACKNOWLEDGED', driverId: trip.driver.id, tripId: trip.id });
    const ack = q(`return p.auditLog.findFirst({where:{tripId:'${trip.id}',action:'DRIVER_ACKNOWLEDGED'}})`);
    expect(ack.data.channel).toBe('WHATSAPP');
    expect(ack.actor).toBe(`whatsapp:driver:${trip.driver.id}`);
    const n = notices(trip.id, t.carrierId, 'DRIVER_ACKNOWLEDGED');
    expect(n).toBeGreaterThan(0);
    expect(await lastButtons(request, phone)).toEqual(['Reached pickup', 'Help']);
    await say(request, phone, { button: 'Accept' });
    expect(notices(trip.id, t.carrierId, 'DRIVER_ACKNOWLEDGED')).toBe(n);
    expect(auditCount(trip.id, 'DRIVER_ACKNOWLEDGED')).toBe(1);
    for (const s of await texts(request, phone)) expect(s.length).toBeLessThanOrEqual(300);
  });

  test('reject alerts carrier only', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await templateDone(trip.driver.id);
    const before = tripRow(trip.id);
    const shipperNotices = notices(trip.id, before.shipperId);
    const ev = await say(request, phoneOf(trip.driver.id), { button: 'Reject' });
    expect(ev.outcome).toBe('DECLINED');
    expect(notices(trip.id, before.carrierId, 'DRIVER_DECLINED')).toBeGreaterThan(0);
    expect(tripRow(trip.id)).toEqual(before);
    expect(q(`return p.tripException.count({where:{tripId:'${trip.id}'}})`)).toBe(0);
    expect(notices(trip.id, before.shipperId)).toBe(shipperNotices);
    const shipperFeed = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.activity as { action: string }[];
    expect(shipperFeed.map((a) => a.action)).not.toContain('DRIVER_DECLINED');
  });

  test('steps in order', async ({ request }) => {
    const { trip, phone } = await ready(request);
    const step = async (button: string, outcome: string, action: string, buttons: string[] | null) => {
      const ev = await say(request, phone, { button });
      expect(ev.outcome).toBe(outcome);
      expect(ev.tripId).toBe(trip.id);
      expect(auditCount(trip.id, action)).toBe(1);
      if (buttons) expect(await lastButtons(request, phone)).toEqual(buttons);
    };
    await step('Reached pickup', 'STEP_REACHED_PICKUP', 'TRACK_REACHED_PICKUP', ['Loaded', 'Help']);
    expect(tripRow(trip.id).status).toBe('READY_FOR_PICKUP');
    await step('Loaded', 'STEP_LOADED', 'TRACK_LOADED', ['Reached drop', 'Delay', 'Breakdown']);
    expect(tripRow(trip.id).status).toBe('IN_TRANSIT');
    const buttonsBefore = (await sentTo(request, phone)).filter((b) => b.button_message).length;
    await step('Reached drop', 'STEP_REACHED_DROP', 'TRACK_REACHED_DROP', null);
    expect(tripRow(trip.id).status).toBe('IN_TRANSIT');
    expect((await sentTo(request, phone)).filter((b) => b.button_message).length).toBe(buttonsBefore);
    const last = (await texts(request, phone)).slice(-2);
    expect(last).toEqual([
      'Get the consignee to confirm receipt with the code sent to them. Your carrier will mark it delivered.',
      'Once your carrier marks it delivered, send a photo of the signed LR here.',
    ]);
    // The carrier hears each step, as from the app.
    const c = tripRow(trip.id).carrierId;
    expect(q(`return p.notification.count({where:{tripId:'${trip.id}',companyId:'${c}',kind:'DRIVER_UPDATE'}})`)).toBeGreaterThanOrEqual(3);
    for (const s of await texts(request, phone)) expect(s).not.toMatch(/₹|freight|budget|rate\b/i);
  });

  test('a WhatsApp step is named after the driver, not System', async ({ request }) => {
    const { anita, trip, phone } = await ready(request);
    await say(request, phone, { button: 'Reached pickup' });
    await say(request, phone, { button: 'Loaded' });
    const feed = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.activity as { action: string; actor: string }[];
    expect(feed.find((a) => a.action === 'TRACK_LOADED')?.actor).toBe(trip.driver.name);
    const log = (await (await anita.get(`/activity?q=${trip.number}`)).json()).entries as { action: string; who: string }[];
    expect(log.find((a) => a.action === 'TRACK_LOADED')?.who).toBe(trip.driver.name);
    const vijay = await asUser(request, USERS.carrier);
    const team = (await (await vijay.get(`/carrier/activity?who=team&q=${trip.number}`)).json()).entries as { action: string; who: string }[];
    expect(team.find((a) => a.action === 'TRACK_LOADED')?.who).toBe(trip.driver.name);
  });

  test('step out of order refused', async ({ request }) => {
    const { trip, phone } = await ready(request);
    const ev = await say(request, phone, { button: 'Reached drop' });
    expect(ev.outcome).toBe('WRONG_STATE');
    expect((await texts(request, phone)).pop()).toMatch(/doesn.t fit a shipment that is ready for pickup/);
    expect(tripRow(trip.id).status).toBe('READY_FOR_PICKUP');
    expect(auditCount(trip.id, 'TRACK_REACHED_DROP')).toBe(0);
    // A delay before the road: the service's answer, no prompt.
    expect((await say(request, phone, { button: 'Delay' })).outcome).toBe('WRONG_STATE');
    expect((await texts(request, phone)).pop()).toBe('Problems can be reported for a shipment on the road.');
  });

  test("other driver's trip refused", async ({ request }) => {
    const { trip } = await ready(request);
    const b = await freshFleet(request);
    const phoneB = phoneOf(b.driver.id);
    // Typed with another driver's number: refused before any confirm buttons are offered.
    const ev = await say(request, phoneB, { text: `Loaded ${trip.number}` });
    expect((await sentTo(request, phoneB)).filter((b) => b.button_message)).toHaveLength(0);
    expect(ev.outcome).toBe('NOT_ON_TRIP');
    expect(await texts(request, phoneB)).toEqual([`You're no longer on ${trip.number}.`]);
    expect(tripRow(trip.id).status).toBe('READY_FOR_PICKUP');
    expect(auditCount(trip.id, 'TRACK_LOADED')).toBe(0);
  });

  test('swapped off then taps old button', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await loadedTrip(request, anita, await refs(anita));
    await templateDone(trip.driver.id);
    const phone = phoneOf(trip.driver.id);
    const vijay = await asUser(request, USERS.carrier);
    const { exceptionId } = await (await vijay.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Axle broken' })).json();
    const next = await freshFleet(request);
    const prop = await vijay.post(`/carrier/exceptions/${exceptionId}/proposal`, { fix: 'SWAP', label: 'Swap to a spare truck', payer: 'CARRIER', swap: { truckId: next.truck.id, driverId: next.driver.id } });
    expect(prop.status(), await prop.text()).toBe(200);
    expect((await vijay.post(`/carrier/exceptions/${exceptionId}/resolve`, {})).status()).toBe(200);
    const events = q(`return p.auditLog.count({where:{tripId:'${trip.id}'}})`);
    for (const button of ['Reached drop', 'Accept']) {
      const ev = await say(request, phone, { button });
      expect(ev.outcome).toBe('NOT_ON_TRIP');
      expect((await texts(request, phone)).pop()).toBe(`You're no longer on ${trip.number}.`);
    }
    expect(q(`return p.auditLog.count({where:{tripId:'${trip.id}'}})`)).toBe(events);
  });

  test('two trips: asks which, then acts on the picked one', async ({ request }) => {
    const anita = await shipperHead(request);
    const r = await refs(anita);
    const first = await readyTrip(request, anita, r);
    const second = await readyTrip(request, anita, r);
    await templateDone(first.driver.id);
    // Two trips on one day cannot both be assigned through the API: the second is moved to this driver directly,
    // and no buttons have been sent for either (Wati was down), so the bot cannot know which one is meant.
    db(`await p.trip.update({where:{id:'${second.id}'},data:{driverId:'${first.driver.id}'}});await p.whatsAppSession.updateMany({where:{driverId:'${first.driver.id}'},data:{activeTripId:null}})`);
    const phone = phoneOf(first.driver.id);
    const ask = await say(request, phone, { button: 'Reached pickup' });
    expect(ask.outcome).toBe('ASK_TRIP');
    const list = (await sentTo(request, phone)).find((b) => b.list_message);
    expect(list!.list_message!.sections.flatMap((s) => s.rows.map((x) => x.title)).sort()).toEqual([first.number, second.number].sort());
    expect(auditCount(first.id, 'TRACK_REACHED_PICKUP') + auditCount(second.id, 'TRACK_REACHED_PICKUP')).toBe(0);
    const pick = await say(request, phone, { list: second.number });
    expect(pick).toMatchObject({ outcome: 'STEP_REACHED_PICKUP', tripId: second.id });
    expect(auditCount(second.id, 'TRACK_REACHED_PICKUP')).toBe(1);
    expect(auditCount(first.id, 'TRACK_REACHED_PICKUP')).toBe(0);
    // The step buttons were last sent for the second trip: Loaded goes there, never to "the first open trip".
    expect((await say(request, phone, { button: 'Loaded' })).tripId).toBe(second.id);
    expect(tripRow(second.id).status).toBe('IN_TRANSIT');
    expect(tripRow(first.id).status).toBe('READY_FOR_PICKUP');
  });

  test('delay with reason; an unanswered prompt files on the next message', async ({ request }) => {
    const { trip, phone } = await ready(request);
    await say(request, phone, { button: 'Reached pickup' });
    await say(request, phone, { button: 'Loaded' });
    expect((await say(request, phone, { button: 'Delay' })).outcome).toBe('ASK_PROBLEM');
    expect((await texts(request, phone)).pop()).toBe('What happened? Reply in one message.');
    expect((await say(request, phone, { text: 'Traffic at toll' })).outcome).toBe('PROBLEM_DELAY');
    const ex = q(`return p.tripException.findMany({where:{tripId:'${trip.id}'}})`) as { kind: string; description: string }[];
    expect(ex.map((e) => [e.kind, e.description])).toEqual([['DELAY', 'Traffic at toll']]);

    expect((await say(request, phone, { button: 'Breakdown' })).outcome).toBe('ASK_PROBLEM');
    db(`const s=await p.whatsAppSession.findUnique({where:{driverId:'${trip.driver.id}'}});await p.whatsAppSession.update({where:{driverId:'${trip.driver.id}'},data:{pending:{...s.pending,until:new Date(Date.now()-60000).toISOString()}}})`);
    expect((await say(request, phone, { text: 'help' })).outcome).toBe('HELP');
    const after = q(`return p.tripException.findMany({where:{tripId:'${trip.id}',kind:'BREAKDOWN'}})`) as { description: string }[];
    expect(after.map((e) => e.description)).toEqual(['Reported on WhatsApp']);
  });

  test('concurrent duplicate Loaded', async ({ request }) => {
    test.slow(); // a ready trip, two steps and the duplicate pair: past 90 s on a busy run
    const { trip, phone } = await ready(request);
    await say(request, phone, { button: 'Reached pickup' });
    const id = `wamid.dup.${Date.now()}`;
    await Promise.all([1, 2].map(() => driverSays(request, phone, { button: 'Loaded', id })));
    await settled(id);
    await new Promise((r) => setTimeout(r, 500));
    expect(auditCount(trip.id, 'TRACK_LOADED')).toBe(1);
    expect(q(`return p.whatsAppEvent.count({where:{waEventKey:'in:${id}'}})`)).toBe(1);
  });

  test('typed words never act: they ask to confirm, and only the button runs the step', async ({ request }) => {
    const { trip, phone } = await ready(request);
    await say(request, phone, { button: 'Reached pickup' });
    const negated = await say(request, phone, { text: 'not loaded yet' });
    expect(negated).toMatchObject({ outcome: 'CONFIRM', tripId: trip.id });
    expect(auditCount(trip.id, 'TRACK_LOADED')).toBe(0);
    const confirm = (await sentTo(request, phone)).filter((b) => b.button_message).pop()!.button_message!;
    expect(confirm.body).toBe('Did you mean: Loaded?');
    expect(confirm.buttons.map((b) => b.text)).toEqual(['Loaded', 'Help']);
    expect((await say(request, phone, { text: 'loaded' })).outcome).toBe('CONFIRM');
    expect(auditCount(trip.id, 'TRACK_LOADED')).toBe(0);
    expect((await say(request, phone, { button: 'Loaded' })).outcome).toBe('STEP_LOADED');
    expect(auditCount(trip.id, 'TRACK_LOADED')).toBe(1);
  });

  test('typed "no problem" records no decline', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await templateDone(trip.driver.id);
    const phone = phoneOf(trip.driver.id);
    expect((await say(request, phone, { text: 'no problem' })).outcome).toBe('CONFIRM');
    expect(auditCount(trip.id, 'DRIVER_DECLINED')).toBe(0);
    expect(notices(trip.id, tripRow(trip.id).carrierId, 'DRIVER_DECLINED')).toBe(0);
    expect(await lastButtons(request, phone)).toEqual(['Reject', 'Help']);
  });

  test('a suspended carrier\'s driver is treated as an unknown number', async ({ request }) => {
    const { trip, phone } = await ready(request);
    const carrierId = tripRow(trip.id).carrierId;
    const was = db(`console.log((await p.company.findUnique({where:{id:'${carrierId}'}})).status)`);
    db(`await p.whatsAppUnknownReply.deleteMany({})`);
    db(`await p.company.update({where:{id:'${carrierId}'},data:{status:'SUSPENDED'}})`);
    try {
      const ev = await say(request, phone, { button: 'Reached pickup' });
      expect(ev).toMatchObject({ outcome: 'CARRIER_SUSPENDED', driverId: null, tripId: null });
      expect(auditCount(trip.id, 'TRACK_REACHED_PICKUP')).toBe(0);
      expect(await texts(request, phone)).toEqual(["This number isn't registered with a carrier on DigitRell."]);
      expect((await say(request, phone, { button: 'Loaded' })).outcome).toBe('CARRIER_SUSPENDED');
      expect(await sentTo(request, phone)).toHaveLength(1);
    } finally {
      db(`await p.company.update({where:{id:'${carrierId}'},data:{status:'${was}'}})`);
    }
  });

  test('trips lists the open trips; no trips says so', async ({ request }) => {
    const { trip, phone } = await ready(request);
    expect((await say(request, phone, { text: 'trips' })).outcome).toBe('TRIPS');
    const list = (await sentTo(request, phone)).find((b) => b.list_message);
    expect(list!.list_message!.sections[0].rows.map((x) => x.title)).toEqual([trip.number]);
    const idle = await freshFleet(request);
    const p2 = phoneOf(idle.driver.id);
    expect((await say(request, p2, { button: 'Loaded' })).outcome).toBe('NO_TRIPS');
    expect(await texts(request, p2)).toEqual(['You have no open trips right now.']);
  });

  test('wati failure on a reply does not undo the step', async ({ request }) => {
    const { trip, phone } = await ready(request);
    await mockNext(request, { path: '/conversations/messages', status: 500, times: 2 });
    expect((await say(request, phone, { button: 'Reached pickup' })).outcome).toBe('STEP_REACHED_PICKUP');
    expect(auditCount(trip.id, 'TRACK_REACHED_PICKUP')).toBe(1);
  });
});

