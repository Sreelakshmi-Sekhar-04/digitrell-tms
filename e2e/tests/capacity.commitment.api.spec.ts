import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { bookMode, carrierAccepts, ownLane, refs, reportAt, tomorrow } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;
type Commitment = {
  id: string;
  carrierId: string;
  status: string;
  tracking: { from: string; to: string; committed: number; allocated: number; remaining: number };
};
type ContractCarrier = { id: string; name: string; capacity: null | { remaining: number; committed: number; allocated: number; extra: boolean; full: boolean; period: string } };

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + 5.5 * 3600_000 + n * 86400_000).toISOString().slice(0, 10);

/** A weekly commitment of `max` trucks on the lane ownLane made, valid from today for two months. */
const commitment = (carrierId: string, destination: string, over: Record<string, unknown> = {}) => ({
  carrierId,
  origin: 'Madurai',
  destination,
  truckType: '19ft',
  unit: 'TRUCKS',
  period: 'WEEKLY',
  minQty: 0,
  maxQty: 1,
  validFrom: today(),
  validTo: inDays(60),
  allowExtra: false,
  ...over,
});

const listFor = async (client: Client, carrierId: string) =>
  (await (await client.get(`/capacity-commitments?carrierId=${carrierId}&date=${tomorrow()}`)).json()).commitments as Commitment[];

const laneInfo = async (client: Client, booking: { pickupAddressId: string; dropAddressId: string }, bodyType?: string) => {
  const q = new URLSearchParams({ pickupAddressId: booking.pickupAddressId, dropAddressId: booking.dropAddressId, truckType: '19ft', pickupDate: tomorrow() });
  if (bodyType) q.set('bodyType', bodyType);
  return (await (await client.get(`/bookings/lane-info?${q}`)).json()) as {
    contract: { carriers: ContractCarrier[]; full: { id: string; name: string }[] };
    noContractRate: boolean;
    noCapacity: boolean;
    message: string | null;
  };
};

const bookContract = (client: Client, r: Awaited<ReturnType<typeof refs>>, booking: Record<string, unknown>, carrierIds: string[]) =>
  bookMode(client, r, 'CONTRACT', { ...booking, carrierIds });

