import type { Page } from '@playwright/test';
import { expect, test } from './helpers';
import { LANE_A, card, chooseMode, fillTrip, lastReply, modeChoice, openBooking, shot, tripForm } from './assistant.booking-steps.helpers';

/**
 * The booking on a phone (390 x 844, touch): no sideways scroll on any step, every control reachable inside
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

test.describe('Booking on a phone', () => {
  test('every block fits 390 px with touch-sized targets', async ({ page }) => {
    await openBooking(page);
    await noSideways(page, 'mode choice');
    for (const h of await heights(modeChoice(page).getByTestId('assistant-chip'))) expect(h).toBeGreaterThanOrEqual(36);
    await chooseMode(page, 'Contract');

    // The one trip form: every field and Continue inside the width; missing answers keep Continue disabled.
    const form = tripForm(page);
    await noSideways(page, 'trip form');
    await expect(form.getByTestId('assistant-group-ok')).toBeDisabled();
    for (const id of ['assistant-route-pickup', 'assistant-route-drop', 'assistant-date', 'assistant-field-material', 'assistant-field-weight'])
      for (const h of await heights(form.getByTestId(id))) expect(h, id).toBeGreaterThanOrEqual(40);
    for (const h of await heights(form.getByTestId('assistant-slot'))) expect(h).toBeGreaterThanOrEqual(36);
    await shot(page, 'simple-booking-phone-slots');
    await fillTrip(page, { pickup: LANE_A.pickup, drop: LANE_A.drop, material: 'Wheat atta', weight: LANE_A.weight });

    // Review card: its buttons are touch-sized and inside the screen.
    await expect(card(page)).toBeVisible();
    await noSideways(page, 'review');
    for (const id of ['assistant-action-confirm', 'assistant-action-edit', 'assistant-action-cancel']) {
      const b = (await card(page).getByTestId(id).boundingBox())!;
      expect(b.height, id).toBeGreaterThanOrEqual(36);
      expect(b.x + b.width, id).toBeLessThanOrEqual(391);
    }
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
  });
});
