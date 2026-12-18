import { USERS, asUser, expect, test } from './helpers';
import { book, bookPune, refs } from './trips.helpers';
import { card, lastReply, modeChoice, openChat, skipHistory, type } from './assistant.simple.helpers';
import { expectNoSidewaysScroll, nlShot, settled } from './assistant.nl.helpers';

/** The natural-language chat at phone width (390 px): readable, no sideways scroll, cards and records usable. */
test.describe('NL chat on a phone', () => {
  test('shipper: booking sentence, tracking and a change card fit the width', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await book(anita, await refs(anita));
    await openChat(page);
    await type(page, 'Send 8 tonnes of spices from Chakan Warehouse to Medchal DC tomorrow');
    await skipHistory(page);
    await expect(modeChoice(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await nlShot(page, '20-phone-shipper-method-first');

    await type(page, 'What is Contract Booking?');
    await expect(lastReply(page)).toContainText(/first carrier to accept/i);
    await expectNoSidewaysScroll(page);

    await page.getByTestId('assistant-new-chat').click();
    await type(page, `change the pickup date of ${t.number} to day after tomorrow`);
    await settled(page);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    await expectNoSidewaysScroll(page);
    await nlShot(page, '21-phone-shipper-change-card');
  });

  test('carrier: requests list and the accept card fit the width', async ({ page, request }) => {
    const anita = await asUser(request, USERS.shipperHead);
    const t = await bookPune(anita, await refs(anita));
    await openChat(page, USERS.carrierTraffic);
    await type(page, 'Are there new requests from Pune to Hyderabad?');
    await settled(page);
    await expect(lastReply(page)).toContainText(t.number);
    await expectNoSidewaysScroll(page);
    await nlShot(page, '22-phone-carrier-requests');

    await type(page, `Accept ${t.number}`);
    await settled(page);
    await expect(card(page)).toHaveAttribute('data-status', 'PENDING');
    await expectNoSidewaysScroll(page);
    await nlShot(page, '23-phone-carrier-accept-card');
  });
});
