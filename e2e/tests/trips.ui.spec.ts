import type { Page } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { chooseMethod, chooseRoute, pickTruck, tickContract, truckSuggestion } from './booking.form.helpers';
import { book, carrierAccepts, carrierPasses, refs, reportAt } from './trips.helpers';

/** A form field by its visible label, ignoring the "*" / "(optional)" suffix. */
const field = (page: Page, label: string) =>
  page.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));

test.describe('Book a shipment', () => {
  test('an empty form shows only the method and no Review button; Review lists what is missing once method, route and truck are chosen', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toHaveCount(0);
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    // With history on the route the time and unit are filled in; emptied, they are still required.
    await field(page, 'Reporting time').fill('');
    await page.getByLabel(/^Unit/).first().selectOption('');
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    for (const msg of ['Enter the reporting time.', 'Enter the material name.', 'Enter how many packages.', 'Choose the package unit.', 'Enter the weight in tonnes, e.g. 14.']) {
      await expect(page.getByText(msg).first()).toBeVisible();
    }
  });

  test('a full booking in Contract mode is confirmed and lands on the trip', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await chooseMethod(page, 'Contract');
    await expect(page.getByTestId('finalize-carrier')).toHaveCount(0); // the method alone shows no carrier
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await field(page, 'Total weight (declared)').fill('14');
    await field(page, 'Reporting time').fill(reportAt());
    await field(page, 'Material name').fill('Biscuits (packed cartons)');
    await field(page, 'Qty').fill('10');
    await page.getByLabel(/^Unit/).first().selectOption('Cartons');
    await expect(field(page, 'Budget (₹)')).toBeVisible(); // optional; only the shipper ever sees it
    // Route, truck and date are known: the carriers at their contract rate are listed, none ticked for the shipper.
    const onContract = page.getByRole('group', { name: 'Carriers on contract for this route' });
    await expect(onContract.getByRole('checkbox', { checked: true })).toHaveCount(0);
    await tickContract(page, 'Deccan Freight Carriers');
    await expect(onContract).toContainText('Deccan Freight Carriers');
    await expect(onContract).toContainText('₹43,800');
    await expect(onContract).not.toContainText('Sai Ganesh'); // no contract rate
    await expect(onContract.getByRole('checkbox', { name: /Kaveri Roadlines/ })).not.toBeChecked(); // covers the route, never added for the shipper
    await page.getByRole('button', { name: '+ Receiver, LR terms and notes' }).click();
    await field(page, 'Delivery order no.').fill('PO-77810');
    await page.getByRole('button', { name: 'Review and confirm' }).click();

    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText('Contract: offered at the contract rate to the carriers you ticked')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: 'Deccan Freight Carriers at ₹43,800' })).toBeVisible();
    await expect(page.getByText('Answer within')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and offer the shipment' }).click();

    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    // (The "SH-… booked." toast shows for 6 s; the first dev-server compile of this page can take longer, so it isn't asserted here.)
    await expect(page.getByRole('heading', { name: 'Chennai → Bengaluru', level: 1 })).toBeVisible();
    await expect(page.getByText(/Booked on the web · Anita Rao/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Offered to 1 carrier at the contract rate' })).toBeVisible();
    await expect(page.locator('dd').filter({ hasText: 'PO-77810' })).toBeVisible();
    await expect(page.locator('[aria-current="step"]')).toContainText('Offer');
  });

  test('a lane with no contract rate explains what to do, blocks the booking and keeps the form', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Medchal DC, Hyderabad');
    // Nobody serves this route either way: no truck is offered, and the page says what to do next. Nothing can be reviewed.
    const none = page.getByTestId('no-truck-suggestion');
    await expect(none).toBeVisible();
    await expect(none.getByRole('button', { name: 'Change route' })).toBeVisible();
    await expect(none.getByRole('button', { name: /^Switch to/ })).toHaveCount(0);
    await expect(page.getByTestId('truck-suggestion')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toHaveCount(0);
    await page.getByRole('radio', { name: /^Contract/ }).check();
    await expect(none).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toHaveCount(0);
    // Change route returns to the pickup; a route that is run offers trucks again.
    await none.getByRole('button', { name: 'Change route' }).click();
    await expect(field(page, 'Pickup')).toBeFocused();
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await expect(truckSuggestion(page, '32ft MXL')).toBeVisible();
  });

  test('draft survives leaving the page; repeat fills the form in one click', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/shipments/new');
    await page.getByRole('button', { name: 'Clear' }).click();
    await chooseMethod(page, 'Broadcast');
    await chooseRoute(page, 'Ambattur DC, Chennai', 'Hosur Plant, Bengaluru');
    await pickTruck(page, '32ft MXL');
    await field(page, 'Total weight (declared)').fill('9.5');
    await field(page, 'Reporting time').fill(reportAt());
    await field(page, 'Material name').fill('Draft check');
    await field(page, 'Qty').fill('10');
    await page.getByLabel(/^Unit/).first().selectOption('Cartons');
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: /^Shipments/ }).click();
    await page.getByRole('link', { name: '+ Book a shipment' }).click(); // from the Trips page; no longer in the menu
    await expect(field(page, 'Material name')).toHaveValue('Draft check');
    await expect(field(page, 'Total weight (declared)')).toHaveValue('9.5');
    // The draft keeps the method, route and truck: the truck is still suggested, so it stays chosen.
    await expect(page.getByRole('radio', { name: /^Broadcast/ })).toBeChecked();
    await expect(truckSuggestion(page, '32ft MXL').getByRole('radio')).toBeChecked();

    const repeat = page.getByRole('button', { name: /Chennai → Bengaluru/ }).first();
    await repeat.click();
    await expect(field(page, 'Pickup')).toHaveValue(/.+/);
    await expect(truckSuggestion(page, '32ft MXL').getByRole('radio')).toBeChecked();
    await field(page, 'Qty').fill('10'); // repeat keeps the material names; quantity and unit are re-entered
    await page.getByLabel(/^Unit/).first().selectOption('Cartons');
    await field(page, 'Reporting time').fill(reportAt());
    await chooseMethod(page, 'Contract');
    await tickContract(page, 'Kaveri Roadlines');
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('button', { name: 'Review and confirm' })).toBeVisible();
  });
});

