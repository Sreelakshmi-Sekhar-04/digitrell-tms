import { USERS, expect, test } from './helpers';
import { beginBooking, card, chooseMode, fillTrip, lastReply, openChat, pastShipment, tripForm } from './assistant.simple.helpers';
import { captureFlow } from './assistant.simple.screens';

/** The simple booking flow on a 390-wide phone: the one trip form fits, the inputs are reachable, and the pictures are kept. */
test.describe('Simple booking on a phone (390 x 844)', () => {
  test('the trip form fits the screen, with no sideways scroll, and the flow reaches the review card', async ({ page, request }) => {
    await pastShipment(request);
    await openChat(page, USERS.shipperHead);
    await beginBooking(page);
    await chooseMode(page, 'Broadcast');
    const form = tripForm(page);
    for (const id of ['assistant-route-pickup', 'assistant-route-drop', 'assistant-date', 'assistant-field-material', 'assistant-field-packageQty', 'assistant-field-weight', 'assistant-group-ok']) {
      await form.getByTestId(id).scrollIntoViewIfNeeded();
      const box = (await form.getByTestId(id).boundingBox())!;
      expect(box.x, id).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, id).toBeLessThanOrEqual(390);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(await form.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    await fillTrip(page, {});
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over).toBeLessThanOrEqual(0);
    await expect(card(page)).toBeVisible();
    await expect(lastReply(page)).toContainText('Nothing is booked until then');
  });

  test('the flow, step by step, phone', async ({ page, request }) => {
    await pastShipment(request);
    await captureFlow(page, 'phone-390');
  });
});
