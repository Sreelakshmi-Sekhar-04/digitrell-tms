import path from 'path';
import { type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../test-env';
import { USERS, asUser, expect } from './helpers';
import { awardedTrip, refs, setPolicy, shipperHead } from './trips.helpers';
import { freshFleet } from './lr.helpers';
import { db } from './driver.notify.helpers';

const PASSWORD = 'Driver@1234';
const SHOTS = process.env.DRIVER_SHOTS;

export const chatShot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};
export const noSideScroll = async (page: Page) => {
  const w = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
  expect(w.s, `page is ${w.s}px wide in a ${w.c}px window`).toBeLessThanOrEqual(w.c);
};

export const row = (page: Page, key: string) => page.locator(`[data-testid="driver-chat-row"][data-chat="${key}"]`);
export const openRow = (page: Page, key: string) => row(page, key).getByRole('button').click();

export async function say(page: Page, text: string) {
  await page.getByTestId('assistant-input').fill(text);
  await page.getByTestId('assistant-input').press('Enter');
}

/** A signed-in-ready driver with two active trips: `a` has its LR (current), `b` is assigned (upcoming). */
export async function twoTrips(request: APIRequestContext) {
  const vijay = await asUser(request, USERS.carrier);
  const anita = await shipperHead(request);
  await setPolicy(anita);
  const r = await refs(anita);
  const me = await freshFleet(request);
  const inv = await vijay.post(`/carrier/drivers/${me.driver.id}/invite`);
  expect(inv.status(), await inv.text()).toBe(201);
  const { invitePath, phone } = await inv.json();
  expect((await request.post(`${API_URL}/invites/${invitePath.split('/').pop()}`, { data: { password: PASSWORD } })).status()).toBe(200);
  const make = async (fleet: Awaited<ReturnType<typeof freshFleet>>) => {
    const t = await awardedTrip(request, anita, r, { pune: true });
    const res = await vijay.post(`/carrier/loads/${t.id}/assign`, { truckId: fleet.truck.id, driverId: fleet.driver.id });
    expect(res.status(), await res.text()).toBe(200);
    return t;
  };
  const a = await make(me);
  expect((await vijay.post(`/carrier/loads/${a.id}/lr`, { ewayBill: '123456789012' })).status()).toBe(200);
  // The second load starts with its own driver and is then handed to this one (one driver cannot be assigned twice a day).
  const other = await freshFleet(request);
  const b = await make(other);
  db(`await p.trip.update({where:{id:'${b.id}'},data:{driverId:'${me.driver.id}'}})`);
  return { a, b, phone: phone as string, driverId: me.driver.id, otherDriverId: other.driver.id, vijay };
}

export async function signInAndOpen(page: Page, phone: string) {
  await page.goto('/driver/login');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(phone);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/driver$/);
  await page.getByTestId('assistant-open').click();
}
