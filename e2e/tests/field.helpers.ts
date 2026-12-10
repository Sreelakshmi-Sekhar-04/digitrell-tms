import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, loginUi, uniq } from './helpers';
import { bookPune, carrierAccepts, refs } from './trips.helpers';

// Driver app and consignee app: fresh drivers and consignees with their own logins, and trips addressed to them.

type Client = Awaited<ReturnType<typeof asUser>>;

const isoDay = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const rnd = (n: number) => String(Math.floor(Math.random() * 10 ** n)).padStart(n, '0');
export const FIELD_PASSWORD = 'Field@2026';
/** The seeded Pune → Hyderabad lane's truck type (20ft SXL was retired from the truck-type master). */
export const PUNE_TRUCK = '32ft SXL';

/** An API client for a bearer token (a portal user signed in through an invite). */
export function tokenClient(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    token,
    get: (path: string) => request.get(`${API_URL}${path}`, { headers }),
    post: (path: string, data?: unknown) => request.post(`${API_URL}${path}`, { headers, data }),
    patch: (path: string, data: unknown) => request.patch(`${API_URL}${path}`, { headers, data }),
    put: (path: string, data: unknown) => request.put(`${API_URL}${path}`, { headers, data }),
    /** multipart/form-data with an optional `photo` file. */
    form: (path: string, fields: Record<string, string>, photo?: { name: string; mimeType: string; buffer: Buffer }) =>
      request.post(`${API_URL}${path}`, { headers, multipart: photo ? { ...fields, photo } : fields }),
  };
}
export type FieldClient = ReturnType<typeof tokenClient>;

/** A tiny valid PNG for photo uploads. */
export const PNG = {
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
};

/** Accepts an invite link (`/invite/<token>`) with a password and returns the signed-in client. */
export async function acceptInvite(request: APIRequestContext, invitePath: string) {
  const token = invitePath.split('/').pop()!;
  const res = await request.post(`${API_URL}/invites/${token}`, { data: { password: FIELD_PASSWORD } });
  expect(res.status(), await res.text()).toBe(200);
  return tokenClient(request, (await res.json()).token as string);
}

/** A fresh Kaveri truck (an active truck type from the master). */
export async function freshTruck(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const types = (await (await vijay.get('/vehicle-types')).json()).truckTypes as { name: string; capacityMinKg: number | null; capacityMaxKg: number | null }[];
  const t = types.find((x) => x.name === '32ft SXL') ?? types[0];
  const capacityKg = t.capacityMaxKg ?? t.capacityMinKg ?? 9000;
  const res = await vijay.post('/carrier/trucks', {
    number: `TN${10 + Math.floor(Math.random() * 89)}DA${1000 + Math.floor(Math.random() * 8999)}`, truckType: t.name, ownership: 'OWN', capacityKg,
    rcExpiry: isoDay(900), insuranceExpiry: isoDay(300), permitExpiry: isoDay(300), fitnessExpiry: isoDay(300), pucExpiry: isoDay(100),
  });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).truck as { id: string; number: string };
}

