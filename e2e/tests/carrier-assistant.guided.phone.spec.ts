import type { Page } from '@playwright/test';
import { USERS, asUser, expect, test } from './helpers';
import { bookPune, refs } from './trips.helpers';
import { choose, detail, lastReply, openAssistant } from './chat.helpers';

/** The carrier's click-first assistant on a phone (390 × 844): no sideways scroll, menu, lists and cards fit. */
const noOverflow = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });

test.describe('Carrier guided assistant on a phone', () => {
  test('menu, a shipment list and a shipment card fit the screen', async ({ page, request }) => {
    // A shipment of the carrier's own, so the list is never empty.
    const anita = await asUser(request, USERS.shipperHead);
    await bookPune(anita, await refs(anita));
    await openAssistant(page, USERS.carrier);
    await expect(page.getByTestId('assistant-chip')).toHaveCount(2); // two choices, the rest behind More options
    await noOverflow(page);
    await shot(page, '46-carrier-phone-welcome');

    await choose(page, 'View shipments');
    await choose(page, 'All');
    const first = lastReply(page).getByTestId('assistant-chip').filter({ hasText: /SH-\d+/ }).first();
    await expect(first).toBeVisible();
    await noOverflow(page);
    await first.click();
    await expect(detail(page)).toBeVisible();
    await noOverflow(page);
    await shot(page, '47-carrier-phone-shipment');
  });
});
