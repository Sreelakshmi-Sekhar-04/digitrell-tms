import type { Page } from '@playwright/test';
import { quietNotices } from './assistant.chat.helpers';
import { USERS, asUser, expect, loginUi, test } from './helpers';

/** By shipment view: groups sit under day headings by their latest message; a chat splits its messages by day (India time). */
const IST_DAY = (offset: number) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const at = (offset: number, hhmm = '10:00') => new Date(`${IST_DAY(offset)}T${hhmm}:00+05:30`).toISOString();
const msg = (id: string, content: string, when: string) => ({ id, role: 'assistant', content, status: 'done', trips: [], at: when, keepLive: true });

async function seed(page: Page, request: Parameters<typeof asUser>[0]) {
  const ids = (await (await (await asUser(request, USERS.shipperHead)).get('/auth/me')).json()).user.id as string;
  const messages = [
    msg('d1', '**SH-90001** accepted', at(-3)),
    msg('d2', '**SH-90001** assigned', at(-3, '16:00')),
    msg('d3', '**SH-90001** delivered', at(0, '09:00')),
    msg('d4', '**SH-90002** new quote', at(-1)),
  ];
  // Before the app starts (the page being left writes its own snapshot as it unloads).
  await page.addInitScript(
    ([uid, m]) => {
      if (sessionStorage.getItem('seeded-groups')) return;
      sessionStorage.setItem('seeded-groups', '1');
      sessionStorage.setItem(`assistant.chat.v1.shipper.${uid}`, JSON.stringify({ v: 1, conversationId: null, open: true, draft: '', messages: m, talk: null }));
      localStorage.setItem('assistant.view', 'shipment');
    },
    [ids, messages] as const,
  );
  await page.goto('/');
}

test('By shipment: groups under Today / Yesterday headings, a chat splits its messages by day', async ({ page, request }) => {
  await quietNotices(page); // a real notice would be a newer group than the seeded ones
  await loginUi(page, USERS.shipperHead, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  await seed(page, request);
  await expect.poll(async () => (await page.getByTestId('assistant-groups').isVisible()) || (await page.getByTestId('assistant-open').isVisible()), { timeout: 30_000 }).toBe(true);
  if (!(await page.getByTestId('assistant-groups').isVisible())) await page.getByTestId('assistant-open').click();
  await expect(page.getByTestId('assistant-groups')).toBeVisible({ timeout: 30_000 });
  const days = page.getByTestId('assistant-group-day');
  await expect(days).toHaveCount(2);
  await expect(days.nth(0)).toHaveAttribute('aria-label', 'Today');
  await expect(days.nth(0)).toContainText('SH-90001');
  await expect(days.nth(1)).toHaveAttribute('aria-label', 'Yesterday');
  await expect(days.nth(1)).toContainText('SH-90002');
  await days.nth(0).getByTestId('assistant-group').getByRole('button').first().click();
  const open = page.getByTestId('assistant-chat-messages');
  const dividers = open.getByTestId('assistant-group-divider');
  await expect(dividers).toHaveCount(2); // the older day, then Today
  await expect(dividers.nth(1)).toHaveAttribute('aria-label', 'Today');
  await expect(dividers.nth(0)).not.toHaveAttribute('aria-label', 'Today');
  await page.screenshot({ path: 'test-results/shots/groups-days-1440.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); // no sideways scroll
  await page.screenshot({ path: 'test-results/shots/groups-days-390.png' });
});
