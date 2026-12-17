import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';

/**
 * The assistant panel is compact: a fixed type scale, a short header and a one-row composer, one option look, and
 * the booking form's Route fields in view on a laptop (1493 x 718, the user's 1866 px screen at 125% scaling).
 * Also: no sideways scroll at 1440, 1280 x 720, 768 and 390 for both desks.
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
const SCALE = [11, 12, 13, 14, 15, 16, 18, 20];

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
    for (const id of ['assistant-attach', 'assistant-send']) expect(Math.abs((await centre(id))! - mid)).toBeLessThanOrEqual(1.5);

    await shot(page, '30-after-welcome-laptop');
    console.log(`MEASURED ${`header ${header.height}, composer ${composer.height}, header+composer area ${header.height + wrap.height}, panel ${box.width}x${box.height}`}`);

    // Welcome: title 18, welcome heading 20, options 13.
    expect(await page.locator('#assistant-title').evaluate((e) => getComputedStyle(e).fontSize)).toBe('18px');
    expect(await page.getByTestId('assistant-empty').locator('h3').evaluate((e) => getComputedStyle(e).fontSize)).toBe('20px');
    expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('14px');

    // A guided reply: text 14 with a 1.5 line height; options 13 and 32-34 px tall with a mouse.
    await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    const text = lastReply(page).locator('p').first();
    expect(await text.evaluate((e) => getComputedStyle(e).fontSize)).toBe('14px');
    expect(await text.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(1.5, 1);
    const options = lastReply(page).getByTestId('assistant-guide-option');
    expect(await options.first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('13px');
    const heights = await options.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(31.5);
      expect(h).toBeLessThanOrEqual(34.5);
    }
    // Message gaps are about 12 px.
    const list = page.getByTestId('assistant-messages');
    expect(await list.evaluate((e) => parseFloat(getComputedStyle(e).rowGap))).toBeLessThanOrEqual(12);

    // Nothing sits between the steps (no 11.5, 12.5, 13.5, 17, 22).
    for (const size of await fontSizes(page)) expect(SCALE).toContain(size);
  });

  test('Book a shipment: shortcuts first, Route in view without scrolling, links after the form', async ({ page }) => {
    await open(page);
    await page.getByTestId('assistant-starter').filter({ hasText: 'Book a shipment' }).click();
    const form = lastReply(page).getByTestId('assistant-form');
    await expect(form).toBeVisible();
    // The method card comes first and is in view; Broadcast moves on to the route card.
    const method = (await form.locator('[data-field="sourcingMode"]').boundingBox())!;
    const first = (await page.getByTestId('assistant-body').boundingBox())!;
    expect(method.y).toBeGreaterThanOrEqual(first.y - 1);
    expect(method.y + method.height).toBeLessThanOrEqual(first.y + first.height + 1);
    await form.locator('[data-field="sourcingMode"]').getByRole('button', { name: /^Broadcast/ }).click();
    await expect(form.getByTestId('assistant-form-step')).toHaveAttribute('data-step', 'route');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    for (const key of ['pickup', 'drop']) {
      const f = (await form.locator(`[data-field="${key}"]`).boundingBox())!;
      expect(f.y).toBeGreaterThanOrEqual(body.y - 1);
      expect(f.y + f.height).toBeLessThanOrEqual(body.y + body.height + 1);
    }
    // Order: the labelled repeat row, then the form, then the page link and Main menu.
    const recent = lastReply(page).getByTestId('assistant-guide-recent');
    if (await recent.count()) {
      await expect(recent).toContainText('Repeat a recent shipment');
      expect((await recent.boundingBox())!.y).toBeLessThan((await form.boundingBox())!.y);
    }
    const link = lastReply(page).getByTestId('assistant-guide-link');
    const menuChip = lastReply(page).getByTestId('assistant-guide-nav').filter({ hasText: 'Main menu' });
    expect((await link.boundingBox())!.y).toBeGreaterThan((await form.boundingBox())!.y);
    expect((await menuChip.boundingBox())!.y).toBeGreaterThan((await form.boundingBox())!.y);
    // The form's options share the one option height (32-34 px with a mouse).
    for (const h of await form.getByTestId('assistant-form-option').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) {
      expect(h).toBeGreaterThanOrEqual(31.5);
      expect(h).toBeLessThanOrEqual(34.5);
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

    test('shipper: welcome, a list and the booking form', async ({ page }) => {
      await open(page);
      await noOverflow(page);
      await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
      // The header has no Main menu button any more: typing "menu" shows the menu.
      await page.getByTestId('assistant-input').fill('menu');
      await page.getByTestId('assistant-input').press('Enter');
      await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Book a shipment' }).click();
      await expect(lastReply(page).getByTestId('assistant-form')).toBeVisible();
      await noOverflow(page);
    });

    test('carrier: welcome, a list and the fleet', async ({ page }) => {
      await open(page, USERS.carrier);
      await noOverflow(page);
      await page.getByTestId('assistant-starter').filter({ hasText: 'View shipments' }).click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
      // The header has no Main menu button any more: typing "menu" shows the menu.
      await page.getByTestId('assistant-input').fill('menu');
      await page.getByTestId('assistant-input').press('Enter');
      await lastReply(page).getByTestId('assistant-guide-option').filter({ hasText: 'Fleet' }).click();
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await noOverflow(page);
    });
  });
}
