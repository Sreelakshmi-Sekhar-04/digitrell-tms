import type { Page } from '@playwright/test';
import { expect, test } from './helpers';
import {
  LANE_A,
  actionCard,
  carrierRows,
  chooseMethod,
  chooseTruck,
  field,
  fillDetails,
  fillRoute,
  form,
  openBooking,
  review,
  shot,
  stepEl,
  tickCarrier,
  truckCards,
} from './assistant.booking-steps.helpers';

/**
 * The five-step booking on a phone (390 x 844, touch): no sideways scroll on any step, every control reachable inside
 * the panel's width, and touch-sized targets. Nothing is confirmed here (the desktop spec books).
 */
const noSideways = async (page: Page, where: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `page, ${where}`).toBeLessThanOrEqual(0);
  expect(await page.getByTestId('assistant-body').evaluate((e) => e.scrollWidth - e.clientWidth), `panel body, ${where}`).toBeLessThanOrEqual(0);
  // Nothing inside the form sticks out past the screen.
  const out = await page.getByTestId('assistant-panel').evaluate((root, vw) => {
    const bad: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('button, input, select, p, h3, h4, dd, summary')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) bad.push(`${el.tagName} ${(el.textContent ?? '').trim().slice(0, 30)} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return bad;
  }, 390);
  expect(out, `elements past the edge, ${where}`).toEqual([]);
};

const heights = (loc: import('@playwright/test').Locator) => loc.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));

test.describe('Booking steps on a phone', () => {
  test('all five steps fit 390 px with touch-sized targets', async ({ page }) => {
    await openBooking(page);
    await expect(stepEl(page)).toHaveAttribute('data-step', 'method');
    await noSideways(page, 'step 1');
    for (const h of await heights(field(page, 'sourcingMode').getByTestId('assistant-form-option'))) expect(h).toBeGreaterThanOrEqual(44);
    for (const h of await heights(form(page).getByTestId('assistant-form-next'))) expect(h).toBeGreaterThanOrEqual(44);
    // A missing method is named and also fits.
    await form(page).getByTestId('assistant-form-next').click();
    await expect(field(page, 'sourcingMode').getByTestId('assistant-form-error')).toBeVisible();
    await noSideways(page, 'step 1 with messages');
    // Contract shows no contracts or carriers, only the route.
    await chooseMethod(page, 'Contract');
    await expect(form(page).getByRole('checkbox')).toHaveCount(0);

    await noSideways(page, 'step 2');
    await form(page).getByTestId('assistant-form-next').click();
    await expect(field(page, 'pickup').getByTestId('assistant-form-error')).toBeVisible();
    await noSideways(page, 'step 2 with messages');
    await fillRoute(page, LANE_A.pickup, LANE_A.drop);

    // Step 3: the suggested trucks, touch-sized, nothing sticking out.
    await expect(truckCards(page).first()).toBeVisible();
    await noSideways(page, 'step 3');
    for (const h of await heights(truckCards(page))) expect(h).toBeGreaterThanOrEqual(44);
    await shot(page, 'truck-first/10-phone-trucks', true);
    await chooseTruck(page, LANE_A.truck);

    await form(page).getByTestId('assistant-form-optional').locator('summary').click();
    await noSideways(page, 'step 4 with the optional details open');
    await form(page).getByTestId('assistant-form-submit').click();
    await expect(field(page, 'material').getByTestId('assistant-form-error')).toBeVisible();
    await noSideways(page, 'step 4 with messages');
    await fillDetails(page, { weight: LANE_A.weight });
    for (const h of await heights(field(page, 'pickupDate').getByTestId('assistant-form-option'))) expect(h).toBeGreaterThanOrEqual(44);
    for (const h of await heights(field(page, 'reportingAt').getByTestId('assistant-form-option'))) expect(h).toBeGreaterThanOrEqual(44);
    await expect(carrierRows(page)).toHaveCount(LANE_A.carriers);
    await noSideways(page, 'step 4 contract');
    for (const h of await heights(carrierRows(page).locator('label'))) expect(h).toBeGreaterThanOrEqual(44);
    await tickCarrier(page, 'Kaveri Roadlines');
    // The method can be changed from its answer; the other answers stay.
    await form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Method' }).click();
    await form(page).getByTestId('assistant-form-option').filter({ hasText: /^Broadcast/ }).click();
    // The truck is still suggested for Broadcast: it stays chosen and the card asks to confirm it.
    await expect(stepEl(page)).toHaveAttribute('data-step', 'vehicle');
    await expect(form(page).getByTestId('assistant-form-answer').filter({ hasText: 'Details' })).toBeVisible();
    await noSideways(page, 'step 3 after the method changed');
    await form(page).getByTestId('assistant-form-next').click();
    await expect(stepEl(page)).toHaveAttribute('data-step', 'details');
    await expect(form(page).getByTestId('assistant-form-broadcast-count')).toBeVisible();
    await noSideways(page, 'step 4 broadcast');
    await review(page);

    await noSideways(page, 'step 5');
    const card = actionCard(page);
    for (const id of ['assistant-action-confirm', 'assistant-action-edit', 'assistant-action-cancel']) {
      const b = (await card.getByTestId(id).boundingBox())!;
      expect(b.height, id).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width, id).toBeLessThanOrEqual(391);
    }
    // Edit details brings the form back usable on the phone, with every answer kept.
    await card.getByTestId('assistant-action-edit').click();
    await expect(form(page).getByTestId('assistant-form-answer')).toHaveCount(4);
    await noSideways(page, 'edit');
  });
});
