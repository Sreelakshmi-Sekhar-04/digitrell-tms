import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { JPG, PNG, WEBP, driverPhone, expireLinks, newLink, setDriverActive, slowCancel } from './driver-chat.helpers';
import { assignedTrip, deliveredByCarrier, freshFleet, loadedTrip, readyTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

const errCode = async (res: { json(): Promise<any> }) => (await res.json()).error.code;

test.describe('Driver chat: links a carrier can send and cancel', () => {
  test('creates a link once the LR is issued', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await readyTrip(request, anita, await refs(anita));
    const res = await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {});
    expect(res.status(), await res.text()).toBe(201);
    const body = await res.json();
    expect(body.path).toMatch(/^\/d\/[a-f0-9]{64}$/);
    expect(new Date(body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
    const status = await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json();
    expect(status).toMatchObject({ canSend: true, active: true });
    // A second link replaces the first: still one active.
    expect((await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {})).status()).toBe(201);
  });

  test('refuses a link before the LR', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const res = await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {});
    expect(res.status()).toBe(409);
    expect(await errCode(res)).toBe('WRONG_STATE');
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ canSend: false, active: false });
  });

  test('another carrier gets 404 and accounts role gets 403', async ({ request }) => {
    const anita = await shipperHead(request);
    const trip = await readyTrip(request, anita, await refs(anita));
    const other = await asUser(request, USERS.otherCarrier);
    expect((await other.post(`/carrier/loads/${trip.id}/driver-link`, {})).status()).toBe(404);
    const suresh = await asUser(request, USERS.carrierAccounts);
    expect((await suresh.post(`/carrier/loads/${trip.id}/driver-link`, {})).status()).toBe(403);
    expect((await suresh.get(`/carrier/loads/${trip.id}/driver-link`)).status()).toBe(200);
  });

  test('cancel', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await readyTrip(request, anita, await refs(anita));
    expect((await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {})).status()).toBe(201);
    expect((await vijay.delete(`/carrier/loads/${trip.id}/driver-link`)).status()).toBe(204);
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ active: false });
  });
});

const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
type Req = Parameters<typeof asUser>[0];
type Client = Awaited<ReturnType<typeof asUser>>;
const shipperTrip = async (c: Client, id: string) => (await (await c.get(`/trips/${id}`)).json()).trip;
const stepOf = async (d: ReturnType<typeof driverPhone>) => (await (await d.get()).json()).step;
const photo = { name: 'pod.png', mimeType: 'image/png', buffer: PNG };

/** A trip at a given stage, with the driver's phone open on a fresh link. */
async function openChat(request: Req, make: typeof readyTrip = readyTrip) {
  const anita = await shipperHead(request);
  const vijay = await asUser(request, USERS.carrier);
  const trip = await make(request, anita, await refs(anita));
  const token = await newLink(vijay, trip.id);
  return { anita, vijay, trip, token, phone: driverPhone(request, token) };
}

/** In transit and at the drop: the next step is the quantity. */
async function atDrop(request: Req) {
  const c = await openChat(request, loadedTrip);
  expect((await c.phone.post('/events', { type: 'REACHED_DROP' })).status()).toBe(200);
  return c;
}

async function expectEnded(res: { status(): number; json(): Promise<any> }) {
  expect(res.status()).toBe(410);
  expect(await errCode(res)).toBe('LINK_ENDED');
}

