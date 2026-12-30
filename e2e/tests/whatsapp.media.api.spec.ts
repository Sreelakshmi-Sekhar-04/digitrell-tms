import { expect, test, type APIRequestContext } from '@playwright/test';
import { readdirSync } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { refs, shipperHead } from './trips.helpers';
import { deliveredByCarrier, readyTrip } from './lr.helpers';
import { db } from './driver.notify.helpers';
import { driverSays, mockNext, mockRequests, mockReset, mockStageFile } from './whatsapp.mock';

// POD and receipt photos sent on WhatsApp: the file is read from its bytes, kept until the driver says what it is, then handed to the same services as the app.

const TEXT = '/api/ext/v3/conversations/messages/text';
const INTERACTIVE = '/api/ext/v3/conversations/messages/interactive';
const FILE = '/api/ext/v3/conversations/messages/file/';
const UPLOADS = path.join(__dirname, '..', '..', 'backend', 'uploads');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
type Body = { target: string; text?: string; button_message?: { body: string; buttons: { text: string }[] }; list_message?: { sections: { rows: { title: string }[] }[] } };
type Ev = { status: string; outcome: string | null; driverId: string | null; tripId: string | null; processedAt: string | null };

const q = (code: string) => JSON.parse(db(`console.log(JSON.stringify(await (async()=>{${code}})()))`));
const phoneOf = (driverId: string) => db(`console.log((await p.driver.findUnique({where:{id:'${driverId}'}})).phone)`).replace(/\D/g, '');
const event = (id: string): Ev | null => q(`return p.whatsAppEvent.findUnique({where:{waEventKey:'in:${id}'}})`);
async function settled(id: string, timeout = 15_000): Promise<Ev> {
  await expect.poll(() => event(id)?.processedAt ?? null, { timeout }).not.toBeNull();
  return event(id)!;
}
const say = async (request: APIRequestContext, phone: string, m: Parameters<typeof driverSays>[2]) => settled(await driverSays(request, phone, m));
const sentTo = async (request: APIRequestContext, phone: string) =>
  (await mockRequests(request)).filter((r) => r.method === 'POST' && (r.path === TEXT || r.path === INTERACTIVE) && (r.body as Body).target === phone).map((r) => r.body as Body);
const texts = async (request: APIRequestContext, phone: string) => (await sentTo(request, phone)).filter((b) => b.text !== undefined).map((b) => b.text!);
const lastButtons = async (request: APIRequestContext, phone: string) => (await sentTo(request, phone)).filter((b) => b.button_message).pop()?.button_message?.buttons.map((b) => b.text);
const lastList = async (request: APIRequestContext, phone: string) =>
  (await sentTo(request, phone)).filter((b) => b.list_message).pop()?.list_message?.sections[0].rows.map((r) => r.title);
const templateDone = (driverId: string) =>
  expect.poll(() => q(`return (await p.whatsAppOutbox.findMany({where:{driverId:'${driverId}',kind:'TRIP_ASSIGNED',state:'QUEUED'}})).length`)).toBe(0);
/** Temporary files this driver's photos left in the upload folder. */
const tempFiles = (driverId: string) => readdirSync(UPLOADS).filter((n) => n.startsWith(`wa-${driverId}-`));
const podCount = (tripId: string) => q(`return p.fileUpload.count({where:{ownerType:'TRIP_POD',ownerId:'${tripId}',docKey:'POD'}})`) as number;
const expenses = (tripId: string) => q(`return p.driverExpense.findMany({where:{tripId:'${tripId}'}})`) as { type: string; amount: string; status: string; receiptFileId: string | null; source: string }[];

/** The driver sends a picture (or other bytes) as a new WhatsApp message. */
async function sendsFile(request: APIRequestContext, phone: string, bytes: Buffer, mimeType = 'image/png', type = 'image') {
  const id = `wamid.${randomUUID()}`;
  await mockStageFile(request, id, mimeType, bytes.toString('base64'));
  return say(request, phone, { type, id, text: '' });
}

async function open(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await readyTrip(request, anita, await refs(anita));
  await templateDone(trip.driver.id);
  return { trip, phone: phoneOf(trip.driver.id), driverId: trip.driver.id };
}
async function delivered(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await deliveredByCarrier(request, anita, await refs(anita));
  await templateDone(trip.driver.id);
  return { trip, phone: phoneOf(trip.driver.id), driverId: trip.driver.id };
}

