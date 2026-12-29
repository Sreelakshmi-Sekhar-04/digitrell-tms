import type { Page } from '@playwright/test';
import { USERS, expect, test } from './helpers';
import { LANE_A } from './assistant.booking-steps.helpers';
import * as chat from './chat.helpers';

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

test.describe('Booking on a phone', () => {
  test('the five questions and the card fit 390 px with touch-sized targets', async ({ page }) => {
    const targets = async (loc: import('@playwright/test').Locator, where: string) => {
      await expect(loc.first()).toBeVisible();
      for (const h of await heights(loc)) expect(h, where).toBeGreaterThanOrEqual(44);
    };
    const choices = () => chat.lastReply(page).locator('[data-testid="assistant-chip"], [data-testid="assistant-more"]');
    await chat.startBooking(page, USERS.shipperHead);
    await targets(choices(), 'pickup');
    await noSideways(page, 'pickup');
    await chat.choose(page, LANE_A.pickup);
    await targets(choices(), 'drop');
    await noSideways(page, 'drop');
    await chat.choose(page, LANE_A.drop);
    await noSideways(page, 'material');
    await chat.say(page, 'Wheat atta');
    await noSideways(page, 'weight');
    await chat.say(page, '14 tonnes');
    await targets(chat.lastReply(page).locator('[data-testid="assistant-picker"], [data-testid="assistant-picker-ok"]'), 'pickup time');
    await noSideways(page, 'pickup time');
    await chat.lastReply(page).getByTestId('assistant-picker-ok').click();
    const card = chat.summary(page);
    await expect(card).toHaveAttribute('data-status', 'PENDING');
    await noSideways(page, 'card');
    await chat.useMode(page, 'Contract');
    await targets(chat.askedCarriers(page).getByTestId('assistant-carrier-option'), 'carriers');
    for (const id of ['assistant-action-confirm', 'assistant-action-edit', 'assistant-action-cancel']) {
      const b = (await card.getByTestId(id).boundingBox())!;
      expect(b.height, id).toBeGreaterThanOrEqual(44);
      expect(b.x + b.width, id).toBeLessThanOrEqual(391);
    }
    await card.locator('[data-testid="summary-edit"][data-key="weight"]').first().click();
    await expect(card.getByTestId('summary-editor')).toBeVisible();
    await noSideways(page, 'editing a line');
  });
});
