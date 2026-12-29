import type { APIRequestContext } from '@playwright/test';
import { USERS, asUser, expect, test } from './helpers';
import { assignedTrip } from './lr.helpers';
import { joinApp } from './driver.notify.helpers';
import { refs, shipperHead } from './trips.helpers';

/** The driver app on a phone: the shipper's delivery time, one-tap Loaded, and a late arrival with a reason. */
const SHOTS = 'test-results/shots';
const shown = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const after = (iso: string, hours: number) => new Date(Date.parse(iso) + (hours + 5.5) * 3600_000).toISOString().slice(0, 16);

async function setup(request: APIRequestContext) {
  const anita = await shipperHead(request);
  const trip = await assignedTrip(request, anita, await refs(anita));
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${trip.id}/lr`, {})).status()).toBe(200);
  await joinApp(request, trip.driver.id);
  const load = async () => (await (await vijay.get(`/carrier/loads/${trip.id}`)).json()).load;
  const phone = ((await (await vijay.get('/carrier/drivers')).json()).drivers as { id: string; phone: string }[]).find((d) => d.id === trip.driver.id)!.phone;
  return { trip, load, phone };
}

test('Deliver by, Loaded in one tap, then a late arrival with its reason', async ({ page, request }) => {
  const { trip, load, phone } = await setup(request);
  const before = (await load()).expectedDeliveryAt as string;
  await page.goto('/driver/login');
  await page.getByRole('textbox', { name: 'Mobile number' }).fill(phone);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('Driver@1234');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/driver$/);
  await page.goto(`/driver/trips/${trip.id}`);
  const row = (label: string) => page.locator('dl > div').filter({ hasText: label }).filter({ visible: true });
  await expect(row('Deliver by')).toContainText(shown(before), { timeout: 60_000 });
  await expect(row('Reported arrival')).toHaveCount(0);

  const step = (s: string) => page.getByTestId(`step-${s}`).filter({ visible: true });
  await step('reachedPickup').click();
  await step('loaded').click();
  await expect(step('reachedDrop')).toBeVisible();
  await expect(page.getByTestId('step-form-loaded')).toHaveCount(0);

  await step('problem').click();
  await page.getByLabel('New arrival time at the drop').fill(after(before, 26));
  await page.getByLabel(/^Reason/).fill('Heavy traffic near Solapur');
  await page.getByRole('button', { name: 'Send report' }).click();
  const missing = page.getByText('Pick a reason for the delay.');
  await expect(missing).toBeVisible();
  await expect(page.getByText('Say where you are now.')).toHaveCount(0); // the place is optional
  await page.getByLabel(/^Where are you now/).fill('Solapur bypass');
  await page.getByLabel(/^Why is it late/).selectOption('TRAFFIC');
  await expect(missing).toHaveCount(0); // gone as soon as the field is filled
  await page.screenshot({ path: `${SHOTS}/delivery-driver-late-form-390.png`, fullPage: true });
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByTestId('step-said').filter({ visible: true })).toContainText('Delay reported');

  const now = await load();
  expect(now.expectedDeliveryAt).toBe(before);
  await expect(row('Deliver by')).toContainText(shown(before));
  await expect(row('Reported arrival')).toContainText(shown(now.execution.eta));
  await page.screenshot({ path: `${SHOTS}/delivery-driver-trip-390.png`, fullPage: true });
});
