import type { Page } from '@playwright/test';
import { NAV, USERS, asUser, expect, loginUi, test, uniq, LOC } from './helpers';
import { giveFleet } from './fleet.helpers';
import { carrierAccepts, reportAt } from './trips.helpers';
import { pickPlace } from './booking.form.helpers';

/** A field by its visible label, ignoring the "*" / "(optional)" suffix. */
const field = (scope: Page | ReturnType<Page['getByRole']>, label: string) =>
  scope.getByLabel(new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\*| \\(optional\\))?$`));
const drawer = (page: Page) => page.getByRole('dialog');
const mainNav = (page: Page) => page.getByRole('navigation', { name: 'Main', exact: true });

test.describe('Navigation', () => {
  test('one "Master data" menu holds carriers, rate cards, lanes, addresses and users; Book a shipment is not in the menu', async ({ page }) => {
    await loginUi(page, USERS.shipperHead);
    await expect(mainNav(page).getByRole('link')).toHaveText(NAV.map((n) => new RegExp(`^${n}`)));
    await expect(mainNav(page).getByRole('link', { name: /Book a shipment/ })).toHaveCount(0);
    await expect(mainNav(page).getByRole('link', { name: /Carriers and lanes/ })).toHaveCount(0);

    await mainNav(page).getByRole('link', { name: 'Master data' }).click();
    await expect(page).toHaveURL(/\/masters$/);
    await expect(page.getByRole('heading', { name: 'Master data', level: 1 })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['Carriers', 'Rate cards', 'Capacity', 'Lanes', 'Locations', 'Users and roles']);
    for (const [tab, button] of [['Carriers', '+ Add carrier'], ['Rate cards', '+ Add rate card'], ['Capacity', '+ Add commitment'], ['Lanes', '+ Add lane'], ['Locations', '+ Add location'], ['Users and roles', '+ Add user']]) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('button', { name: button })).toBeVisible();
    }

    // Book a shipment still starts from Trips, and the menu keeps Trips highlighted on the booking page.
    await mainNav(page).getByRole('link', { name: /^Shipments/ }).click();
    await page.getByRole('link', { name: '+ Book a shipment' }).first().click();
    await expect(page).toHaveURL(/\/shipments\/new$/);
    await expect(page.getByRole('heading', { name: 'Book a shipment', level: 1 })).toBeVisible();
    await expect(mainNav(page).getByRole('link', { name: /^Shipments/ })).toHaveAttribute('aria-current', 'page');
  });
});

test('master data to booking: carrier → rate card → lane → booking asks the lane carriers for a quote', async ({ page, request }) => {
  test.setTimeout(240_000);
  const tag = uniq();
  const carrierName = `Pandian Roadlines ${tag}`;
  // City names are saved in title case, so use one already in that form.
  const dropCity = `Tirunelveli ${tag}`.replace(/\b\w/g, (c) => c.toUpperCase());
  // Addresses for the booking (the address tab has its own tests).
  const anita = await asUser(request, USERS.shipperHead);
  const pickup = (await (await anita.post('/addresses', { ...LOC, name: `Madurai Mill ${tag}`, city: 'Madurai', line1: 'Kappalur Industrial Estate', kind: 'PICKUP' })).json()).address;
  const drop = (await (await anita.post('/addresses', { ...LOC, name: `Tirunelveli DC ${tag}`, city: dropCity, line1: 'Gangaikondan SIPCOT', kind: 'DROP' })).json()).address;

  // 1. Create a carrier.
  await loginUi(page, USERS.shipperHead, '/masters');
  await expect(page.getByRole('tab', { name: 'Carriers' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '+ Add carrier' }).click();
  await drawer(page).getByRole('button', { name: 'Save carrier' }).click();
  await expect(drawer(page).getByText('Enter the carrier company name.')).toBeVisible();
  await expect(drawer(page).getByText("Enter the owner's mobile.")).toBeVisible();
  await field(drawer(page), 'Carrier company name').fill(carrierName);
  await field(drawer(page), "Owner's mobile").fill(`97${String(Date.now()).slice(-8)}`);
  await field(drawer(page), 'Contact person').fill('Muthu Pandian');
  await field(drawer(page), 'Contact mobile').fill('94430 55667');
  await field(drawer(page), 'City').fill('Madurai');
  await field(drawer(page), 'GSTIN').fill('33AAB');
  await drawer(page).getByRole('button', { name: 'Save carrier' }).click();
  await expect(drawer(page).getByText('Enter a 15-character GSTIN, e.g. 33AABCK1234F1Z5.')).toBeVisible();
  await expect(field(drawer(page), 'Contact person')).toHaveValue('Muthu Pandian'); // typed values stay
  await field(drawer(page), 'GSTIN').fill('33aabcp4321k1z9');
  await expect(field(drawer(page), 'GSTIN')).toHaveValue('33AABCP4321K1Z9');
  await drawer(page).getByRole('button', { name: 'Save carrier' }).click();
  await expect(page.getByRole('status').filter({ hasText: `${carrierName} added.` })).toBeVisible();
  const carrierRow = page.getByRole('row', { name: new RegExp(carrierName) });
  await expect(carrierRow).toContainText('Muthu Pandian');
  await expect(carrierRow).toContainText('+91 94430 55667');
  await expect(carrierRow).toContainText('33AABCP4321K1Z9');
  await expect(carrierRow).toContainText('Waiting for approval'); // added by a shipper, nobody there can sign in yet

  // 2. Create its rate card (straight from the carrier's row), then update it.
  await carrierRow.getByRole('button', { name: `Rate card for ${carrierName}` }).click();
  await expect(page.getByRole('tab', { name: 'Rate cards' })).toHaveAttribute('aria-selected', 'true');
  await expect(drawer(page).getByRole('heading', { name: 'Add rate card' })).toBeVisible();
  await expect(field(drawer(page), 'Carrier')).toHaveValue(/.+/);
  await drawer(page).getByRole('button', { name: 'Save rate card' }).click();
  await expect(drawer(page).getByText('Enter the pickup city.')).toBeVisible();
  await expect(drawer(page).getByText('Enter the freight per shipment.')).toBeVisible();
  const rate1 = drawer(page).getByRole('listitem', { name: 'Rate 1' });
  await field(rate1, 'Pickup city').fill('Madurai');
  await field(rate1, 'Drop city').fill(dropCity);
  await field(rate1, 'Truck type').selectOption('32ft MXL');
  await field(rate1, 'Freight per shipment (₹)').fill('18500');
  await expect(field(rate1, 'Freight per shipment (₹)')).toHaveValue('18,500');
  await drawer(page).getByRole('button', { name: '+ Add another rate' }).click();
  const rate2 = drawer(page).getByRole('listitem', { name: 'Rate 2' });
  await field(rate2, 'Pickup city').fill('Madurai');
  await field(rate2, 'Drop city').fill('Trichy');
  await field(rate2, 'Truck type').selectOption('32ft SXL');
  await field(rate2, 'Freight per shipment (₹)').fill('9000');
  await field(rate2, 'Transit days').fill('1');
  await drawer(page).getByRole('button', { name: 'Save rate card' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rate card saved.' })).toBeVisible();
  const cardRow = page.getByRole('row', { name: new RegExp(carrierName) });
  await expect(cardRow).toContainText('2 rates');
  await expect(cardRow).toContainText('₹9,000 – ₹18,500');
  await expect(cardRow).toContainText('Current');

  await cardRow.getByRole('button', { name: `Edit rate card for ${carrierName}` }).click();
  // Rates are listed by lane, so Madurai → Tirunelveli comes before Madurai → Trichy.
  const tirunelveli = drawer(page).getByRole('listitem', { name: 'Rate 1' });
  await expect(field(tirunelveli, 'Drop city')).toHaveValue(dropCity);
  await expect(field(tirunelveli, 'Freight per shipment (₹)')).toHaveValue('18,500');
  await field(tirunelveli, 'Freight per shipment (₹)').fill('19000');
  await field(tirunelveli, 'Detention per day (₹)').fill('800');
  await drawer(page).getByRole('button', { name: 'Save rate card' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Rate card updated.' })).toBeVisible();
  await expect(cardRow).toContainText('₹9,000 – ₹19,000');

  // 3. Create a lane and approve the carrier on it.
  await page.getByRole('tab', { name: 'Lanes' }).click();
  await page.getByRole('button', { name: '+ Add lane' }).click();
  await expect(drawer(page).getByText('Lowest within budget')).toHaveCount(0); // no award rule or budget on a lane any more
  await field(drawer(page), 'Pickup city').fill('Madurai');
  await field(drawer(page), 'Drop city').fill(dropCity);
  await drawer(page).getByText('32 ft MXL', { exact: true }).click();
  await drawer(page).getByRole('checkbox', { name: new RegExp(carrierName) }).check();
  await drawer(page).getByRole('checkbox', { name: /Kaveri Roadlines/ }).check();
  await drawer(page).getByRole('button', { name: 'Save lane' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Lane added.' })).toBeVisible();
  const laneRow = page.getByRole('row', { name: new RegExp(`Madurai → ${dropCity}`) });
  await expect(laneRow).toContainText(carrierName);
  await expect(laneRow).toContainText('Kaveri Roadlines');
  await page.getByRole('tab', { name: 'Carriers' }).click();
  await expect(page.getByRole('row', { name: new RegExp(carrierName) })).toContainText('2 rates');

  // Booking asks only carriers with a free truck and driver that day.
  const carriers = (await (await anita.get('/carriers')).json()).carriers as { id: string; name: string }[];
  giveFleet(['Kaveri Roadlines', carrierName].map((n) => carriers.find((c) => c.name === n)!.id), ['19ft']);

  // 4. Book a shipment (from Trips): no price to type; the rate card decides who is offered the load.
  await mainNav(page).getByRole('link', { name: /^Shipments/ }).click();
  await page.getByRole('link', { name: '+ Book a shipment' }).first().click();
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('radio', { name: /^Broadcast/ }).check();
  await field(page, 'Pickup').selectOption({ label: `${pickup.name}, Madurai` });
  await field(page, 'Delivery').selectOption({ label: `${drop.name}, ${dropCity}` });
  await page.locator('[data-testid="truck-suggestion"][data-truck="32ft MXL"]').click();
  await field(page, 'Total weight (declared)').fill('6');
  await field(page, 'Reporting time').fill(reportAt());
  await field(page, 'Material name').fill('Cotton yarn bales');
  await field(page, 'Qty').fill('10');
  await page.getByLabel(/^Unit/).first().selectOption('Cartons');
  // The new carrier has no truck or driver yet, so it is not asked (booking asks only carriers free that day).
  // Broadcast reaches Kaveri, the other lane carrier.
  await expect(page.getByText('This request will be sent to 1 carrier')).toBeVisible();
  await page.getByRole('button', { name: 'Review and confirm' }).click();
  await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
  await expect(page.getByText('2 carriers', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm and request quotes' }).click();
  await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
  const tripId = page.url().split('/').pop()!;

  // 5. The booking belongs to the lane and exactly its two carriers were asked.
  const { trip } = await (await anita.get(`/trips/${tripId}`)).json();
  expect(trip).toMatchObject({ origin: 'Madurai', destination: dropCity, truckType: '32ft MXL', status: 'QUOTES_REQUESTED', sourcingMode: 'BROADCAST' });
  expect(trip.quotes.map((q: { carrier: string; status: string; amount: number | null }) => [q.carrier, q.status, q.amount])).toEqual([['Kaveri Roadlines', 'REQUESTED', null]]);
  const lane = (await (await anita.get('/lanes')).json()).lanes.find((l: { destination: string }) => l.destination === dropCity);
  expect((await (await anita.get(`/trips?laneId=${lane.id}`)).json()).trips.map((t: { id: string }) => t.id)).toEqual([tripId]);

  // Kaveri quotes; the shipper sees it on the trip.
  const vijay = await asUser(request, USERS.carrier);
  expect((await vijay.post(`/carrier/loads/${tripId}/quote`, { amount: 19200 })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText('1 quote received')).toBeVisible();
  const quotes = (await (await anita.get(`/trips/${tripId}`)).json()).trip.quotes as { carrier: string }[];
  expect(quotes.find((q) => q.carrier === 'Kaveri Roadlines')).toMatchObject({ status: 'QUOTED', amount: 19200 });
});
