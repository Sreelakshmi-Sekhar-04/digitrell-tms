import { expect, test } from './helpers';
import { chatShot, noSideScroll, openRow, row, say, signInAndOpen, twoTrips } from './driver.chats.helpers';
import { db } from './driver.notify.helpers';

// The driver's chats on a 390 px phone: a list first, then one chat per trip with its own text box.
test.use({ allowedConsole: /status of 404/ }); // 404 = a trip taken off the driver

test.describe('Driver chats (phone)', () => {
  test('list, a chat per trip, drafts, typed words stay on their trip, and a refresh', async ({ page, request }) => {
    test.setTimeout(150_000);
    const t = await twoTrips(request);
    await signInAndOpen(page, t.phone);
    const rows = page.getByTestId('driver-chat-row');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveAttribute('data-chat', 'general');
    await expect(rows.nth(1)).toHaveAttribute('data-chat', t.a.id);
    await expect(page.getByTestId('assistant-input')).toHaveCount(0);
    await expect(row(page, t.a.id)).toContainText('Ready for pickup');
    await expect(row(page, t.a.id)).toContainText('Needs action');
    await expect(row(page, t.a.id).getByTestId('driver-chat-unread')).toHaveText('2');
    await expect(row(page, t.b.id).getByTestId('driver-chat-unread')).toHaveText('1');
    await noSideScroll(page);
    await chatShot(page, 'driver-chats-list');

    // One trip's chat: header, only its messages, its steps, its own box.
    await openRow(page, t.a.id);
    const header = page.getByTestId('driver-chat-header');
    const chat = page.getByTestId('driver-chat');
    await expect(header).toContainText(t.a.number);
    await expect(header).toContainText('Pune → Hyderabad');
    await expect(header).toContainText('Ready for pickup');
    await expect(page.getByTestId('driver-chat-header-docs')).toBeVisible();
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible();
    await expect(chat).not.toContainText(t.b.number);
    await expect(page.getByTestId('assistant-input')).toBeInViewport();
    for (const id of ['driver-chat-back', 'driver-chat-header-docs']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    await noSideScroll(page);
    await chatShot(page, 'driver-chats-trip');
    await page.getByTestId('assistant-input').fill('half typed for A');
    await page.getByTestId('driver-chat-back').click();
    await expect(page.getByTestId('assistant-input')).toHaveCount(0);
    await expect(row(page, t.a.id).getByTestId('driver-chat-unread')).toHaveCount(0);
    await expect(row(page, t.b.id).getByTestId('driver-chat-unread')).toHaveText('1');

    // The other chat has its own draft; typed words act on that trip only.
    await openRow(page, t.b.id);
    await expect(page.getByTestId('assistant-input')).toHaveValue('');
    await say(page, 'loaded');
    await expect(chat).toContainText('You cannot do "Loaded" right now');
    await expect(chat).toContainText(`${t.b.number}: Pune`);
    await expect(chat).not.toContainText(t.a.number);
    await say(page, `${t.a.number} reached pickup`);
    await expect(chat).toContainText(`That names ${t.a.number}, and this is the ${t.b.number} chat. I have not changed anything.`);
    await page.getByTestId('assistant-input').fill('half typed for B');
    await page.getByTestId('driver-chat-open-other').click();
    await expect(header).toContainText(t.a.number);
    await expect(page.getByTestId('assistant-input')).toHaveValue('half typed for A');
    await chatShot(page, 'driver-chats-draft-kept');
    await expect(chat.getByTestId('step-reachedPickup')).toBeVisible(); // nothing was recorded

    // A refresh keeps the open chat, its messages and both drafts.
    await page.reload();
    await expect(header).toContainText(t.a.number);
    await expect(page.getByTestId('assistant-input')).toHaveValue('half typed for A');
    await expect(chat).toContainText('The LR is ready.');
    await page.getByTestId('driver-chat-back').click();
    await openRow(page, t.b.id);
    await expect(page.getByTestId('assistant-input')).toHaveValue('half typed for B');
    await expect(chat).toContainText('You cannot do "Loaded" right now');

    // General: with two active trips an update asks which one, and "hi" keeps every chat.
    await page.getByTestId('driver-chat-back').click();
    await openRow(page, 'general');
    await say(page, 'hi');
    await say(page, 'reached pickup');
    await expect(page.getByTestId('driver-which').getByRole('button')).toHaveCount(2);
    await page.getByTestId('driver-which').getByRole('button', { name: new RegExp(t.a.number) }).click();
    await expect(header).toContainText(t.a.number);
    await expect(chat).toContainText('Done. Your transporter and the shipper are told.');
    await expect(chat.getByTestId('step-loaded')).toBeVisible();
    await page.getByTestId('driver-chat-back').click();
    await openRow(page, t.b.id);
    await expect(chat).toContainText('You cannot do "Loaded" right now');
    await expect(page.getByTestId('assistant-input')).toHaveValue('half typed for B');
    await page.getByTestId('driver-chat-back').click();

    // A notice for a closed chat is counted on its row and read when it is opened.
    expect((await t.vijay.post(`/carrier/loads/${t.a.id}/events`, { type: 'LOADED', eta: new Date(Date.now() + 86400_000).toISOString() })).status()).toBe(200);
    await expect(row(page, t.a.id).getByTestId('driver-chat-unread')).toHaveText('1', { timeout: 60_000 });
    await expect(row(page, t.a.id)).toContainText('Your transporter marked the truck loaded.');
    await openRow(page, t.a.id);
    await expect(chat.getByTestId('step-reachedDrop')).toBeVisible();
    await page.getByTestId('driver-chat-back').click();
    await expect(row(page, t.a.id).getByTestId('driver-chat-unread')).toHaveCount(0);

    // A trip handed to another driver stays readable, with no steps.
    db(`await p.trip.update({where:{id:'${t.b.id}'},data:{driverId:'${t.otherDriverId}'}})`);
    await openRow(page, t.b.id);
    await expect(page.getByTestId('driver-chat-header-docs')).toHaveCount(0);
    await expect(chat.getByTestId('step-reachedPickup')).toHaveCount(0);
    await expect(chat).toContainText('You cannot do "Loaded" right now');
    await say(page, 'loaded');
    await expect(chat).toContainText(`${t.b.number} is not one of your trips any more`);
    await noSideScroll(page);

    // Signing out leaves nothing of the chat in the tab.
    await page.getByTestId('assistant-close').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/driver\/login$/);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('assistant.chat.')))).toEqual([]);
  });
});