/** A fresh Kaveri driver whose driver-app login the traffic manager enabled; the invite is accepted. */
export async function freshDriver(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const name = `App Driver ${rnd(4)}`;
  const dRes = await vijay.post('/carrier/drivers', { name, phone: `+9196${rnd(8)}`, licenceNumber: `TN09${rnd(11)}`, licenceClass: 'HGV', licenceExpiry: isoDay(700) });
  expect(dRes.status(), await dRes.text()).toBe(201);
  const driver = (await dRes.json()).driver as { id: string; name: string };
  const email = `driver.${uniq()}${rnd(3)}@kaveri.test`;
  const divya = await asUser(request, USERS.carrierTraffic);
  const lRes = await divya.post(`/carrier/drivers/${driver.id}/login`, { email });
  expect(lRes.status(), await lRes.text()).toBe(200);
  const invitePath = (await lRes.json()).invitePath as string;
  expect(invitePath).toMatch(/^\/invite\//);
  const app = await acceptInvite(request, invitePath);
  return { ...driver, email, app };
}

/** A fresh Sunrise consignee; with `login`, its consignee-app login is enabled and the invite accepted. */
export async function freshConsignee(request: APIRequestContext, opts: { login?: boolean; client?: Client } = {}) {
  const anita = opts.client ?? (await asUser(request, USERS.shipperHead));
  const tag = `${uniq()}${rnd(3)}`;
  const res = await anita.post('/consignees', { name: `Receiver ${tag}`, mobile: `9${rnd(9)}`, city: 'Hyderabad', line1: 'Medchal Road', deliveryNotes: 'Dock 3, 8am-6pm' });
  expect(res.status(), await res.text()).toBe(201);
  const consignee = (await res.json()).consignee as { id: string; code: string; name: string; mobile: string };
  if (!opts.login) return { ...consignee, app: null as FieldClient | null, email: null as string | null };
  const email = `stores.${tag}@receiver.test`;
  const lRes = await anita.post(`/consignees/${consignee.id}/login`, { email });
  expect(lRes.status(), await lRes.text()).toBe(200);
  const app = await acceptInvite(request, (await lRes.json()).invitePath as string);
  return { ...consignee, app: app as FieldClient | null, email: email as string | null };
}

/**
 * Pune → Hyderabad booked by Anita (optionally to a consignee), accepted by Kaveri, and assigned by the owner to
 * `driverId` on a fresh truck (the owner assigns, with an override reason in case a compliance check objects).
 * With `lr`, Kaveri also issues the LR: READY_FOR_PICKUP.
 */
export async function tripFor(request: APIRequestContext, driverId: string, opts: { consigneeId?: string; lr?: boolean } = {}) {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const trip = await bookPune(anita, r, { truckType: PUNE_TRUCK, ...(opts.consigneeId ? { consigneeId: opts.consigneeId } : {}) });
  expect((await carrierAccepts(request, trip.number, trip.offeredTo.id)).status()).toBe(200);
  const truck = await freshTruck(request);
  const vijay = await asUser(request, USERS.carrier);
  const a = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: truck.id, driverId, override: { reason: 'Driver app e2e: larger truck' } });
  expect(a.status(), await a.text()).toBe(200);
  if (opts.lr) {
    const lr = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(lr.status(), await lr.text()).toBe(200);
  }
  return { ...trip, truck };
}

/** The driver runs the trip from READY_FOR_PICKUP to DELIVERED through the driver app. */
export async function driveToDelivery(app: FieldClient, tripId: string) {
  expect((await app.post(`/driver/trips/${tripId}/acknowledge`)).status()).toBe(200);
  for (const step of ['REACHED_PICKUP', 'LOADING_STARTED', 'LOADING_DONE']) {
    const r = await app.post(`/driver/trips/${tripId}/steps`, { step });
    expect(r.status(), `${step}: ${await r.text()}`).toBe(200);
  }
  const dep = await app.post(`/driver/trips/${tripId}/steps`, { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() });
  expect(dep.status(), await dep.text()).toBe(200);
  expect((await app.post(`/driver/trips/${tripId}/steps`, { step: 'REACHED_DROP' })).status()).toBe(200);
  const del = await app.post(`/driver/trips/${tripId}/delivered`, { goodQty: 10, damagedQty: 0 });
  expect(del.status(), await del.text()).toBe(200);
}

/**
 * Signs in through the login page. On a cold dev server the first click can land before the page is interactive
 * and be lost, so it clicks again until the page leaves /login (signing in twice is harmless).
 */
export async function signIn(page: Page, user: { email: string; password: string }) {
  await loginUi(page, user);
  await expect(async () => {
    if (new URL(page.url()).pathname === '/login') await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10_000 });
  }).toPass({ timeout: 120_000 });
}
