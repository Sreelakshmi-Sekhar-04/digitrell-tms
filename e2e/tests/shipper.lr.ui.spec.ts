import { USERS, expect, loginUi, test } from './helpers';
import { PRIYA, assignedTrip } from './lr.helpers';
import { refs, shipperHead } from './trips.helpers';

// Postponed: LR is carrier-generated; shipper LR flow not in scope
test.describe.skip('Shipper issues the LR on the trip page', () => {
  test('Issue LR panel: truck and driver shown, e-way bill checked, generate, then view/print', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'Issue the LR' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(trip.truck.number).first()).toBeVisible();
    await expect(page.getByText(trip.driver.name).first()).toBeVisible();

    const eway = page.getByLabel(/^E-way bill number/);
    await eway.fill('331012345678');
    await expect(eway).toHaveValue('331012345678'); // digits must be accepted
    await eway.fill('');
    await eway.fill('123');
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByText(/12 digits/).first()).toBeVisible();
    await eway.fill('331012345678');
    await page.getByRole('button', { name: 'Generate LR' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'LR issued.' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Truck confirmed · reporting for pickup' })).toBeVisible();
    const lrNo = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.documents.find((d: { kind: string }) => d.kind === 'LR').number as string;
    expect(lrNo).toMatch(/^SFL-\d{6}$/);
    await expect(page.getByText(lrNo).first()).toBeVisible();

    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'View / print LR' }).click();
    await expect((await popup).locator('body')).toContainText(lrNo, { timeout: 30_000 });
  });

  test('Void and reissue needs a reason and shows the new number', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    const first = (await (await anita.post(`/trips/${trip.id}/lr`, {})).json()).lrNumber as string;
    await loginUi(page, USERS.shipperHead, `/shipments/${trip.id}`);
    await expect(page.getByText(first).first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Void and reissue' }).click();
    await page.getByRole('button', { name: 'Void and issue new LR' }).click();
    await expect(page.getByText(/reason/i).first()).toBeVisible(); // refused without a reason
    await page.getByLabel(/^Reason for voiding/).fill('Wrong consignee name');
    await page.getByRole('button', { name: 'Void and issue new LR' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'New LR issued.' })).toBeVisible();
    const docs = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.documents.filter((d: { kind: string }) => d.kind === 'LR');
    expect(docs.some((d: { number: string }) => d.number !== first)).toBe(true);
  });

  test('an approver sees the panel but cannot generate', async ({ page, request }) => {
    const anita = await shipperHead(request);
    const trip = await assignedTrip(request, anita, await refs(anita));
    await loginUi(page, PRIYA, `/shipments/${trip.id}`);
    await expect(page.getByRole('heading', { name: 'Issue the LR' })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole('button', { name: 'Generate LR' })).toBeDisabled();
    await expect(page.getByText('Only the logistics head or a booking executive can issue the LR.')).toBeVisible();
  });
});

// Postponed: LR is carrier-generated; shipper LR flow not in scope
test.describe.skip('LR series card on Policies', () => {
  test('logistics head sees the locked prefix and next number; a booking executive sees it read-only', async ({ page }) => {
    await loginUi(page, USERS.shipperHead, '/policies#lr-series');
    const card = page.locator('#lr-series');
    await expect(card.getByRole('heading', { name: 'LR series' })).toBeVisible({ timeout: 60_000 });
    await expect(card.getByRole('textbox', { name: 'Prefix' })).toHaveValue('SFL');
    await expect(card.getByText(/^Next LR: SFL-\d{6}\./).or(card.getByText(/First LR will be SFL-000001/))).toBeVisible();
  });

  test('an unused series can be edited by the head (Coastal Paints), validated and restored', async ({ page, request }) => {
    const { asUser } = await import('./helpers');
    const meera = await asUser(request, USERS.otherShipper);
    const cur = (await (await meera.get('/policies/lr-series')).json()).lrSeries;
    test.skip(!cur || cur.inUse, 'Coastal Paints prefix already locked');
    await loginUi(page, USERS.otherShipper, '/policies#lr-series');
    const card = page.locator('#lr-series');
    const prefix = card.getByRole('textbox', { name: 'Prefix' });
    await expect(prefix).toHaveValue(cur.prefix, { timeout: 60_000 });
    try {
      await prefix.fill('A');
      await card.getByRole('button', { name: 'Save series' }).click();
      await expect(card.getByText('Use 2 to 6 letters or digits, for example SFL.')).toBeVisible();
      await prefix.fill('cx9');
      await expect(prefix).toHaveValue('CX9');
      await card.getByRole('button', { name: 'Save series' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'LR series saved.' })).toBeVisible();
    } finally {
      await meera.put('/policies/lr-series', { prefix: cur.prefix });
    }
  });
});
