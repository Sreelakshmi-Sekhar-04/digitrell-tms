import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { choice, expand, lastReply, settled, quietNotices } from './assistant.chat.helpers';

/**
 * The assistant panel is compact: a fixed type scale, a short header and a one-row composer, one option look, and
 * the first booking question in view on a laptop (1493 x 718, the user's 1866 px screen at 125% scaling).
 * Also: no sideways scroll at 1440, 1280 x 720, 768 and 390 for both desks.
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
/** The sizes of constants/assistant.styles.ts (time 10 up to title 14), and 16 for the chat's emoji and icons. */
const SCALE = [10, 11, 11.5, 12, 12.5, 13, 13.5, 14, 16];

async function open(page: Page, user = USERS.demoHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
}

/** Every font size used by text inside the panel. */
const fontSizes = (page: Page) =>
  panel(page).evaluate((root) => {
    const sizes = new Set<number>();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !(n.textContent ?? '').trim()) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue; // sr-only text
      sizes.add(parseFloat(cs.fontSize));
    }
    return [...sizes].sort((a, b) => a - b);
  });

const noOverflow = async (page: Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const body = page.getByTestId('assistant-body');
  expect(await body.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
};

test.beforeEach(async ({ page }) => {
  await quietNotices(page);
});

test.describe('Assistant is compact (1493 x 718)', () => {
  test.use({ viewport: { width: 1493, height: 718 } });

  test('type scale, header and composer heights, option look', async ({ page }) => {
    await open(page);
    const header = (await page.getByTestId('assistant-header').boundingBox())!;
    const composer = (await page.getByTestId('assistant-composer').boundingBox())!;
    expect(header.height).toBeLessThanOrEqual(52);
    expect(composer.height).toBeLessThanOrEqual(100); // two rows: full-width text box, toolbar below
    const box = (await panel(page).locator('> div').first().boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(960);
    // Header plus composer (with its padding) are about a sixth of the panel, not 200 of 660 px.
    const wrap = (await page.getByTestId('assistant-composer').locator('..').boundingBox())!;
    expect(header.height + wrap.height).toBeLessThanOrEqual(120);

    // The composer is one centred row: attach, input, mic, send share a centre line.
    const centre = async (id: string) => {
      const b = await page.getByTestId(id).boundingBox();
      return b ? b.y + b.height / 2 : null;
    };
    const mid = (await centre('assistant-input'))!;
    for (const id of ['assistant-attach', 'assistant-send']) expect(Math.abs((await centre(id))! - mid)).toBeLessThanOrEqual(2);

    await shot(page, '30-after-welcome-laptop');
    console.log(`MEASURED ${`header ${header.height}, composer ${composer.height}, header+composer area ${header.height + wrap.height}, panel ${box.width}x${box.height}`}`);

    // Title 14, greeting 12.5, message box 13.5.
    expect(await page.locator('#assistant-title').evaluate((e) => getComputedStyle(e).fontSize)).toBe('14px');
    expect(await page.getByTestId('assistant-empty').locator('p').first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('12.5px');
    expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('13.5px');

    // A guided reply: text 12.5 with a 1.4 line height; choices 12.5 and 28-30 px tall with a mouse.
    await expand(page);
    await choice(page, 'View shipments').click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const text = lastReply(page).locator('p').first();
    expect(await text.evaluate((e) => getComputedStyle(e).fontSize)).toBe('12.5px');
    expect(await text.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(1.4, 1);
    const options = lastReply(page).getByTestId('assistant-chip');
    expect(await options.first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('12.5px');
    const heights = await options.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(27.5);
      expect(h).toBeLessThanOrEqual(30.5);
    }
    // Message gaps are about 12 px.
    const boxes = await page.getByTestId('assistant-message').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((b) => ({ top: b.top, bottom: b.bottom })));
    expect(boxes.length).toBeGreaterThan(1);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].top - boxes[i - 1].bottom).toBeLessThanOrEqual(12.5);

    // Nothing sits between the steps (no 11.5, 12.5, 13.5, 17, 22).
    for (const size of await fontSizes(page)) expect(SCALE).toContain(size);
  });

  test('Book a shipment: the first question and its choices are in view without scrolling', async ({ page }) => {
    await open(page);
    await page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).click();
    await expect(lastReply(page)).toContainText('Pickup from?');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    const reply = (await lastReply(page).boundingBox())!;
    expect(reply.y).toBeGreaterThanOrEqual(body.y - 1);
    expect(reply.y + reply.height).toBeLessThanOrEqual(body.y + body.height + 1);
    for (const h of await lastReply(page).getByTestId('assistant-chip').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(h).toBeGreaterThanOrEqual(27.5);
      expect(h).toBeLessThanOrEqual(30.5);
    }
    for (const size of await fontSizes(page)) expect(SCALE).toContain(size);
    await shot(page, '30-after-booking-laptop');
  });
});

for (const [w, h] of [
  [1440, 900],
  [1280, 720],
  [768, 1024],
  [390, 844],
] as const) {
  test.describe(`No sideways scroll at ${w} x ${h}`, () => {
    test.use({ viewport: { width: w, height: h } });

    test('shipper: welcome, a list and a booking question', async ({ page }) => {
      await open(page);
      await noOverflow(page);
      await expand(page);
      await noOverflow(page);
      await choice(page, 'View shipments').click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
      await page.getByTestId('assistant-menu').click();
      // The main menu again: the notice about updates may have arrived under the list meanwhile.
      await page.getByTestId('assistant-menu').click();
      await page.getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).last().click();
      await expect(lastReply(page)).toContainText('Pickup from?');
      await settled(page);
      await noOverflow(page);
    });

    test('carrier: welcome, a list and the fleet', async ({ page }) => {
      await open(page, USERS.carrier);
      await noOverflow(page);
      await expand(page);
      await noOverflow(page);
      await choice(page, 'View shipments').click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
      await page.getByTestId('assistant-menu').click();
      await settled(page);
      await choice(page, 'Fleet availability').click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
    });
  });
}
