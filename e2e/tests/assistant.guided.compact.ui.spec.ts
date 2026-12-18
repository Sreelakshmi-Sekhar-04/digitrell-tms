import type { Page } from '@playwright/test';
import { USERS, expect, loginUi, test } from './helpers';
import { pick, typeMenu } from './assistant.menu.helpers';

/**
 * The assistant panel is compact: a fixed type scale, a short header and a one-row composer, one option look, and
 * the booking questions' route fields in view on a laptop (1493 x 718, the user's 1866 px screen at 125% scaling).
 * Also: no sideways scroll at 1440, 1280 x 720, 768 and 390 for both desks.
 */
const panel = (page: Page) => page.getByTestId('assistant-panel');
const lastReply = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]').last();
const shot = (page: Page, name: string) => page.screenshot({ path: `../docs/assistant/screenshots/${name}.png` });
const SCALE = [10, 11, 12, 12.5, 13, 14, 15, 16, 18, 20];

async function open(page: Page, user = USERS.demoHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  await expect(lastReply(page)).toContainText('What can I help you with today?');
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
    console.log(`MEASURED header ${header.height}, composer ${composer.height}`);
    expect(header.height).toBeLessThanOrEqual(76); // title and the online line
    expect(composer.height).toBeLessThanOrEqual(100); // two rows: full-width text box, toolbar below
    const box = (await panel(page).locator('> div').first().boundingBox())!;
    expect(box.width).toBeLessThanOrEqual(960);
    // Header plus composer (with its padding) stay under a third of the 718 px viewport (the title bar has two lines).
    const wrap = (await page.getByTestId('assistant-composer').locator('..').boundingBox())!;
    expect(header.height + wrap.height).toBeLessThanOrEqual(200);

    // The composer is two rows: the text box, then the toolbar where attach, mic and send share a centre line.
    const centre = async (id: string) => {
      const b = await page.getByTestId(id).boundingBox();
      return b ? b.y + b.height / 2 : null;
    };
    expect((await centre('assistant-input'))!).toBeLessThan((await centre('assistant-send'))!);
    const mid = (await centre('assistant-send'))!;
    for (const id of ['assistant-attach', 'assistant-mic']) expect(Math.abs((await centre(id))! - mid)).toBeLessThanOrEqual(1.5);

    await shot(page, '30-after-welcome-laptop');
    console.log(`MEASURED ${`header ${header.height}, composer ${composer.height}, header+composer area ${header.height + wrap.height}, panel ${box.width}x${box.height}`}`);

    // The title is 16, the input 14.
    expect(await page.locator('#assistant-title').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
    expect(await page.getByTestId('assistant-input').evaluate((e) => getComputedStyle(e).fontSize)).toBe('14px');

    // A guided reply: text 14 with a 1.45 line height; choices 12.5 and 26-37 px tall with a mouse.
    await pick(page, 'View shipments');
    const text = lastReply(page).locator('p').first();
    expect(await text.evaluate((e) => getComputedStyle(e).fontSize)).toBe('14px');
    expect(await text.evaluate((e) => parseFloat(getComputedStyle(e).lineHeight) / parseFloat(getComputedStyle(e).fontSize))).toBeCloseTo(1.45, 1);
    const options = lastReply(page).getByTestId('assistant-chip');
    expect(await options.first().evaluate((e) => getComputedStyle(e).fontSize)).toBe('12.5px');
    const heights = await options.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of heights) {
      expect(h).toBeGreaterThanOrEqual(26);
      expect(h).toBeLessThanOrEqual(37); // pills about 28 px, shipment rows a little taller
    }
    // Messages sit about 12 px apart (the space between one message's bottom and the next one's top).
    const boxes = await page.locator('[data-testid="assistant-message"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
    expect(boxes.length).toBeGreaterThan(2);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.top - boxes[i - 1]!.bottom).toBeLessThanOrEqual(16);

    // Nothing sits between the steps (no 11.5, 13.5, 17, 22).
    for (const size of await fontSizes(page)) expect(SCALE).toContain(size);
  });

  test('Book a shipment: the mode choice first, the route in view without scrolling', async ({ page }) => {
    await open(page);
    await pick(page, 'Book a shipment');
    const body = (await page.getByTestId('assistant-body').boundingBox())!;
    const inView = async (box: { y: number; height: number } | null) => {
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(body.y - 1);
      expect(box!.y + box!.height).toBeLessThanOrEqual(body.y + body.height + 1);
    };
    // With history the suggestions come first; New shipment goes on to the mode choice.
    const mode = page.getByTestId('assistant-mode-choice').last();
    const newShipment = lastReply(page).getByTestId('assistant-chip').filter({ hasText: 'New shipment' });
    await expect(mode.or(newShipment).first()).toBeVisible();
    if (await newShipment.count()) await newShipment.click();
    await expect(mode).toBeVisible();
    await inView(await mode.getByTestId('assistant-chip').first().boundingBox());
    await mode.getByTestId('assistant-chip').filter({ hasText: /^Broadcast Booking/ }).click();
    const route = page.locator('[data-testid="assistant-group"][data-group="trip"]:not([aria-disabled="true"])').last();
    await expect(route).toBeVisible();
    for (const id of ['assistant-route-pickup', 'assistant-route-drop']) await inView(await route.getByTestId(id).boundingBox());
    // The mode choices share the one pill height (about 28 px with a mouse).
    const pill = await mode.getByTestId('assistant-chip').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of pill) expect(Math.abs(h - pill[0]!)).toBeLessThanOrEqual(1);
    expect(pill[0]).toBeGreaterThanOrEqual(26);
    expect(pill[0]).toBeLessThanOrEqual(37);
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

    test('shipper: welcome, a list and the booking questions', async ({ page }) => {
      await open(page);
      await noOverflow(page);
      await pick(page, 'View shipments');
      await noOverflow(page);
      // The header has no Main menu button: typing "menu" shows the menu.
      await typeMenu(page);
      await pick(page, 'Book a shipment');
      await expect(page.getByTestId('assistant-mode-choice').or(page.getByTestId('assistant-chip').filter({ hasText: 'New shipment' })).first()).toBeVisible();
      await noOverflow(page);
    });

    test('carrier: welcome, a list and the fleet', async ({ page }) => {
      await open(page, USERS.carrier);
      await noOverflow(page);
      await pick(page, 'View shipments');
      await noOverflow(page);
      await typeMenu(page);
      await pick(page, 'Fleet availability');
      await noOverflow(page);
    });
  });
}