test.describe('Driver chat: the driver updates the trip', () => {
  test('driver completes the trip', async ({ request }) => {
    const { anita, vijay, trip, phone } = await openChat(request);
    const first = await (await phone.get()).json();
    expect(first).toMatchObject({
      step: 'REACHED_PICKUP', number: trip.number, language: 'en', driverName: trip.driver.name, carrierName: USERS.carrier.company,
      truckNumber: expect.any(String), pickup: { name: expect.any(String), line1: expect.any(String), city: 'Pune' }, drop: { city: 'Hyderabad' },
      needsEta: false, canShareLocation: false, canReportProblem: false, timeline: [],
    });
    const lr = await phone.get('/lr');
    expect(lr.status()).toBe(200);
    expect(await lr.text()).toContain(trip.lrNumber);

    const post = async (path: string, data: unknown) => {
      const res = await phone.post(path, data);
      expect(res.status(), await res.text()).toBe(200);
      return res.json();
    };
    expect(await post('/events', { type: 'REACHED_PICKUP' })).toMatchObject({ step: 'LOADED', needsEta: true });
    const noEta = await phone.post('/events', { type: 'LOADED' });
    expect(noEta.status()).toBe(400);
    expect((await noEta.json()).error.fields).toHaveProperty('eta');
    const eta = inDays(1);
    expect(await post('/events', { type: 'LOADED', eta })).toMatchObject({ step: 'REACHED_DROP', eta, needsEta: false, canShareLocation: true, canReportProblem: true });
    const shared = await post('/events', { type: 'LOCATION', location: 'Solapur' });
    expect(shared.step).toBe('REACHED_DROP');
    expect(shared.timeline.map((e: { type: string }) => e.type)).toEqual(['REACHED_PICKUP', 'LOADED', 'LOCATION']);
    expect(shared.timeline[2]).toEqual({ type: 'LOCATION', at: expect.any(String), location: 'Solapur' });
    expect((await phone.post('/delivered', { goodQty: 220, damagedQty: 0 })).status()).toBe(409); // before Reached drop
    expect((await post('/events', { type: 'REACHED_DROP' })).step).toBe('DELIVERED');
    expect(await post('/delivered', { goodQty: 218, damagedQty: 2, remarks: 'Two wet' })).toMatchObject({ step: 'POD', canShareLocation: false, canReportProblem: false });
    expect(await shipperTrip(anita, trip.id)).toMatchObject({ status: 'DELIVERED', delivery: { goodQty: 218, damagedQty: 2, remarks: 'Two wet' } });

    const pod = await phone.pod(photo, { remarks: 'Signed' });
    expect(pod.status(), await pod.text()).toBe(200);
    const done = {
      step: 'DONE', number: trip.number, language: 'en', driverName: null, carrierName: null, truckNumber: null, pickup: null, drop: null,
      material: null, eta: null, needsEta: false, canShareLocation: false, canReportProblem: false, timeline: [],
    };
    expect(await pod.json()).toEqual(done);
    expect(await (await phone.get()).json()).toEqual(done);
    // Finished: nothing else answers.
    await expectEnded(await phone.get('/lr'));
    await expectEnded(await phone.post('/events', { type: 'LOCATION', location: 'Pune' }));
    await expectEnded(await phone.post('/delivered', { goodQty: 1, damagedQty: 0 }));
    await expectEnded(await phone.post('/problems', { kind: 'DELAY', description: 'x' }));
    await expectEnded(await phone.pod(photo));
    expect((await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).lastOpenedAt).not.toBeNull();
  });

  test('no money in the view', async ({ request }) => {
    const { phone } = await openChat(request, loadedTrip);
    const res = await phone.get();
    expect(res.headers()['cache-control']).toContain('no-store');
    const view = await res.json();
    expect(JSON.stringify(view)).not.toMatch(/budget|awardedAmount|quote|invoice|margin|advance/i);
    expect(Object.keys(view).sort()).toEqual([
      'canReportProblem', 'canShareLocation', 'carrierName', 'driverName', 'drop', 'eta', 'language', 'material', 'needsEta', 'number', 'pickup',
      'step', 'timeline', 'truckNumber',
    ]);
    expect(Object.keys(view.pickup).sort()).toEqual(['city', 'contactName', 'contactPhone', 'line1', 'name']);
  });

  test('repeated tap', async ({ request }) => {
    const { anita, trip, phone } = await openChat(request);
    // A double tap: both requests arrive together, one is recorded.
    const both = await Promise.all([phone.post('/events', { type: 'REACHED_PICKUP' }), phone.post('/events', { type: 'REACHED_PICKUP' })]);
    expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
    const again = await phone.post('/events', { type: 'REACHED_PICKUP' });
    expect(again.status()).toBe(409);
    expect(await errCode(again)).toBe('ALREADY_RECORDED');
    expect(await stepOf(phone)).toBe('LOADED');
    const rows = (await shipperTrip(anita, trip.id)).activity.filter((a: { action: string }) => a.action === 'TRACK_REACHED_PICKUP');
    expect(rows).toHaveLength(1);
  });

  test('carrier enters the quantity', async ({ request }) => {
    const { anita, vijay, trip, phone } = await atDrop(request);
    expect((await vijay.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: 220, damagedQty: 0 })).status()).toBe(200);
    expect(await stepOf(phone)).toBe('POD');
    expect((await phone.post('/delivered', { goodQty: 1, damagedQty: 1 })).status()).toBe(409);
    expect((await shipperTrip(anita, trip.id)).delivery.goodQty).toBe(220);
  });

  test('both at once', async ({ request }) => {
    const { anita, vijay, trip, phone } = await atDrop(request);
    const res = await Promise.all([
      phone.post('/delivered', { goodQty: 219, damagedQty: 1 }),
      vijay.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: 220, damagedQty: 0 }),
    ]);
    expect(res.map((r) => r.status()).sort()).toEqual([200, 409]);
    expect(await errCode(res.find((r) => r.status() === 409)!)).toBe('WRONG_STATE');
    const t = await shipperTrip(anita, trip.id);
    expect(t.delivery.goodQty).toBe(res[0].status() === 200 ? 219 : 220);
    expect(t.activity.filter((a: { action: string }) => a.action === 'DELIVERED')).toHaveLength(1);
  });

  test('bad POD', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request, deliveredByCarrier);
    const text = await phone.pod({ name: 'pod.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a photo') });
    expect(text.status()).toBe(400);
    expect(await errCode(text)).toBe('FILE_TYPE');
    const big = await phone.pod({ name: 'pod.png', mimeType: 'image/png', buffer: Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]) });
    expect(big.status()).toBe(400);
    expect(await errCode(big)).toBe('FILE_TOO_LARGE');
    expect((await phone.pod()).status()).toBe(400);
    expect(await stepOf(phone)).toBe('POD');
    expect((await vijay.get(`/carrier/loads/${trip.id}/pod/photo`)).status()).toBe(404);
  });

  test('the POD is stored by its bytes, never auto-accepted, and only once', async ({ request }) => {
    const { anita, vijay, trip, phone } = await openChat(request, deliveredByCarrier);
    // The right LR number and a link are sent too: neither is read.
    const send = () => phone.pod({ name: 'evil.html', mimeType: 'text/html', buffer: WEBP }, { lrNumber: trip.lrNumber, photoUrl: 'https://example.test/x.jpg' });
    const res = await Promise.all([send(), send()]);
    expect(res.filter((r) => r.status() === 200)).toHaveLength(1);
    expect([409, 410]).toContain(res.find((r) => r.status() !== 200)!.status());
    const t = await shipperTrip(anita, trip.id);
    expect(t.status).toBe('DELIVERED');
    expect(t.pod).toMatchObject({ photo: true, accepted: false });
    const pods = t.documents.filter((d: { kind: string }) => d.kind === 'POD');
    expect(pods).toHaveLength(1);
    expect(pods[0].fileUrl).not.toContain('example.test');
    const file = await vijay.get(`/carrier/loads/${trip.id}/pod/photo`);
    expect(file.headers()['content-type']).toBe('image/webp');
    expect(file.headers()['content-disposition']).not.toContain('evil');
  });

  test('a JPG from the phone camera', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request, deliveredByCarrier);
    const res = await phone.pod({ name: 'IMG_0042.JPG', mimeType: 'image/jpeg', buffer: JPG });
    expect(res.status(), await res.text()).toBe(200);
    expect((await res.json()).step).toBe('DONE');
    expect((await vijay.get(`/carrier/loads/${trip.id}/pod/photo`)).headers()['content-type']).toBe('image/jpeg');
  });

  test('unreadable uploads are refused with a 400', async ({ request }) => {
    const { phone } = await openChat(request, deliveredByCarrier);
    const part = '--b\r\nContent-Disposition: form-data; name="photo"; filename="p.png"\r\nContent-Type: image/png\r\n\r\n';
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f${i}`, 'x']));
    const bad = {
      'wrong file field': await phone.multipart({ picture: photo }),
      'two files': await phone.multipart({ photo, other: photo }),
      'no boundary': await phone.raw('multipart/form-data', 'x'),
      'not form-data': await phone.raw('multipart/mixed; boundary=b', `${part}x\r\n--b--\r\n`),
      'cut short': await phone.raw('multipart/form-data; boundary=b', `${part}half a pho`),
      'bad part header': await phone.raw('multipart/form-data; boundary=b', '--b\r\n\u0000bad\r\n\r\nx\r\n--b--\r\n'),
      'too many fields': await phone.multipart({ ...many, photo }),
      'huge text field': await phone.multipart({ remarks: 'x'.repeat(200_000), photo }),
    };
    for (const [name, res] of Object.entries(bad)) {
      expect(res.status(), `${name}: ${await res.text()}`).toBe(400);
      expect(await errCode(res), name).toBe('BAD_UPLOAD');
    }
    expect(await stepOf(phone)).toBe('POD');
  });

  test('problem', async ({ request }) => {
    const { anita, trip, phone } = await openChat(request, loadedTrip);
    const delay = await phone.post('/problems', { kind: 'DELAY', description: 'Traffic jam' });
    expect(delay.status(), await delay.text()).toBe(200);
    expect((await delay.json()).step).toBe('REACHED_DROP');
    expect((await shipperTrip(anita, trip.id)).status).toBe('IN_TRANSIT');
    const bad = await phone.post('/problems', { kind: 'NOPE' });
    expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(['description', 'kind']);
    // A fix with a cost for the shipper is not the driver's to send: it is dropped.
    const res = await phone.post('/problems', {
      kind: 'BREAKDOWN', description: 'Axle broken', proposal: { fix: 'REPAIR', label: 'Repair', payer: 'SHIPPER', extraCost: 5000 },
    });
    expect(res.status(), await res.text()).toBe(200);
    expect(await res.json()).toMatchObject({ step: 'WAIT', canShareLocation: false, canReportProblem: false });
    const t = await shipperTrip(anita, trip.id);
    expect(t).toMatchObject({ status: 'ON_HOLD', exception: { kind: 'BREAKDOWN', status: 'OPEN', proposal: null } });
  });

  test('history', async ({ request }) => {
    const { anita, trip, phone } = await openChat(request);
    expect((await phone.post('/events', { type: 'REACHED_PICKUP' })).status()).toBe(200);
    const row = (await shipperTrip(anita, trip.id)).activity.find((a: { action: string }) => a.action === 'TRACK_REACHED_PICKUP');
    expect(row.actor).toBe('Driver');
    const log = await (await anita.get('/activity?days=1')).json();
    const entry = log.entries.find((e: { action: string; tripId: string }) => e.action === 'TRACK_REACHED_PICKUP' && e.tripId === trip.id);
    expect(entry).toMatchObject({ who: 'Driver', isPerson: false });
  });

  test('60 requests a minute per link', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request);
    for (let i = 0; i < 60; i++) expect((await phone.get()).status()).toBe(200);
    const over = await phone.get();
    expect(over.status()).toBe(429);
    expect(await errCode(over)).toBe('TOO_MANY_REQUESTS');
    expect(await stepOf(driverPhone(request, await newLink(vijay, trip.id)))).toBe('REACHED_PICKUP'); // counted per link
  });
});

test.describe('Driver chat: a problem alerts the carrier', () => {
  type Bell = { unreadCount: number; notifications: { kind: string; tripId: string; title: string; body: string | null; read: boolean }[] };
  const bell = async (c: Client) => (await (await c.get('/notifications')).json()) as Bell;
  const alerts = async (c: Client, tripId: string) => (await bell(c)).notifications.filter((n) => n.kind === 'DRIVER_PROBLEM' && n.tripId === tripId);

  test("a driver's breakdown alerts the carrier", async ({ request }) => {
    const { anita, vijay, trip, phone } = await openChat(request, loadedTrip);
    const divya = await asUser(request, USERS.carrierTraffic);
    const other = await asUser(request, USERS.otherCarrier);
    const before = (await bell(vijay)).unreadCount;
    const res = await phone.post('/problems', { kind: 'BREAKDOWN', description: 'Axle broken' });
    expect(res.status(), await res.text()).toBe(200);
    const row = { kind: 'DRIVER_PROBLEM', tripId: trip.id, title: `Breakdown reported on ${trip.number}`, body: `${trip.driver.name}: Axle broken`, read: false };
    for (const c of [vijay, divya]) {
      const mine = await alerts(c, trip.id);
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject(row);
    }
    expect((await bell(vijay)).unreadCount).toBe(before + 1);
    expect(await alerts(anita, trip.id)).toEqual([]);
    expect(await alerts(other, trip.id)).toEqual([]);
  });

  test('each kind has its title', async ({ request }) => {
    const titles = { ACCIDENT: 'Accident', DELAY: 'Delay', OTHER: 'Problem' };
    for (const [kind, word] of Object.entries(titles)) {
      const { vijay, trip, phone } = await openChat(request, loadedTrip);
      expect((await phone.post('/problems', { kind, description: 'Help needed' })).status()).toBe(200);
      expect((await alerts(vijay, trip.id)).map((n) => n.title)).toEqual([`${word} reported on ${trip.number}`]);
    }
  });

  test('no false alerts', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request);
    expect((await phone.post('/problems', { kind: 'BREAKDOWN', description: 'Too early' })).status()).toBe(409); // not on the road yet
    expect((await phone.post('/problems', { kind: 'BREAKDOWN' })).status()).toBe(400);
    expect(await alerts(vijay, trip.id)).toEqual([]);
    const own = await loadedTrip(request, await shipperHead(request), await refs(await shipperHead(request)));
    expect((await vijay.post(`/carrier/loads/${own.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Entered by the carrier' })).status()).toBe(201);
    expect(await alerts(vijay, own.id)).toEqual([]);
  });
});

