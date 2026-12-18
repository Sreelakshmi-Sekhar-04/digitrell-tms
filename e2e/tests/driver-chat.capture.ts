import path from 'path';
import type { Page } from '@playwright/test';
import { USERS, asUser, expect, test } from './helpers';
import { JPG, driverPhone, newLink, setDriver } from './driver-chat.helpers';
import { deliveredByCarrier, loadedTrip, readyTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

/**
 * The driver's phone page at 390 px, for the design check. Run with
 * `npx playwright test --project=capture driver-chat.capture`; images go to docs/driver-chat/screenshots.
 */
const OUT = path.join(__dirname, '..', '..', 'docs', 'driver-chat', 'screenshots');

test.use({ allowedConsole: /status of 410/ });
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const shot = async (page: Page, name: string) => {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
};

test('capture the driver page', async ({ page, request }) => {
  test.setTimeout(300_000);
  const anita = await shipperHead(request);
  const vijay = await asUser(request, USERS.carrier);
  const r = await refs(anita);
  const chat = async (make: typeof readyTrip, language = 'en') => {
    const trip = await make(request, anita, r);
    setDriver(trip.driver.id, { name: 'Ramesh Kumar', language });
    const token = await newLink(vijay, trip.id);
    return { trip, token, phone: driverPhone(request, token) };
  };
  const open = async (token: string, first: string) => {
    await page.goto(`/d/${token}`);
    await expect(btn(page, first)).toBeVisible({ timeout: 60_000 });
  };

  const a = await chat(readyTrip);
  await open(a.token, 'Reached pickup');
  await shot(page, '01-first-screen');
  await btn(page, 'Reached pickup').click();
  await expect(btn(page, 'Loaded')).toBeVisible();
  await page.getByRole('radio', { name: /^Tomorrow/ }).check({ force: true });
  await page.getByLabel('Time', { exact: true }).selectOption({ label: '6 pm' });
  await shot(page, '02-loaded');
  await btn(page, 'Loaded').click();
  await expect(btn(page, 'Reached drop')).toBeVisible();
  await a.phone.post('/events', { type: 'LOCATION', location: 'Solapur toll plaza' });
  await page.reload();
  await expect(btn(page, 'Reached drop')).toBeVisible({ timeout: 60_000 });
  await shot(page, '03-on-the-road');
  await btn(page, 'Report a problem').click();
  await page.getByRole('radio', { name: 'Breakdown' }).check({ force: true });
  await page.getByLabel('What happened?').fill('Clutch plate gone near Solapur');
  await shot(page, '06-report-problem');
  await btn(page, 'Back').click();
  await btn(page, 'Reached drop').click();
  await page.getByLabel('Good pieces').fill('218');
  await page.getByLabel('Damaged or short').fill('2');
  await page.getByLabel(/^Remarks/).fill('Two cartons wet');
  await shot(page, '04-quantity');

  const b = await chat(deliveredByCarrier);
  await page.goto(`/d/${b.token}`);
  await page.locator('input[type=file]').waitFor({ state: 'attached', timeout: 60_000 });
  await page.locator('input[type=file]').setInputFiles({ name: 'IMG_2041.jpg', mimeType: 'image/jpeg', buffer: JPG });
  await shot(page, '05-pod-photo');
  await btn(page, 'Send photo').click();
  await expect(page.getByText('All done. Thank you.')).toBeVisible();
  await shot(page, '08-done');

  const c = await chat(loadedTrip, 'hi');
  await open(c.token, 'ड्रॉप पर पहुँच गए');
  await shot(page, '07-hindi');

  await expect((await vijay.delete(`/carrier/loads/${c.trip.id}/driver-link`)).status()).toBe(204);
  await page.reload();
  await expect(page.getByText('This link has ended', { exact: false }).or(page.getByText('यह लिंक'))).toBeVisible({
    timeout: 60_000,
  });
  await page.locator('header select').selectOption('en');
  await shot(page, '09-link-ended');

  const d = await chat(loadedTrip, 'ta');
  await open(d.token, 'டிராப் வந்துவிட்டேன்');
  await shot(page, '10-tamil');
});
