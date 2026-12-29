import { expect, test } from './helpers';
import { openRow, row, say, signInAndOpen, twoTrips } from './driver.chats.helpers';

test.describe('Driver chats (desktop)', () => {
  test('two trips: separate chats and boxes, a draft per chat, kept over close and reopen', async ({ page, request }) => {
    const t = await twoTrips(request);
    await signInAndOpen(page, t.phone);
    await expect(page.getByTestId('driver-chat-row')).toHaveCount(3);
    await expect(page.getByTestId('assistant-input')).toHaveCount(0);
    await openRow(page, t.a.id);
    await page.getByTestId('assistant-input').fill('draft A');
    await page.getByTestId('assistant-close').click();
    await page.getByTestId('assistant-open').click();
    await expect(page.getByTestId('assistant-input')).toHaveValue('draft A');
    await page.getByTestId('driver-chat-back').click();
    await openRow(page, t.b.id);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
    await say(page, 'show lr');
    await expect(page.getByTestId('driver-chat')).toContainText(`${t.b.number} has no LR yet`);
    await page.getByTestId('driver-chat-back').click();
    await expect(row(page, t.b.id)).toContainText(`${t.b.number} has no LR yet`);
    await openRow(page, t.a.id);
    await expect(page.getByTestId('assistant-input')).toHaveValue('draft A');
    await expect(page.getByTestId('driver-chat')).not.toContainText(t.b.number);
  });
});