test.describe('Driver chat: the timeline lists the problems this driver reported', () => {
  const types = (v: { timeline: { type: string }[] }) => v.timeline.map((e) => e.type);

  test('a delay is listed in time order and the trip stays in transit', async ({ request }) => {
    const { anita, trip, phone } = await openChat(request, loadedTrip);
    const res = await phone.post('/problems', { kind: 'DELAY', description: 'Secret traffic words' });
    expect(res.status(), await res.text()).toBe(200);
    const view = await res.json();
    expect(types(view)).toEqual(['REACHED_PICKUP', 'LOADED', 'PROBLEM_DELAY']);
    expect(view.timeline[2]).toEqual({ type: 'PROBLEM_DELAY', at: expect.any(String), location: null });
    expect(JSON.stringify(view)).not.toContain('Secret traffic words');
    expect((await shipperTrip(anita, trip.id)).status).toBe('IN_TRANSIT');
    expect((await (await phone.get()).json()).step).toBe('REACHED_DROP');
  });

  test('a breakdown is listed after the steps before it, with the trip on hold', async ({ request }) => {
    const { phone } = await openChat(request, loadedTrip);
    expect((await phone.post('/events', { type: 'LOCATION', location: 'Solapur' })).status()).toBe(200);
    expect((await phone.post('/problems', { kind: 'BREAKDOWN', description: 'Axle broken' })).status()).toBe(200);
    const view = await (await phone.get()).json();
    expect(types(view)).toEqual(['REACHED_PICKUP', 'LOADED', 'LOCATION', 'PROBLEM_BREAKDOWN']);
    const times = view.timeline.map((e: { at: string }) => Date.parse(e.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  test('a problem the carrier entered does not appear', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request, loadedTrip);
    const res = await vijay.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'ACCIDENT', description: 'Carrier typed this' });
    expect(res.status(), await res.text()).toBe(201);
    const body = await (await phone.get()).json();
    expect(types(body)).toEqual(['REACHED_PICKUP', 'LOADED']);
    expect(JSON.stringify(body)).not.toContain('Carrier typed this');
  });
});