test.describe('WhatsApp photos (API)', () => {
  test.beforeEach(async ({ request }) => {
    await mockReset(request);
  });

  test('pod photo stored on the trip', async ({ request }) => {
    const { trip, phone, driverId } = await delivered(request);
    const a = await sendsFile(request, phone, PNG);
    expect(a.outcome).toBe('PHOTO_RECEIVED');
    expect(await lastButtons(request, phone)).toEqual(['POD', 'Receipt', 'Other']);
    expect(tempFiles(driverId)).toHaveLength(1);
    const b = await say(request, phone, { button: 'POD' });
    expect(b).toMatchObject({ outcome: 'POD_UPLOADED', tripId: trip.id });
    // Same as the app's POD upload: a stored TRIP_POD file, the POD document, and the carrier is told.
    expect(podCount(trip.id)).toBe(1);
    const f = q(`return p.fileUpload.findFirst({where:{ownerType:'TRIP_POD',ownerId:'${trip.id}'}})`);
    expect(f).toMatchObject({ mimeType: 'image/png', size: PNG.length });
    expect(q(`return p.document.count({where:{tripId:'${trip.id}',kind:'POD'}})`)).toBe(1);
    const carrierId = q(`return (await p.trip.findUnique({where:{id:'${trip.id}'}})).carrierId`);
    expect(q(`return p.notification.count({where:{tripId:'${trip.id}',companyId:'${carrierId}',title:{contains:'POD uploaded'}}})`)).toBeGreaterThan(0);
    expect(tempFiles(driverId)).toHaveLength(0);
    expect((await texts(request, phone)).pop()).toMatch(/POD/);
  });

  test('pod before delivery relays the refusal and stores nothing', async ({ request }) => {
    const { trip, phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    expect(tempFiles(driverId)).toHaveLength(1);
    const ev = await say(request, phone, { button: 'POD' });
    expect(ev.outcome).toBe('WRONG_STATE');
    expect((await texts(request, phone)).pop()).toBe('A POD can be uploaded once the shipment is delivered.');
    expect(podCount(trip.id)).toBe(0);
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('receipt becomes an expense', async ({ request }) => {
    const { trip, phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    expect((await say(request, phone, { button: 'Receipt' })).outcome).toBe('ASK_EXPENSE_TYPE');
    expect(await lastList(request, phone)).toEqual(['Diesel', 'Toll', 'Food', 'Other']);
    expect((await say(request, phone, { list: 'Toll' })).outcome).toBe('ASK_EXPENSE_AMOUNT');
    const ev = await say(request, phone, { text: '850' });
    expect(ev).toMatchObject({ outcome: 'EXPENSE_ADDED', tripId: trip.id });
    const rows = expenses(trip.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'TOLL', status: 'PENDING', source: 'DRIVER' });
    expect(Number(rows[0].amount)).toBe(850);
    expect(rows[0].receiptFileId).toBeTruthy();
    expect(tempFiles(driverId)).toHaveLength(0);
    const sent = (await texts(request, phone)).pop()!;
    expect(sent).toContain('850');
    expect(sent.length).toBeLessThanOrEqual(300);
  });

  test('bad amount reprompts', async ({ request }) => {
    const { trip, phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    await say(request, phone, { button: 'Receipt' });
    await say(request, phone, { list: 'Diesel' });
    for (const bad of ['eight fifty', '0', '100001', '12.345']) {
      expect((await say(request, phone, { text: bad })).outcome).toBe('BAD_AMOUNT');
      expect((await texts(request, phone)).pop()).toBe('Type the amount in rupees, like 850.');
    }
    expect(expenses(trip.id)).toHaveLength(0);
    // Still waiting: a good amount now files it, with the "Rs." form accepted.
    expect((await say(request, phone, { text: 'Rs. 1200.50' })).outcome).toBe('EXPENSE_ADDED');
    expect(Number(expenses(trip.id)[0].amount)).toBe(1200.5);
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('other is not stored', async ({ request }) => {
    const { trip, phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    const ev = await say(request, phone, { button: 'Other' });
    expect(ev.outcome).toBe('PHOTO_OTHER');
    expect((await texts(request, phone)).pop()).toBe('Send this in the app or to your carrier.');
    expect(podCount(trip.id)).toBe(0);
    expect(expenses(trip.id)).toHaveLength(0);
    expect(tempFiles(driverId)).toHaveLength(0);
    expect(q(`return (await p.whatsAppSession.findUnique({where:{driverId:'${driverId}'}})).pending`)).toBeNull();
  });

  test('typing the kind does not file anything', async ({ request }) => {
    const { trip, phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    await say(request, phone, { text: 'POD' });
    expect(podCount(trip.id)).toBe(0);
    expect(tempFiles(driverId)).toHaveLength(1);
    await say(request, phone, { button: 'Other' });
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('a second photo replaces the first; an unclaimed file is deleted when the prompt lapses', async ({ request }) => {
    const { phone, driverId } = await open(request);
    await sendsFile(request, phone, PNG);
    await sendsFile(request, phone, PNG);
    expect(tempFiles(driverId)).toHaveLength(1);
    db(`const s=await p.whatsAppSession.findUnique({where:{driverId:'${driverId}'}});await p.whatsAppSession.update({where:{driverId:'${driverId}'},data:{pending:{...s.pending,until:new Date(Date.now()-1000).toISOString()}}})`);
    await say(request, phone, { text: 'hi' });
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('wrong type refused', async ({ request }) => {
    const { phone, driverId } = await open(request);
    // Wati says image/png; the bytes are text: the bytes decide.
    const ev = await sendsFile(request, phone, Buffer.from('this is not a picture at all'), 'image/png', 'document');
    expect(ev.outcome).toBe('MEDIA_BAD_TYPE');
    expect((await texts(request, phone)).pop()).toBe('Send a photo or a PDF.');
    expect(tempFiles(driverId)).toHaveLength(0);
    expect(q(`return (await p.whatsAppSession.findUnique({where:{driverId:'${driverId}'}})).pending`)).toBeNull();
  });

  test('too large refused', async ({ request }) => {
    const { phone, driverId } = await open(request);
    const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
    const ev = await sendsFile(request, phone, big);
    expect(ev.outcome).toBe('MEDIA_TOO_LARGE');
    expect((await texts(request, phone)).pop()).toBe('That file is over 5 MB. Send a smaller photo.');
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('a file Wati does not have is a fetch failure', async ({ request }) => {
    const { phone } = await open(request);
    const ev = await say(request, phone, { type: 'image', text: '' });
    expect(ev.outcome).toBe('MEDIA_FETCH_FAILED');
    expect((await texts(request, phone)).pop()).toBe("Couldn't get that file. Send it again.");
  });

  test('a body that stalls past 8 s is a timeout and is retried like any GET', async ({ request }) => {
    test.setTimeout(90_000);
    const { phone } = await open(request);
    const id = `wamid.${randomUUID()}`;
    await mockNext(request, { path: `${FILE}${id}`, status: 200, bodyDelayMs: 10_000, times: 3 });
    const ev = await settled(await driverSays(request, phone, { type: 'image', id, text: '' }), 60_000);
    expect(ev.outcome).toBe('MEDIA_FETCH_FAILED');
    const gets = (await mockRequests(request)).filter((r) => r.method === 'GET' && r.path === `${FILE}${id}`);
    expect(gets).toHaveLength(3);
  });

  /** On the road: reached pickup and loaded, so Delay and Breakdown are open. */
  async function onRoad(request: APIRequestContext) {
    const o = await open(request);
    await say(request, o.phone, { button: 'Reached pickup' });
    await say(request, o.phone, { button: 'Loaded' });
    return o;
  }
  const exceptions = (tripId: string) => q(`return p.tripException.findMany({where:{tripId:'${tripId}'}})`) as { kind: string; description: string }[];

  test('a photo sent as the answer to "What happened?" still files the problem', async ({ request }) => {
    const { trip, phone, driverId } = await onRoad(request);
    expect((await say(request, phone, { button: 'Delay' })).outcome).toBe('ASK_PROBLEM');
    expect((await sendsFile(request, phone, PNG)).outcome).toBe('PHOTO_RECEIVED');
    expect(exceptions(trip.id).map((e) => [e.kind, e.description])).toEqual([['DELAY', 'Reported on WhatsApp (photo sent)']]);
    expect((await texts(request, phone)).some((t) => /delay reported/.test(t))).toBe(true);
    expect(await lastButtons(request, phone)).toEqual(['POD', 'Receipt', 'Other']);
    expect(tempFiles(driverId)).toHaveLength(1);
  });

  test('a delay prompt after a kept photo deletes the photo', async ({ request }) => {
    const { phone, driverId } = await onRoad(request);
    await sendsFile(request, phone, PNG);
    expect(tempFiles(driverId)).toHaveLength(1);
    expect((await say(request, phone, { button: 'Delay' })).outcome).toBe('ASK_PROBLEM');
    expect(tempFiles(driverId)).toHaveLength(0);
  });

  test('two photos at once leave one file and one pending', async ({ request }) => {
    const { phone, driverId } = await open(request);
    const ids = [`wamid.${randomUUID()}`, `wamid.${randomUUID()}`];
    for (const id of ids) await mockStageFile(request, id, 'image/png', PNG.toString('base64'));
    const sent = await Promise.all(ids.map((id) => driverSays(request, phone, { type: 'image', id, text: '' })));
    for (const id of sent) await settled(id);
    expect(tempFiles(driverId)).toHaveLength(1);
    const pending = q(`return (await p.whatsAppSession.findUnique({where:{driverId:'${driverId}'}})).pending`);
    expect(pending.kind).toBe('AWAIT_PHOTO_KIND');
    expect(pending.fileKey).toBe(tempFiles(driverId)[0]);
    expect((await texts(request, phone)).filter((t) => t === 'Using your latest photo.')).toHaveLength(1);
  });

  test('other driver cannot attach to the trip', async ({ request }) => {
    const a = await delivered(request);
    const b = await open(request);
    const pick = await say(request, b.phone, { text: a.trip.number });
    expect(pick.outcome).toBe('NOT_ON_TRIP');
    // B's own trip is the only candidate for B's photo: it can never land on A's trip.
    await sendsFile(request, b.phone, PNG);
    await say(request, b.phone, { button: 'POD' });
    expect(podCount(a.trip.id)).toBe(0);
    expect(tempFiles(b.driverId)).toHaveLength(0);
  });
});
