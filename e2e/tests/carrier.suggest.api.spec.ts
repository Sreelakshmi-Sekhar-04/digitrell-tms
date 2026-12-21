import { expect, test, type APIRequestContext } from '@playwright/test';
import { USERS, asUser, uniq } from './helpers';
import { bookPune, refs, shipperHead, carrierAccepts } from './trips.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validDocs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
const truckNo = () => `TN${String(10 + Math.floor(Math.random() * 89))}SG${String(1000 + Math.floor(Math.random() * 8999))}`;
const mobile = () => `+9194${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const licence = () => `TN09${2010 + Math.floor(Math.random() * 10)}${String(1 + Math.floor(Math.random() * 9e6)).padStart(7, '0')}`;

async function truck(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/trucks', { number: truckNo(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...validDocs, ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).truck as { id: string; number: string };
}
async function driver(c: Client, over: Record<string, unknown> = {}) {
  const res = await c.post('/carrier/drivers', { name: `Sug Driver ${uniq()}`, phone: mobile(), licenceNumber: licence(), licenceClass: 'HGV', licenceExpiry: day(700), ...over });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).driver as { id: string; name: string };
}
/** A Pune → Hyderabad load won by Kaveri at the given weight (tonnes); every test uses its own weight so its truck is the smallest that fits. */
async function won(request: APIRequestContext, weightTonnes: number) {
  const anita = await shipperHead(request);
  const trip = await bookPune(anita, await refs(anita), { weightTonnes });
  expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
  return trip as { id: string; number: string };
}
const assignment = async (c: Client, id: string) => (await (await c.get(`/carrier/loads/${id}`)).json()).load.execution.assignment;

test.describe('Carrier assign: suggested truck and driver', () => {
  test('truck of the load type, smallest that fits; the truck usual driver; other types and tight capacity skipped', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const usual = await driver(vijay);
    const t = await truck(vijay, { capacityKg: 8800, usualDriverId: usual.id });
    await truck(vijay, { truckType: '32ft MXL', capacityKg: 8000 }); // smaller but the wrong type
    await truck(vijay, { capacityKg: 8700 }); // right type but too small for 8.8 t
    const trip = await won(request, 8.8);
    const a = await assignment(vijay, trip.id);
    expect(a.suggested).toMatchObject({ truckId: t.id, driverId: usual.id });
    expect(a.suggested.reason).toContain(usual.name);
    expect(a.suggested.reason).toMatch(/usual driver/);
    expect(a.noSuggestionReason).toBeNull();
  });

  test('a driver whose licence is too low is skipped: another free driver is suggested', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const lgv = await driver(vijay, { licenceClass: 'LGV' });
    const t = await truck(vijay, { capacityKg: 8600, usualDriverId: lgv.id });
    const trip = await won(request, 8.5);
    const a = await assignment(vijay, trip.id);
    expect(a.suggested.truckId).toBe(t.id);
    expect(a.suggested.driverId).not.toBe(lgv.id);
    const d = a.drivers.find((x: { id: string }) => x.id === a.suggested.driverId);
    expect(d).toMatchObject({ status: 'FREE' });
    expect(['MGV', 'HGV', 'EHV']).toContain(d.licenceClass);
  });

  test('a truck already on another load is skipped', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const d = await driver(vijay);
    const t = await truck(vijay, { capacityKg: 8400, usualDriverId: d.id });
    const first = await won(request, 8.3);
    expect((await assignment(vijay, first.id)).suggested.truckId).toBe(t.id);
    expect((await vijay.post(`/carrier/loads/${first.id}/assign`, { truckId: t.id, driverId: d.id })).status()).toBe(200);
    const second = await won(request, 8.3);
    const a = await assignment(vijay, second.id);
    expect(a.trucks.find((x: { id: string }) => x.id === t.id).status).toBe('ON_TRIP');
    expect(a.suggested?.truckId).not.toBe(t.id);
    expect(a.suggested?.driverId).not.toBe(d.id); // the usual driver is busy too
  });

  test('nothing free and compliant: null with a reason', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    const trip = await won(request, 60); // heavier than any of Kaveri can carry
    const a = await assignment(vijay, trip.id);
    expect(a.suggested).toBeNull();
    expect(a.noSuggestionReason).toMatch(/No free 32ft SXL truck can carry 60 t/);
  });
});