test.describe('Capacity commitments: master data', () => {
  test('the logistics head adds, edits and deletes a commitment; fields are checked; others can only read', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const karthik = await asUser(request, USERS.shipperExec);
    const meera = await asUser(request, USERS.otherShipper);
    const carrier = await asUser(request, USERS.carrier);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const city = own.lane.destination as string;

    const bad = await anita.post('/capacity-commitments', { carrierId: c0.id, origin: 'Madurai', destination: 'madurai', truckType: 'Spaceship', period: 'YEARLY', minQty: 5, maxQty: 2, validFrom: inDays(5), validTo: today() });
    expect(bad.status()).toBe(400);
    const { fields } = (await bad.json()).error;
    expect(Object.keys(fields).sort()).toEqual(['destination', 'maxQty', 'period', 'truckType', 'unit', 'validTo']);
    expect(fields.maxQty).toBe('The maximum must be at least the minimum.');

    // A carrier outside this shipper's list cannot be given a commitment.
    expect((await anita.post('/capacity-commitments', commitment('no-such-carrier', city))).status()).toBe(404);

    expect((await karthik.post('/capacity-commitments', commitment(c0.id, city))).status()).toBe(403);
    expect((await carrier.get('/capacity-commitments')).status()).toBe(403);

    const made = await anita.post('/capacity-commitments', commitment(c0.id, city, { minQty: 1, maxQty: 3 }));
    expect(made.status(), await made.text()).toBe(201);
    const c = (await made.json()).commitment;
    expect(c).toMatchObject({ carrierId: c0.id, origin: 'Madurai', truckType: '19ft', unit: 'TRUCKS', period: 'WEEKLY', minQty: 1, maxQty: 3, status: 'CURRENT', allowExtra: false });
    expect(c.tracking).toMatchObject({ committed: 3, allocated: 0, remaining: 3 });

    // Same carrier, lane, vehicle and period with overlapping dates is refused; a different period is fine.
    const dup = await anita.post('/capacity-commitments', commitment(c0.id, city, { validFrom: inDays(10), validTo: inDays(20) }));
    expect(dup.status()).toBe(409);
    expect((await dup.json()).error.fields.validFrom).toBeTruthy();
    const monthly = await anita.post('/capacity-commitments', commitment(c0.id, city, { period: 'MONTHLY', maxQty: 10 }));
    expect(monthly.status()).toBe(201);

    // Everyone in the company reads; another shipper sees none of it.
    expect((await listFor(karthik, c0.id)).map((x) => x.id).sort()).toEqual([c.id, (await monthly.json()).commitment.id].sort());
    expect((await (await meera.get('/capacity-commitments')).json()).commitments.map((x: Commitment) => x.carrierId)).not.toContain(c0.id);
    expect((await meera.put(`/capacity-commitments/${c.id}`, commitment(c0.id, city))).status()).toBe(404);

    const edited = await anita.put(`/capacity-commitments/${c.id}`, commitment(c0.id, city, { maxQty: 5, allowExtra: true }));
    expect(edited.status(), await edited.text()).toBe(200);
    expect((await edited.json()).commitment).toMatchObject({ maxQty: 5, allowExtra: true, tracking: { remaining: 5 } });

    expect((await karthik.delete(`/capacity-commitments/${c.id}`)).status()).toBe(403);
    expect((await anita.delete(`/capacity-commitments/${c.id}`)).status()).toBe(204);
    expect((await listFor(anita, c0.id)).map((x) => x.id)).not.toContain(c.id);
  });

  test('the period window: daily is the day, weekly is Monday to Sunday, monthly is the calendar month', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 1);
    const city = own.lane.destination as string;
    for (const period of ['DAILY', 'WEEKLY', 'MONTHLY']) {
      const res = await anita.post('/capacity-commitments', commitment(own.carriers[0].id, city, { period, validFrom: '2030-01-01', validTo: '2030-12-31' }));
      expect(res.status(), await res.text()).toBe(201);
    }
    const day = '2030-01-16'; // a Wednesday
    const rows = (await (await anita.get(`/capacity-commitments?carrierId=${own.carriers[0].id}&date=${day}`)).json()).commitments as (Commitment & { period: string })[];
    expect(rows.every((r) => r.status === 'NOT_STARTED')).toBe(true);
    const win = Object.fromEntries(rows.map((r) => [r.period, [r.tracking.from, r.tracking.to]]));
    expect(win).toEqual({ DAILY: [day, day], WEEKLY: ['2030-01-14', '2030-01-20'], MONTHLY: ['2030-01-01', '2030-01-31'] });
  });
});

