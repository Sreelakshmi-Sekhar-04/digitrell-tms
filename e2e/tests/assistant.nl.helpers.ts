import type { Page, Request } from '@playwright/test';
import { expect } from './helpers';
import { input, lastReply, panel } from './assistant.simple.helpers';

export const NL_SHOTS = '../docs/assistant/screenshots/nl';
export const nlShot = (page: Page, name: string) => panel(page).screenshot({ path: `${NL_SHOTS}/${name}.png` });

/** The reply is finished (no typing bubble) and the composer is ready again. */
export async function settled(page: Page) {
  await expect(lastReply(page)).not.toHaveAttribute('data-status', 'streaming');
  await expect(page.getByTestId('assistant-typing')).toHaveCount(0);
  await expect(input(page)).toBeEnabled();
}

/** Bodies of every POST /assistant/understand the page makes, and every confirm call. */
export function watchNl(page: Page) {
  const understand: { message: string; conversationId?: string; source?: string; focus?: string }[] = [];
  const confirms: string[] = [];
  page.on('request', (r: Request) => {
    if (r.method() !== 'POST') return;
    if (r.url().endsWith('/assistant/understand')) understand.push(r.postDataJSON());
    if (/\/assistant\/actions\/[^/]+\/confirm$/.test(r.url())) confirms.push(r.url());
  });
  return { understand, confirms };
}

/** No sideways scroll: neither the page nor the chat panel is wider than what is shown. */
export async function expectNoSidewaysScroll(page: Page) {
  const wide = await page.evaluate(() => {
    const p = document.querySelector('[data-testid="assistant-panel"]') as HTMLElement | null;
    const b = document.querySelector('[data-testid="assistant-body"]') as HTMLElement | null;
    return {
      page: document.documentElement.scrollWidth - window.innerWidth,
      panel: p ? p.scrollWidth - p.clientWidth : 0,
      body: b ? b.scrollWidth - b.clientWidth : 0,
    };
  });
  expect(wide.page, 'page scrolls sideways').toBeLessThanOrEqual(1);
  expect(wide.panel, 'panel scrolls sideways').toBeLessThanOrEqual(1);
  expect(wide.body, 'chat body scrolls sideways').toBeLessThanOrEqual(1);
}