test.describe('Driver chat: driver and carrier at the same moment', () => {
  const RACES = 6;

  test('POD: exactly one is stored', async ({ request }) => {
    for (let i = 0; i < RACES; i++) {
      const { anita, vijay, trip, phone } = await openChat(request, deliveredByCarrier);
      const res = await Promise.all([phone.pod(photo), vijay.post(`/carrier/loads/${trip.id}/pod`, { lrNumber: 'NOT-THIS-LR' })]);
      const pods = (await shipperTrip(anita, trip.id)).documents.filter((d: { kind: string }) => d.kind === 'POD');
      expect(pods, `race ${i}: ${res.map((r) => r.status())}`).toHaveLength(1);
      expect(res.filter((r) => r.status() === 200)).toHaveLength(1);
    }
  });

  test('quantity against a breakdown: never both', async ({ request }) => {
    for (let i = 0; i < RACES; i++) {
      const { anita, vijay, trip, phone } = await atDrop(request);
      const res = await Promise.all([
        phone.post('/delivered', { goodQty: 220, damagedQty: 0 }),
        vijay.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Axle broken' }),
      ]);
      const t = await shipperTrip(anita, trip.id);
      const seen = `race ${i}: ${res.map((r) => r.status())} ${t.status}`;
      expect(res.filter((r) => r.ok()), seen).toHaveLength(1);
      expect(res.filter((r) => r.status() === 409), seen).toHaveLength(1);
      expect(t.status, seen).toBe(res[0].ok() ? 'DELIVERED' : 'ON_HOLD');
      expect(!!t.delivery, seen).toBe(res[0].ok());
    }
  });

  test('Loaded does not revive a trip that is being cancelled', async ({ request }) => {
    const { anita, trip, phone } = await openChat(request);
    expect((await phone.post('/events', { type: 'REACHED_PICKUP' })).status()).toBe(200);
    const cancel = await slowCancel(trip.id); // the cancel is written but not yet committed
    const loaded = await phone.post('/events', { type: 'LOADED', eta: inDays(1) });
    await cancel.done;
    expect((await shipperTrip(anita, trip.id)).status).toBe('CANCELLED');
    expect(loaded.status()).toBe(409);
  });
});