test.describe('Capacity commitments: contract bookings', () => {
  test('allocation follows awards and cancellations; a full carrier is not offered; one without a commitment still is', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 2);
    const [c0, c1] = own.carriers;
    const city = own.lane.destination as string;
    expect((await anita.post('/capacity-commitments', commitment(c0.id, city))).status()).toBe(201);

    let info = await laneInfo(anita, own.booking);
    expect(info.contract.carriers.map((c) => c.id)).toEqual([c0.id, c1.id]);
    expect(info.contract.carriers[0].capacity).toMatchObject({ committed: 1, allocated: 0, remaining: 1, full: false, period: 'WEEKLY' });
    expect(info.contract.carriers[1].capacity).toBeNull(); // no commitment: offered as before

    // Two contract bookings offered to c0 while it has room; the first acceptance uses the room up.
    const t1 = await bookContract(anita, r, own.booking, [c0.id]);
    const t2 = await bookContract(anita, r, own.booking, [c0.id]);
    expect((await carrierAccepts(request, t1.number, c0.id)).status()).toBe(200);
    expect((await listFor(anita, c0.id))[0].tracking).toMatchObject({ allocated: 1, remaining: 0 });

    // The second acceptance would go past the commitment: refused, nothing awarded.
    const late = await carrierAccepts(request, t2.number, c0.id);
    expect(late.status()).toBe(409);
    expect((await late.json()).error.code).toBe('CAPACITY_FULL');
    expect((await (await anita.get(`/trips/${t2.id}`)).json()).trip.status).toBe('QUOTES_REQUESTED');

    // The booking form leaves c0 out and says why; c1 (no commitment) is still offered.
    info = await laneInfo(anita, own.booking);
    expect(info.contract.carriers.map((c) => c.id)).toEqual([c1.id]);
    expect(info.contract.full.map((c) => c.id)).toEqual([c0.id]);
    const refused = await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt(), sourcingMode: 'CONTRACT', carrierIds: [c0.id] });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).error.fields.carrierIds).toContain('capacity commitment');
    await bookContract(anita, r, own.booking, [c1.id]);

    // Cancelling the awarded shipment frees the room again.
    expect((await anita.post(`/trips/${t1.id}/cancel`, { reason: 'ORDER_CANCELLED', note: 'Buyer postponed' })).status()).toBe(200);
    expect((await listFor(anita, c0.id))[0].tracking).toMatchObject({ allocated: 0, remaining: 1 });
    info = await laneInfo(anita, own.booking);
    expect(info.contract.carriers.map((c) => c.id)).toContain(c0.id);
    expect(info.contract.full).toEqual([]);
  });

  test('allow additional capacity keeps a full carrier on offer; when every carrier is full the booking says so', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const city = own.lane.destination as string;
    const made = (await (await anita.post('/capacity-commitments', commitment(c0.id, city))).json()).commitment;
    const t1 = await bookContract(anita, r, own.booking, [c0.id]);
    expect((await carrierAccepts(request, t1.number, c0.id)).status()).toBe(200);

    let info = await laneInfo(anita, own.booking);
    expect(info).toMatchObject({ noCapacity: true, noContractRate: false, contract: { carriers: [] } });
    expect(info.message).toContain('capacity commitment');
    const none = await anita.post('/bookings', { ...own.booking, pickupDate: tomorrow(), reportingAt: reportAt(), sourcingMode: 'CONTRACT', carrierIds: [c0.id] });
    expect(none.status()).toBe(400);
    expect((await none.json()).error.code).toBe('NO_CAPACITY');
    // Broadcast is not limited by commitments.
    await bookMode(anita, r, 'BROADCAST', own.booking);

    expect((await anita.put(`/capacity-commitments/${made.id}`, commitment(c0.id, city, { allowExtra: true }))).status()).toBe(200);
    info = await laneInfo(anita, own.booking);
    expect(info.contract.carriers.map((c) => [c.id, c.capacity?.extra])).toEqual([[c0.id, true]]);
    const t2 = await bookContract(anita, r, own.booking, [c0.id]);
    expect((await carrierAccepts(request, t2.number, c0.id)).status()).toBe(200);
    expect((await listFor(anita, c0.id))[0].tracking).toMatchObject({ allocated: 2, remaining: 0 });
  });

  test('a commitment for one body type applies only to bookings of that body type; an expired one not at all', async ({ request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const own = await ownLane(anita, 1);
    const c0 = own.carriers[0];
    const city = own.lane.destination as string;
    const body = (await (await anita.get('/vehicle-types')).json()).bodyTypes[0].name as string;
    expect((await anita.post('/capacity-commitments', commitment(c0.id, city, { bodyType: body, maxQty: 4 }))).status()).toBe(201);
    expect((await laneInfo(anita, own.booking, body)).contract.carriers[0].capacity).toMatchObject({ committed: 4, remaining: 4 });
    expect((await laneInfo(anita, own.booking)).contract.carriers[0].capacity).toBeNull();

    const old = await ownLane(anita, 1);
    expect((await anita.post('/capacity-commitments', commitment(old.carriers[0].id, old.lane.destination, { validFrom: '2025-01-01', validTo: '2025-12-31' }))).status()).toBe(201);
    const rows = await listFor(anita, old.carriers[0].id);
    expect(rows[0].status).toBe('EXPIRED');
    expect((await laneInfo(anita, old.booking)).contract.carriers[0].capacity).toBeNull();
  });
});
