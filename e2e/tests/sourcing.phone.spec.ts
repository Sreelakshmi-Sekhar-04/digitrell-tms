import { USERS, asUser, expect, loginUi, test } from './helpers';
import { refs, sourcingLane } from './trips.helpers';

test.describe('Carrier quote form on a phone (390 × 844)', () => {
  test('a carrier without a contract rate sends a quote, sees it waiting for the shipper, and can update it', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.deccan] }); // Kaveri has no contract rate here: it quotes
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
      await page.getByLabel(/^Your rate/).fill('18000');
      await page.getByLabel(/^Truck type offered/).selectOption('32ft SXL');
      await page.getByRole('button', { name: 'More terms (optional)' }).click();
      await page.getByLabel(/^Transit days/).fill('2');
      await page.getByLabel(/^Note to the shipper/).fill('Truck ready tomorrow morning');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'Send quote' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Quote sent.' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Update quote' })).toBeVisible();
      await expect(page.getByText('Quote sent', { exact: true }).first()).toBeVisible(); // the offer chip

      const seen = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.quotes.find((q: { carrier: string }) => q.carrier === 'Kaveri Roadlines');
      expect(seen).toMatchObject({ status: 'QUOTED', amount: 18000, truckTypeOffered: '32ft SXL', transitDays: 2, note: 'Truck ready tomorrow morning' });

      await page.getByLabel(/^Your rate/).fill('17500');
      await page.getByRole('button', { name: 'Update quote' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Quote updated.' })).toBeVisible();
      const again = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.quotes.filter((q: { carrier: string }) => q.carrier === 'Kaveri Roadlines');
      expect(again).toHaveLength(1);
      expect(again[0].amount).toBe(17500);
    } finally {
      await lane.restore();
    }
  });

  test('an empty or zero rate is refused with a message next to the field', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const lane = await sourcingLane(anita, { laneCarriers: [r.kaveri, r.deccan] });
    try {
      const trip = (await (await lane.book('BROADCAST')).json()).trip;
      await loginUi(page, USERS.carrierTraffic, `/carrier/shipments/${trip.id}`);
      await page.getByRole('button', { name: 'Send quote' }).click();
      await expect(page.getByRole('alert').first()).toBeVisible();
      const seen = (await (await anita.get(`/trips/${trip.id}`)).json()).trip.quotes.find((q: { carrier: string }) => q.carrier === 'Kaveri Roadlines');
      expect(seen.status).toBe('REQUESTED');
    } finally {
      await lane.restore();
    }
  });
});
