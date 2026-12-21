import { USERS, asUser, expect, loginUi, test, uniq } from './helpers';
import { awardedTrip, refs, shipperHead } from './trips.helpers';
import type { APIRequestContext } from '@playwright/test';

const day = (n: number) => {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const validDocs = { rcExpiry: day(900), insuranceExpiry: day(300), permitExpiry: day(300), fitnessExpiry: day(300), pucExpiry: day(100) };
const truckNo = () => `TN${String(10 + Math.floor(Math.random() * 89))}ZX${String(1000 + Math.floor(Math.random() * 8999))}`;
const mobile = () => `+9195${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const licence = () => `TN09${String(Math.floor(Math.random() * 1e11)).padStart(11, '0')}`;

async function fleet(request: APIRequestContext, truckOver: Record<string, unknown> = {}, driverOver: Record<string, unknown> = {}) {
  const vijay = await asUser(request, USERS.carrier);
  const t = (await (await vijay.post('/carrier/trucks', { number: truckNo(), truckType: '32ft SXL', ownership: 'OWN', capacityKg: 9000, ...validDocs, ...truckOver })).json()).truck;
  const d = (await (await vijay.post('/carrier/drivers', { name: `Ui Driver ${uniq()}`, phone: mobile(), licenceNumber: licence(), licenceClass: 'HGV', licenceExpiry: day(700), ...driverOver })).json()).driver;
  return { truck: t as { id: string; number: string }, driver: d as { id: string; name: string } };
}
async function wonLoad(request: APIRequestContext) {
  const anita = await shipperHead(request);
  return awardedTrip(request, anita, await refs(anita), { pune: true });
}

test.describe('Carrier execution screens', () => {
  test('assign a truck and driver; the carrier then issues the LR from its own series; it becomes a read-only card with View / print', async ({ page, request }) => {
    const trip = await wonLoad(request);
    const { truck, driver } = await fleet(request);
    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'You won this shipment · ₹38,500' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('list', { name: 'Shipment progress' }).locator('[aria-current="step"]')).toBeVisible();

    await expect(page.getByRole('button', { name: 'Assign truck and driver' })).toBeEnabled(); // the suggested truck and driver are already chosen
    await page.getByLabel(/^Truck/).selectOption(truck.id);
    await page.getByLabel(/^Driver( \*)?$/).selectOption(driver.id);
    await page.getByRole('button', { name: 'Assign truck and driver' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Truck and driver assigned.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Truck assigned/ })).toBeVisible();
    await expect(page.getByText(driver.name).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Truck assigned · issue the LR/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change truck or driver' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Void and reissue/ })).toHaveCount(0);

    await page.getByLabel(/^E-way bill number/).fill('331012345678');
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'LR issued.' })).toBeVisible();
    const lrHeading = page.getByRole('heading', { name: /^LR / });
    await expect(lrHeading).toBeVisible({ timeout: 60_000 });
    const lrNo = ((await lrHeading.textContent()) ?? '').replace('LR ', '').trim();
    await expect(page.getByText('e-way bill 331012345678').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Generate LR' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Void and reissue/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change truck or driver' })).toHaveCount(0);

    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'View / print LR' }).first().click();
    const lrPage = await popup;
    await expect(lrPage.locator('body')).toContainText(lrNo, { timeout: 30_000 });
  });

  test('the assign form offers only trucks with valid papers and drivers whose licence covers the truck (override stays an API rule)', async ({ page, request }) => {
    const trip = await wonLoad(request);
    const expired = (await fleet(request, { pucExpiry: day(-4) })).truck;
    const lowLicence = (await fleet(request, {}, { licenceClass: 'LGV' })).driver;
    const ok = await fleet(request);

    await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'You won this shipment · ₹38,500' })).toBeVisible({ timeout: 60_000 });
    const truckSelect = page.getByLabel(/^Truck/);
    const driverSelect = page.getByLabel(/^Driver( \*)?$/);
    await expect(truckSelect.locator(`option[value="${ok.truck.id}"]`)).toHaveCount(1);
    await expect(driverSelect.locator(`option[value="${ok.driver.id}"]`)).toHaveCount(1);
    await expect(truckSelect.locator(`option[value="${expired.id}"]`)).toHaveCount(0);
    await truckSelect.selectOption(ok.truck.id);
    await expect(driverSelect.locator(`option[value="${lowLicence.id}"]`)).toHaveCount(0); // licence class too low for a 32ft SXL truck
  });

  test('change the truck or driver before the LR is issued', async ({ page, request }) => {
    const trip = await wonLoad(request);
    const a = await fleet(request);
    const b = await fleet(request);
    const vijay = await asUser(request, USERS.carrier);
    await vijay.post(`/carrier/loads/${trip.id}/assign`, { truckId: a.truck.id, driverId: a.driver.id });

    await loginUi(page, USERS.carrier, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: /^Truck assigned/ })).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Change truck or driver' }).click();
    await page.getByLabel(/^Truck/).selectOption(b.truck.id);
    await page.getByLabel(/^Driver( \*)?$/).selectOption(b.driver.id);
    await page.getByRole('button', { name: 'Change truck and driver' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Truck and driver changed.' })).toBeVisible();
    await expect(page.getByText(b.driver.name).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /Truck assigned · issue the LR/ })).toBeVisible();
  });

  test('accounts sees the load but has no assign form', async ({ page, request }) => {
    const trip = await wonLoad(request);
    await loginUi(page, USERS.carrierAccounts, `/carrier/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'You won this shipment · ₹38,500' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: /^Assign/ })).toHaveCount(0);
  });
});
