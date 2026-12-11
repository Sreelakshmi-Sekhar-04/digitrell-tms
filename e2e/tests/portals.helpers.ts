import { expect, type APIRequestContext } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, uniq, PNG, formOf, type FormFile } from './helpers';
export { PNG };
import { awardedTrip, refs } from './trips.helpers';
import { freshFleet } from './lr.helpers';

type Client = Awaited<ReturnType<typeof asUser>>;

/** Seeded portal logins (backend/prisma/seed.ts). */
export const PORTAL = {
  ramesh: { email: 'ramesh.driver@kaveri.test', password: 'Driver@123', name: 'Ramesh K' },
  harish: { email: 'harish.driver@northstar.test', password: 'Driver@123', name: 'Harish B' },
  freshmart: { email: 'receiving@freshmart.test', password: 'Consignee@123', name: 'Sravani K' },
  metro: { email: 'stores@metrowholesale.test', password: 'Consignee@123', name: 'Prakash Rao' },
  cbe: { email: 'depot@cbepaints.test', password: 'Consignee@123', name: 'Senthil' },
};

/** Signs in with a token and returns a client plus multipart upload. */
export async function clientFor(request: APIRequestContext, token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  return {
    token,
    get: (path: string) => request.get(`${API_URL}${path}`, { headers }),
    post: (path: string, data?: unknown) => request.post(`${API_URL}${path}`, { headers, data }),
    put: (path: string, data?: unknown) => request.put(`${API_URL}${path}`, { headers, data }),
    patch: (path: string, data?: unknown) => request.patch(`${API_URL}${path}`, { headers, data }),
    delete: (path: string) => request.delete(`${API_URL}${path}`, { headers }),
    /** Several files (same field name allowed) as one multipart form. */
    form: (path: string, fields: Record<string, string> = {}, files: FormFile[] = []) =>
      request.post(`${API_URL}${path}`, { headers, multipart: formOf(fields, files) }),
    multipart: (path: string, fields: Record<string, string>, file?: { field: string; name?: string }) =>
      request.post(`${API_URL}${path}`, {
        headers,
        multipart: {
          ...fields,
          ...(file ? { [file.field]: { name: file.name ?? 'photo.png', mimeType: 'image/png', buffer: PNG } } : {}),
        },
      }),
  };
}

export async function loginToken(request: APIRequestContext, user: { email: string; password: string }) {
  const res = await request.post(`${API_URL}/auth/login`, { data: user });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()).token as string;
}

export const portalClient = async (request: APIRequestContext, user: { email: string; password: string }) =>
  clientFor(request, await loginToken(request, user));

/** Accepts an invite link and returns a signed-in client. */
export async function acceptInvite(request: APIRequestContext, invitePath: string, password = 'Welcome123') {
  const token = invitePath.split('/').pop()!;
  const res = await request.post(`${API_URL}/invites/${token}`, { data: { password } });
  expect(res.status(), await res.text()).toBe(200);
  return clientFor(request, (await res.json()).token);
}

/** The seeded consignee id by name, as Anita (Sunrise Foods) sees it. */
export async function consigneeId(anita: Client, name: string) {
  const list = (await (await anita.get(`/consignees?q=${encodeURIComponent(name)}`)).json()).consignees as { id: string; name: string }[];
  return list.find((c) => c.name === name)!.id;
}

/** A fresh Kaveri driver with a driver-app login (granted by Vijay, invite accepted). */
export async function driverWithApp(request: APIRequestContext) {
  const f = await freshFleet(request);
  const vijay = await asUser(request, USERS.carrier);
  const email = `drv.${uniq()}@kaveri.test`;
  const res = await vijay.post(`/carrier/drivers/${f.driver.id}/access`, { email });
  expect(res.status(), await res.text()).toBe(200);
  const access = (await res.json()).access;
  expect(access.status).toBe('INVITED');
  const app = await acceptInvite(request, access.invitePath);
  return { truck: f.truck, record: f.driver, email, app };
}

/**
 * Pune → Hyderabad shipment for a Sunrise consignee (FreshMart by default), awarded to Kaveri, a fresh truck and
 * app driver assigned and (unless lr: false) the LR issued: READY_FOR_PICKUP.
 */
export async function portalTrip(request: APIRequestContext, opts: { lr?: boolean; consignee?: string } = {}) {
  const anita = await asUser(request, USERS.shipperHead);
  const r = await refs(anita);
  const cid = await consigneeId(anita, opts.consignee ?? 'FreshMart Retail Pvt Ltd');
  const trip = await awardedTrip(request, anita, r, { pune: true });
  const set = await anita.put(`/trips/${trip.id}/consignee`, { consigneeId: cid });
  expect(set.status(), await set.text()).toBe(200);
  const d = await driverWithApp(request);
  const vijay = await asUser(request, USERS.carrier);
  const a = await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: d.truck.id, driverId: d.record.id });
  expect(a.status(), await a.text()).toBe(200);
  let lrNumber: string | null = null;
  if (opts.lr !== false) {
    const lr = await vijay.post(`/carrier/loads/${trip.id}/lr`, {});
    expect(lr.status(), await lr.text()).toBe(200);
    lrNumber = (await lr.json()).lrNumber;
  }
  return { trip, driver: d, anita, vijay, consigneeId: cid, lrNumber };
}

/** Runs the driver's steps up to "Arrived at delivery". */
export async function driveToDrop(driver: Awaited<ReturnType<typeof clientFor>>, tripId: string) {
  for (const body of [
    { step: 'ARRIVED_PICKUP' },
    { step: 'LOADING_STARTED' },
    { step: 'LOADING_COMPLETED' },
    { step: 'DEPARTED', eta: new Date(Date.now() + 86400_000).toISOString() },
    { step: 'ARRIVED_DROP' },
  ]) {
    const res = await driver.post(`/driver/trips/${tripId}/steps`, body);
    expect(res.status(), `${body.step}: ${await res.text()}`).toBe(200);
  }
}

/** Fields that must never reach a driver or consignee. */
export const CONFIDENTIAL = ['awardedAmount', 'budget', '"amount"', '"rate"', 'freight', 'invoice', 'quotes', 'internalNote', 'claims', 'advances'];
export const expectNoConfidential = (json: unknown) => {
  const s = JSON.stringify(json);
  for (const k of CONFIDENTIAL) expect(s, `response leaks ${k}`).not.toContain(k);
};