test.describe('Offer and accept', () => {
  test('carriers are listed in offer order; when the first accepts, the trip is awarded at the contract rate', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'Offered to Deccan Freight Carriers' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Carriers in offer order' });
    const rows = table.getByRole('row');
    await expect(rows).toHaveCount(4); // header + 3; Sai Ganesh has no contract rate
    await expect(rows.nth(1)).toContainText('Deccan Freight Carriers');
    await expect(rows.nth(1)).toContainText('₹43,800');
    await expect(rows.nth(1)).toContainText('Offered');
    await expect(rows.nth(2)).toContainText('Kaveri Roadlines');
    await expect(rows.nth(2)).toContainText('Waiting in line');
    await expect(rows.nth(3)).toContainText('NorthStar Logistics');
    await expect(table).not.toContainText('Sai Ganesh');
    await expect(page.getByRole('button', { name: /^Approve|^Reject/ })).toHaveCount(0); // no approval step

    expect((await carrierAccepts(request, trip.number, r.deccan)).status()).toBe(200);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Accepted by Deccan Freight Carriers at ₹43,800 (contract rate)' })).toBeVisible();
    await expect(page.locator('[aria-current="step"]')).toContainText('Awarded');
    await expect(table.getByRole('row').nth(1)).toContainText('Accepted');
    await expect(table.getByRole('row').nth(2)).toContainText('Withdrawn');
  });

  test('when every carrier passes: No carrier accepted, then Send again starts from the lowest rate', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r);
    await carrierPasses(request, trip.number, r.deccan, 'No truck free');
    await carrierPasses(request, trip.number, r.kaveri);
    await carrierPasses(request, trip.number, r.northstar);
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'No carrier accepted' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Carriers in offer order' }).getByRole('row').filter({ hasText: 'Deccan Freight Carriers' })).toContainText('No truck free');
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Offers sent again.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Offered to Deccan Freight Carriers' })).toBeVisible();
  });
});

test.describe('Trips list', () => {
  test('search, tabs with counts, row opens the trip, clear filters', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const trip = await book(anita, r, { reference: 'FIND-ME-42' });
    await carrierPasses(request, trip.number, r.deccan);

    await loginUi(page, USERS.shipperHead, '/shipments');
    await expect(page.getByRole('tab', { name: /^All \d+/ })).toBeVisible();
    await page.getByRole('textbox', { name: 'Search shipments' }).fill('find-me-42');
    await expect(page.getByRole('row')).toHaveCount(2); // header + 1
    await expect(page).toHaveURL(/q=find-me-42/);
    const row = page.getByRole('row', { name: new RegExp(trip.number) });
    await expect(row).toContainText('Quotes requested');
    await expect(row).toContainText('Offered to Kaveri Roadlines at ₹44,500');

    await page.getByRole('tab', { name: /^Closed/ }).click();
    await expect(page.getByRole('heading', { name: 'No shipments match' })).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page.getByRole('textbox', { name: 'Search shipments' })).toHaveValue('');
    await page.getByRole('tab', { name: /^Needs action/ }).click();
    await page.getByRole('row', { name: new RegExp(trip.number) }).click();
    await expect(page).toHaveURL(new RegExp(`/shipments/${trip.id}$`));
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Shipments' })).toBeVisible();
  });
});