test.describe('Driver chat: ended links', () => {
  test('cancelled, replaced, made-up, malformed and missing', async ({ request }) => {
    const { vijay, trip, token, phone } = await openChat(request);
    const newer = driverPhone(request, await newLink(vijay, trip.id));
    await expectEnded(await phone.get()); // a newer link ends the earlier one
    await expectEnded(await phone.post('/events', { type: 'REACHED_PICKUP' }));
    expect(await stepOf(newer)).toBe('REACHED_PICKUP');
    expect((await vijay.delete(`/carrier/loads/${trip.id}/driver-link`)).status()).toBe(204);
    await expectEnded(await newer.get());
    await expectEnded(await driverPhone(request, 'a'.repeat(64)).get());
    await expectEnded(await driverPhone(request, 'nope').get());
    await expectEnded(await driverPhone(request, token.toUpperCase()).get());
    await expectEnded(await driverPhone(request).get());
    await expectEnded(await driverPhone(request).pod(photo));
  });

  test('two links made at once leave exactly one working', async ({ request }) => {
    const anita = await shipperHead(request);
    const vijay = await asUser(request, USERS.carrier);
    const trip = await readyTrip(request, anita, await refs(anita));
    const tokens = await Promise.all([1, 2, 3, 4].map(() => newLink(vijay, trip.id)));
    const statuses = await Promise.all(tokens.map(async (t) => (await driverPhone(request, t).get()).status()));
    expect(statuses.sort()).toEqual([200, 410, 410, 410]);
  });

  test('driver swap: the old link stops, the new driver gets their own', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request, loadedTrip);
    const { exceptionId } = await (await vijay.post(`/carrier/loads/${trip.id}/exceptions`, { kind: 'BREAKDOWN', description: 'Axle broken' })).json();
    const next = await freshFleet(request);
    const swap = { truckId: next.truck.id, driverId: next.driver.id };
    expect((await vijay.post(`/carrier/exceptions/${exceptionId}/proposal`, { fix: 'SWAP', label: 'Spare truck', payer: 'CARRIER', swap })).status()).toBe(200);
    expect((await vijay.post(`/carrier/exceptions/${exceptionId}/resolve`, {})).status()).toBe(200);
    await expectEnded(await phone.get());
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ canSend: true, active: false });
    const view = await (await driverPhone(request, await newLink(vijay, trip.id)).get()).json();
    expect(view).toMatchObject({ step: 'REACHED_DROP', driverName: next.driver.name });
  });

  test('cancelled trip', async ({ request }) => {
    const { anita, vijay, trip, phone } = await openChat(request);
    const res = await anita.post(`/trips/${trip.id}/cancel`, { reason: 'ORDER_CANCELLED' });
    expect(res.status(), await res.text()).toBe(200);
    await expectEnded(await phone.get());
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ canSend: false, active: false });
  });

  test('expired', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request);
    expireLinks(trip.id);
    await expectEnded(await phone.get());
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ canSend: true, active: false });
  });

  test('inactive driver', async ({ request }) => {
    const { vijay, trip, phone } = await openChat(request);
    setDriverActive(trip.driver.id, false);
    await expectEnded(await phone.get());
    expect(await (await vijay.get(`/carrier/loads/${trip.id}/driver-link`)).json()).toMatchObject({ canSend: false, active: false });
    const res = await vijay.post(`/carrier/loads/${trip.id}/driver-link`, {});
    expect(res.status()).toBe(409);
    expect(await errCode(res)).toBe('WRONG_STATE');
  });
});
