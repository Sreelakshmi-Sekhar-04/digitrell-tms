import path from 'path';
import type { APIRequestContext, Browser, Page } from '@playwright/test';
import { WEB_PORT } from '../test-env';
import { USERS, asUser, expect, loginUi } from './helpers';
import { assignedTrip } from './lr.helpers';
import { joinApp } from './driver.notify.helpers';
import { refs, shipperHead } from './trips.helpers';

const SHOTS = path.join(__dirname, '..', '..', 'docs', 'shipper', 'screenshots', 'delivery-time');
const REASON = 'Reported arrival is after the expected delivery time';

/** A driver reports a late arrival in the driver app; the shipper sees why the shipment is at risk, on it and in the list. */
export async function lateArrivalSeenByShipper(page: Page, browser: Browser, request: APIRequestContext, size: 'desktop' | 'phone') {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200);
  await joinApp(request, trip.driver.id);
  const load = async () => (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
  const phone = ((await (await vijay.get('/carrier/drivers')).json()).drivers as { id: string; phone: string }[]).find((d) => d.id === trip.driver.id)!.phone;
  const promised = (await load()).expectedDeliveryAt as string;

  // The driver on a phone of their own.
  const context = await browser.newContext({ baseURL: `http://localhost:${WEB_PORT}`, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const driver = await context.newPage();
  await driver.goto('/driver/login');
  await driver.getByRole('textbox', { name: 'Mobile number' }).fill(phone);
  await driver.getByRole('textbox', { name: 'Password', exact: true }).fill('Driver@1234');
  await driver.getByRole('button', { name: 'Sign in' }).click();
  await expect(driver).toHaveURL(/\/driver$/);
  await driver.goto(`/driver/trips/${trip.id}`);
  const step = (s: string) => driver.getByTestId(`step-${s}`).filter({ visible: true });
  await step('reachedPickup').click({ timeout: 60_000 });
  await step('loaded').click();
  await expect(step('reachedDrop')).toBeVisible();
  await step('problem').click();
  await driver.getByLabel('New arrival time at the drop').fill(new Date(Date.parse(promised) + 31.5 * 3600_000).toISOString().slice(0, 16));
  await driver.getByLabel(/^Reason/).fill('Heavy traffic near Solapur');
  await driver.getByLabel(/^Why is it late/).selectOption('TRAFFIC');
  await driver.getByRole('button', { name: 'Send report' }).click();
  await expect(driver.getByTestId('step-said').filter({ visible: true })).toContainText('Delay reported');
  await context.close();

  await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
  await expect(page.getByTestId('risk-reason')).toHaveText(REASON);
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.screenshot({ path: path.join(SHOTS, `at-risk-shipment-${size}.png`) });
  await page.goto(`/shipments?q=${trip.number}`);
  const row = page.getByRole('row', { name: new RegExp(trip.number) });
  await expect(row.getByTestId('risk-reason')).toHaveText(REASON);
  expect(await overflow()).toBeLessThanOrEqual(0);
  await row.getByTestId('risk-reason').scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(SHOTS, `at-risk-list-${size}.png`) });
}
