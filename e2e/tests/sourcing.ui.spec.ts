import { USERS, asUser, expect, loginUi, test } from './helpers';
import { bookMode, refs, tomorrow } from './trips.helpers';
import { fillChennaiBooking as fillChennai, field } from './booking.form.helpers';

/** Chennai → Bengaluru, 32ft MXL: the seeded lane with three contract carriers and one lane-only carrier. */
const fillChennaiBooking = fillChennai;

test.describe('Sourcing modes in the browser', () => {
  test('Contract booking: nothing is pre-ticked, the suggested carrier is only marked, and only the ticked carriers are offered the load', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const q = new URLSearchParams({ pickupAddressId: r.ambattur, dropAddressId: r.hosur, truckType: '32ft MXL', pickupDate: tomorrow() });
    const list = (await (await anita.get(`/bookings/lane-info?${q}`)).json()).contract.carriers as { name: string; recommended: boolean }[];
    const suggested = list.find((c) => c.recommended)!.name;

    await fillChennaiBooking(page, 'Contract');
    const group = page.getByRole('group', { name: 'Carriers on contract for this route' });
    // Only carriers with a rate for this route, truck and date are listed, and none is ticked for the shipper.
    await expect(group.getByRole('checkbox')).toHaveCount(list.length);
    for (const c of list) await expect(group.getByRole('checkbox', { name: new RegExp(c.name) })).not.toBeChecked();
    await expect(group.getByText(/^Suggested/)).toHaveCount(1);
    await expect(group.getByText('Suggested', { exact: false }).locator('xpath=ancestor::label')).toContainText(suggested);

    // Review with none ticked is blocked with a reason.
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByText('Tick at least one carrier to offer the load to.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toHaveCount(0);
    await group.getByRole('checkbox', { name: new RegExp(suggested) }).check();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: suggested })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and offer the shipment' }).click();

    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'Offered to 1 carrier at the contract rate' })).toBeVisible();
    const tripId = page.url().split('/').pop()!;
    const t = (await (await anita.get(`/trips/${tripId}`)).json()).trip;
    expect(t.sourcingMode).toBe('CONTRACT');
    expect(t.quotes.map((x: { carrier: string }) => x.carrier)).toEqual([suggested]);
  });

  test('Broadcast booking: the form and the review say the request is sent to the eligible carriers, and the trip waits for quotes', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    await fillChennaiBooking(page, 'Broadcast');
    await expect(page.getByText('This request will be sent to 4 carriers')).toBeVisible();
    await expect(page.getByText('(3 on contract)')).toBeVisible();
    await field(page, 'Carrier response time').selectOption('4');
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('heading', { name: 'Check and confirm' })).toBeVisible();
    await expect(page.getByText('Broadcast: every eligible carrier is asked for a price')).toBeVisible();
    await expect(page.getByText('4 carriers', { exact: true })).toBeVisible();
    await expect(page.getByText('Quotes due')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and request quotes' }).click();

    await expect(page).toHaveURL(new RegExp('/shipments/(?!new)[a-z0-9]+$'), { timeout: 60_000 });
    await expect(page.getByRole('heading', { name: 'Waiting for quotes' })).toBeVisible();
    const tripId = page.url().split('/').pop()!;
    const t = (await (await anita.get(`/trips/${tripId}`)).json()).trip;
    expect(t).toMatchObject({ sourcingMode: 'BROADCAST' });
    expect(t.quotes).toHaveLength(4);
  });

  test('Shipper compares quotes and awards one: dialog, toast, and the trip moves to Awarded', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const vijay = await asUser(request, USERS.carrier);
    const arjun = await asUser(request, USERS.otherCarrier);
    const r = await refs(anita);
    const trip = await bookMode(anita, r, 'BROADCAST');
    expect((await vijay.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200); // Kaveri at its contract rate
    expect((await arjun.post(`/carrier/loads/${trip.id}/accept`)).status()).toBe(200); // NorthStar at its contract rate

    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: '2 quotes received' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Quotes' });
    await expect(table.getByRole('row').filter({ hasText: 'Kaveri Roadlines' })).toContainText('₹44,500');
    await expect(table.getByRole('row').filter({ hasText: 'NorthStar Logistics' })).toContainText('₹45,200');
    await table.getByRole('button', { name: 'Award to Kaveri Roadlines at ₹44,500' }).click();
    const dialog = page.getByRole('dialog', { name: 'Award this shipment?' });
    await expect(dialog).toContainText('Kaveri Roadlines will carry Chennai → Bengaluru for ₹44,500');
    await dialog.getByRole('button', { name: 'Not yet' }).click();
    await expect(dialog).toBeHidden();
    expect((await (await anita.get(`/trips/${trip.id}`)).json()).trip.status).not.toBe('AWARDED'); // cancelling awards nothing

    await table.getByRole('button', { name: 'Award to Kaveri Roadlines at ₹44,500' }).click();
    await dialog.getByRole('button', { name: 'Award to Kaveri Roadlines' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Awarded to Kaveri Roadlines at ₹44,500.' })).toBeVisible();
    await expect(page.locator('[aria-current="step"]')).toContainText('Awarded');
    const t = (await (await anita.get(`/trips/${trip.id}`)).json()).trip;
    expect(t).toMatchObject({ status: 'AWARDED', carrier: 'Kaveri Roadlines', amount: 44500 });
    expect(t.quotes.find((x: { carrier: string }) => x.carrier === 'NorthStar Logistics').status).toBe('LOST');
  });
});
