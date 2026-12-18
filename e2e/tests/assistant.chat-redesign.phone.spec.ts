import { USERS, expect, test } from './helpers';
import {
  checkAlignment,
  checkChips,
  checkComposer,
  checkHeader,
  input,
  lastReply,
  noSidewaysScroll,
  openChat,
  panel,
  replies,
  shot,
  type,
  userMessages,
} from './assistant.chat-redesign.helpers';

/** The chat redesign on a phone (390 × 844): the chat fills the screen and nothing scrolls sideways. */
test.describe('Assistant chat redesign on a phone', () => {
  test('shipper: full-screen chat, header, bubbles, pills and composer; typing and More options work', async ({ page }) => {
    await openChat(page);
    const box = (await panel(page).boundingBox())!;
    expect(box.width).toBe(390);
    await checkHeader(page);
    await checkChips(page);
    await checkComposer(page);
    await input(page).fill('first line');
    await input(page).press('Shift+Enter');
    await input(page).pressSequentially('second line');
    await page.getByTestId('assistant-send').click();
    await expect(userMessages(page)).toHaveCount(1);
    await expect(userMessages(page).last()).toContainText('second line');
    await expect(lastReply(page)).not.toHaveAttribute('data-status', 'streaming');
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Anita!');
    await checkAlignment(page);
    await noSidewaysScroll(page);
    await shot(page, '20-phone-shipper');
    const before = await replies(page).count();
    await lastReply(page).getByTestId('assistant-more').click();
    await expect(replies(page)).toHaveCount(before + 1);
    await expect(lastReply(page).getByTestId('assistant-list')).toBeVisible();
    await noSidewaysScroll(page);
    await shot(page, '21-phone-more-options');
  });

  test('carrier: the same look with the carrier menu', async ({ page }) => {
    await openChat(page, USERS.carrier);
    await checkHeader(page);
    await checkChips(page);
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Vijay!');
    await checkAlignment(page);
    await noSidewaysScroll(page);
    await shot(page, '22-phone-carrier');
  });
});
