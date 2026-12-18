import { expect, test } from '@playwright/test';
import { USERS, asUser } from './helpers';
import { assignedTrip, readyTrip } from './lr.helpers';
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
