import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { ownShipper } from './own-company.helpers';
import { chooseMethod, chooseRoute, fillDetails, openBooking, pickTruck, suggestedTrucks, tickContract, truckSuggestion } from './booking.form.helpers';
import { ownRoute } from './assistant.booking-steps.helpers';
import { setUpShipper } from './home.helpers';

const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

const BODY_TYPES = ['Open', 'Closed Body', 'Container', 'Box Body', 'Reefer', 'Flatbed', 'Platform', 'Trailer', 'Tipper', 'Tanker'];

/** Chennai → Bengaluru (Ambattur DC → Hosur Plant): method, route, the suggested truck, then the details and the ticked carriers. */
async function fillBooking(page: Page, truck: string, mode: 'Contract' | 'Broadcast' = 'Broadcast', contracts: string[] = []) {
  await openBooking(page);
  await chooseMethod(page, mode);
  await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
  await pickTruck(page, truck);
  await fillDetails(page, '14');
  for (const c of contracts) await tickContract(page, c);
}

const contract = (page: Page) => page.getByRole('radio', { name: /^Contract/ });
const broadcast = (page: Page) => page.getByRole('radio', { name: /^Broadcast/ });

test.describe('Booking buttons', () => {
  test('Home and the Shipments header say "Book a shipment"', async ({ page }) => {
    await loginUi(page, USERS.shipperHead);
    await expect(page.getByRole('link', { name: 'Book a shipment', exact: true }).first()).toBeVisible(); // Home's action button
    await page.goto('/shipments');
    await expect(page.getByRole('link', { name: '+ Book a shipment' })).toHaveCount(1);
    await expect(page.getByText(/book your first truck|book now/i)).toHaveCount(0);
  });

  test('a shipper with no shipments: the setup step and the empty list use the same words', async ({ page, request }) => {
    await loginUi(page, await setUpShipper(request)); // a company of its own, with no shipment whatever ran before
    await expect(page.getByText(/^Welcome, .+\. Finish setup, then book a shipment\.$/)).toBeVisible();
    const setup = page.getByRole('heading', { name: 'Set up in five steps' }).locator('..');
    await expect(setup.getByRole('link', { name: 'Book a shipment' })).toBeVisible();
    await expect(page.getByText(/book your first truck|book now/i)).toHaveCount(0);
    await page.goto('/shipments');
    await expect(page.getByText('No shipments yet')).toBeVisible();
    const links = page.getByRole('link', { name: '+ Book a shipment' });
    await expect(links).toHaveCount(2); // header and empty state, same label
    await links.last().click();
    await expect(page.getByRole('heading', { name: 'Book a shipment', level: 1 })).toBeVisible();
  });
});

test.describe('Body type and truck types on the booking form', () => {
  test('body type is a separate dropdown with every master value; the choice is saved on the shipment', async ({ page, request }) => {
    await fillBooking(page, '32ft MXL');
    const select = field(page, 'Body type');
    await expect(select).toBeVisible();
    await expect(select.locator('option')).toHaveText(['Any body type', ...BODY_TYPES]);
    await select.selectOption('Reefer');
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText(/32 ft MXL · Reefer body/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and request quotes' }).click();
    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    await expect(page.getByText(/· 32 ft MXL · Reefer body ·/)).toBeVisible();

    const anita = await asUser(request, USERS.shipperHead);
    const { trip } = await (await anita.get(`/trips/${page.url().split('/').pop()}`)).json();
    expect(trip.bodyType).toBe('Reefer');
  });

  test('suggested trucks show the master data name and capacity; types that are retired or not on the route are not offered', async ({ page }) => {
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    const mxl = truckSuggestion(page, '32ft MXL');
    await expect(mxl).toBeVisible();
    await expect(mxl).toContainText('32 ft MXL'); // the friendly name, as on the review and the shipment
    await expect(mxl).toContainText('15–18 T');
    await expect(mxl).not.toContainText('32ft MXL');
    const shown = await suggestedTrucks(page);
    for (const old of ['14ft', '17ft', '20ft SXL', '22ft', '24ft']) expect(shown).not.toContain(old);
    await expect(truckSuggestion(page, '12-wheel open')).toHaveCount(0); // nobody runs it on this route
    await expect(page.getByText('Based on configuration')).toHaveCount(0);
  });
});

test.describe('Booking method and carriers', () => {
  test('the method is asked first; Contract shows no carrier or contract, only the route comes next', async ({ page }) => {
    await openBooking(page);
    await expect(page.getByRole('group', { name: /Booking method/ })).toBeVisible();
    await expect(contract(page)).toBeEnabled();
    await expect(broadcast(page)).toBeEnabled();
    await expect(page.getByRole('heading', { name: 'Route' })).toHaveCount(0);
    await contract(page).check();
    await expect(page.getByRole('heading', { name: 'Route' })).toBeVisible();
    await expect(page.getByTestId('finalize-carrier')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Your contracts' })).toHaveCount(0);
    await expect(page.getByText('Tick at least one contract')).toHaveCount(0);
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(0); // no route yet
  });

  test('a route with trucks lists the carriers for both methods', async ({ page }) => {
    await fillBooking(page, '32ft MXL', 'Broadcast');
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    await contract(page).check();
    await expect(truckSuggestion(page, '32ft MXL').getByRole('radio')).toBeChecked(); // still suggested, so kept
    await tickContract(page, 'Kaveri Roadlines');
    const group = page.getByRole('group', { name: 'Carriers on contract for this route' });
    await expect(group.getByRole('radio').first()).toBeVisible();
  });

  test('a route without trucks keeps both methods, says so with Change route, and cannot be reviewed', async ({ page, request }) => {
    const r = await ownRoute(request);
    await openBooking(page);
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, r.label(r.pickup), r.label(r.drop));
    const none = page.getByTestId('no-truck-suggestion');
    await expect(none).toBeVisible();
    await expect(none.getByRole('button', { name: 'Change route' })).toBeVisible();
    await expect(none.getByRole('button', { name: /^Switch to/ })).toHaveCount(0); // the other method reaches nobody either
    await expect(contract(page)).toBeEnabled();
    await expect(broadcast(page)).toBeChecked();
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toHaveCount(0);
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(0);
  });

  test('changing the truck after choosing a method refreshes the carriers and keeps the method', async ({ page }) => {
    await fillBooking(page, '32ft MXL', 'Broadcast');
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
    const trucks = await suggestedTrucks(page);
    const other = trucks.find((t) => t !== '32ft MXL');
    test.skip(!other, 'only one truck type runs this route');
    await pickTruck(page, other!);
    await expect(broadcast(page)).toBeChecked();
    await expect(truckSuggestion(page, other!).getByRole('radio')).toBeChecked();
    await expect(page.getByText(/This request will be sent to \d+ carriers?/)).toBeVisible();
  });
});
