import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, apiLogin, asUser } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { deliveryCode, freshFleet } from './lr.helpers';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const PASSWORD = 'Driver@1234';

/** Multipart POST as a signed-in user (the asUser client sends JSON only). */
export async function upload(request: APIRequestContext, token: string, path: string, multipart: Record<string, unknown>) {
  return request.post(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` }, multipart: multipart as never });
}

/** A fresh Kaveri driver with a phone login (invited, password set). */
export async function driverLogin(request: APIRequestContext) {
  const f = await freshFleet(request);
  const vijay = await asUser(request, USERS.carrier);
  const inv = await vijay.post(`/carrier/drivers/${f.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: PASSWORD } })).status()).toBe(200);
  const login = await request.post(`${API_URL}/auth/login`, { data: { phone, password: PASSWORD } });
  expect(login.status(), await login.text()).toBe(200);
  return { ...f, phone: phone as string, token: (await login.json()).token as string };
}

/** A trip assigned to this driver, LR issued; with `to: 'delivered'` also on the road and delivered by the carrier. */
export async function driverTrip(request: APIRequestContext, d: Awaited<ReturnType<typeof driverLogin>>, to: 'lr' | 'delivered') {
  const anita = await shipperHead(request);
  await setPolicy(anita);
  const trip = await awardedTrip(request, anita, await refs(anita), { pune: true });
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.driver.id })).status()).toBe(200);
  const lr = await vijay.post(`/carrier/loads/${trip.id}/lr`, { ewayBill: '123456789012' });
  expect(lr.status(), await lr.text()).toBe(200);
  const lrNumber = (await lr.json()).lrNumber as string;
  if (to === 'delivered') {
    const divya = await asUser(request, USERS.carrierTraffic);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_PICKUP' })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'LOADED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
    expect((await divya.post(`/carrier/loads/${trip.id}/events`, { type: 'REACHED_DROP' })).status()).toBe(200);
    const otp = await deliveryCode(request, trip.id);
    const del = await divya.post(`/carrier/loads/${trip.id}/delivered`, { goodQty: 10, damagedQty: 0, otp });
    expect(del.status(), await del.text()).toBe(200);
  }
  return { ...trip, lrNumber };
}

/** A delivered trip with a real POD photo and the carrier's invoice (by the carrier's own users). */
export async function documentedTrip(request: APIRequestContext) {
  const d = await driverLogin(request);
  const trip = await driverTrip(request, d, 'delivered');
  const pod = await upload(request, await apiLogin(request, USERS.carrierTraffic), `/carrier/loads/${trip.id}/pod`, { lrNumber: trip.lrNumber, photo: { name: 'pod.png', mimeType: 'image/png', buffer: PNG } });
  expect(pod.status(), await pod.text()).toBe(200);
  const inv = await (await asUser(request, USERS.carrier)).post(`/carrier/loads/${trip.id}/invoice`, {});
  expect(inv.status(), await inv.text()).toBe(200);
  return { ...trip, driver: d };
}
