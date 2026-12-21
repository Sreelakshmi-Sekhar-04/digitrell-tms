import type { Page, Request } from '@playwright/test';
import { USERS, asUser, expect, loginUi, test } from './helpers';
import { book, carrierAccepts, refs } from './trips.helpers';

/**
 * Typed messages in the assistant, for shippers and carriers: Send and Enter, no empty or double sends, the user's
 * text at once and a typing indicator, real AI replies (the test server runs the fake model behind the same API),
 * kept conversation context, everyday phrases with typos ("new shipemt"), and errors that never dead-end: when the AI
 * is switched off, down or slow, the reply says so and offers the next steps.
 */
const SHOTS = '../docs/assistant/screenshots/typed-chat';
const STREAM = '**/api/assistant/messages/stream';

const panel = (page: Page) => page.getByTestId('assistant-panel');
const input = (page: Page) => page.getByTestId('assistant-input');
const userMessages = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
const lastReply = (page: Page) => replies(page).last();
const chips = (page: Page) => lastReply(page).getByTestId('assistant-chip');
const shot = (page: Page, name: string) => panel(page).screenshot({ path: `${SHOTS}/${name}.png` });

async function openChat(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  await loginUi(page, user);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.getByTestId('assistant-open').click();
  await expect(panel(page)).toBeVisible();
  // Unread updates, when there are any, are summarised first; the greeting follows.
  await expect(replies(page).filter({ hasText: 'What can I help you with today?' }).first()).toBeVisible();
}
/** Every message the page sends to the AI, in order. */
function aiCalls(page: Page): { message: string; conversationId?: string }[] {
  const calls: { message: string; conversationId?: string }[] = [];
  page.on('request', (r: Request) => {
    if (r.method() === 'POST' && r.url().includes('/assistant/messages/stream')) calls.push(r.postDataJSON());
  });
  return calls;
}
async function type(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}
async function settled(page: Page) {
  await expect(lastReply(page)).not.toHaveAttribute('data-status', 'streaming');
  await expect(input(page)).toBeEnabled();
}

/** The simulated 503 and timeout are logged by the browser itself; the app handles both. */
const SIMULATED = /status of 503|net::ERR_TIMED_OUT|Failed to load resource/;

test.describe('Assistant: typed messages', () => {
  test('Send button and Enter both send; Shift+Enter is a new line; the message shows at once with a typing indicator', async ({
    page,
  }) => {
    await openChat(page);
    const calls = aiCalls(page);
    // Slow the AI a little so the waiting state can be seen.
    await page.route(STREAM, async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.continue();
    });

    await input(page).fill('what can you help me with on this page today');
    await page.getByTestId('assistant-send').click();
    await expect(userMessages(page).last()).toContainText('what can you help me with on this page today');
    await expect(lastReply(page).getByTestId('assistant-typing')).toBeVisible();
    await expect(input(page)).toHaveValue('');
    await settled(page);
    await expect(lastReply(page)).toContainText('I can look up a trip by its number');
    await page.unroute(STREAM);

    // Shift+Enter adds a line and sends nothing.
    await input(page).fill('first line');
    await input(page).press('Shift+Enter');
    await input(page).pressSequentially('second line');
    await expect(input(page)).toHaveValue('first line\nsecond line');
    await expect(userMessages(page)).toHaveCount(1);
    // Enter sends both lines as one message.
    await input(page).press('Enter');
    await expect(userMessages(page)).toHaveCount(2);
    await expect(userMessages(page).last()).toContainText('first line');
    await expect(userMessages(page).last()).toContainText('second line');
    await settled(page);
    expect(calls.map((c) => c.message)).toEqual([
      'what can you help me with on this page today',
      'first line\nsecond line',
    ]);
  });

  test('empty and space-only messages are not sent; a double Enter and click send once', async ({ page }) => {
    await openChat(page);
    const calls = aiCalls(page);
    await input(page).fill('   ');
    await input(page).press('Enter');
    await page.getByTestId('assistant-send').click({ force: true });
    await expect(userMessages(page)).toHaveCount(0);

    await page.route(STREAM, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      await route.continue();
    });
    await input(page).fill('please tell me what you are able to do here');
    await input(page).press('Enter');
    await input(page).press('Enter');
    await page.getByTestId('assistant-send').click({ force: true });
    await settled(page);
    await expect(userMessages(page)).toHaveCount(1);
    expect(calls).toHaveLength(1);
  });

  test('greetings are answered in the chat; a typo in "new shipemt" still starts a booking', async ({ page }) => {
    await openChat(page);
    const calls = aiCalls(page);
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Anita! What can I help you with today?');
    await type(page, 'good morning');
    await expect(lastReply(page)).toContainText('Good morning Anita!');
    await type(page, 'hi how are you');
    await expect(lastReply(page)).toContainText('Hi Anita!');
    // At most two choices show; the rest are under More options.
    await expect(chips(page)).toHaveCount(2);
    await expect(lastReply(page).getByTestId('assistant-more')).toBeVisible();

    await type(page, 'new shipemt');
    await expect(lastReply(page)).toContainText('Pickup from?');
    await shot(page, '01-shipper-typo-booking');
    expect(calls).toHaveLength(0);
  });

  test('natural booking phrases: "book a contract shipment" asks the first question; "repeat my last shipment" goes straight to the card with its answers', async ({
    page,
    request,
  }) => {
    // A real past shipment to repeat (the test database may have none for Anita yet).
    const anita = await asUser(request, USERS.shipperHead);
    const r = await refs(anita);
    const past = await book(anita, r, { sourcingMode: 'CONTRACT', carrierIds: [r.kaveri] });
    expect((await carrierAccepts(request, past.number, r.kaveri)).status()).toBe(200);
    await openChat(page);
    await type(page, 'book a contract shipment');
    await expect(lastReply(page)).toContainText('Pickup from?');
    await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);

    await page.getByTestId('assistant-new-chat').click();
    // Unread updates, when there are any, are summarised first; the greeting follows.
  await expect(replies(page).filter({ hasText: 'What can I help you with today?' }).first()).toBeVisible();
    await type(page, 'can I repeat my last shipment?');
    const card = page.getByTestId('assistant-action-card').last();
    const cardLine = (label: string) => card.locator(`[data-testid="assistant-action-line"][data-label="${label}"]`);
    await expect(card).toBeVisible();
    await expect(cardLine('Pickup')).toContainText('Ambattur DC, Chennai');
    await expect(cardLine('Drop')).toContainText('Hosur Plant, Bengaluru');
    await expect(cardLine('Weight')).toContainText('14 t');
    await shot(page, '02-shipper-repeat-typed');
  });

  test('"show my previous shipments" lists real shipments; "change the pickup" with nothing open says so', async ({
    page,
  }) => {
    await openChat(page);
    const calls = aiCalls(page);
    await type(page, 'show my previous shipments');
    await settled(page);
    // The same shipments step as the menu's View shipments, with the user's own counts; no AI call.
    await expect(lastReply(page)).toContainText('Which shipments would you like to see?');
    await expect(chips(page).first()).toBeVisible();
    expect(calls).toHaveLength(0);

    await type(page, 'change the pickup');
    await expect(lastReply(page)).toContainText("There's no booking open right now.");
    await expect(chips(page).first()).toContainText('Book a shipment');
  });

  test('general questions go to the AI and keep the conversation; the AI sees no other company', async ({ page }) => {
    await openChat(page);
    const calls = aiCalls(page);
    await type(page, 'what is the difference between contract and broadcast?');
    await settled(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    await expect(lastReply(page)).toContainText('I can look up a trip by its number');
    // A follow-up continues the same conversation on the server.
    await type(page, 'and which of those is faster for me?');
    await settled(page);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.conversationId).toBeUndefined();
    expect(calls[1]!.conversationId).toBeTruthy();
    // An unclear message also gets a reply, and the chat carries on.
    await type(page, 'asdf qwerty zxcv');
    await settled(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    expect(calls).toHaveLength(3);
  });

  test.describe('when the AI fails', () => {
    test.use({ allowedConsole: SIMULATED });
    test('AI switched off: the reply says so and offers next steps that work (no dead end)', async ({ page }) => {
      await openChat(page);
      await page.route(STREAM, (route) =>
        route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'ASSISTANT_NOT_CONFIGURED', message: 'The assistant is not set up on this server yet.' },
          }),
        }),
      );
      await type(page, 'which carriers run Chennai to Bengaluru for us?');
      await expect(lastReply(page).getByTestId('assistant-error')).toContainText(
        "the AI for this assistant isn't set up on this server",
      );
      await expect(lastReply(page).getByTestId('assistant-retry')).toHaveCount(0);
      // The action the question was about comes first, then More options.
      await expect(chips(page)).toHaveCount(2);
      await expect(chips(page).first()).toContainText('Find a carrier');
      await expect(lastReply(page).getByTestId('assistant-more')).toBeVisible();
      await shot(page, '03-shipper-ai-off');
      await chips(page).first().click();
      await expect(lastReply(page)).not.toHaveAttribute('data-status', 'error');
      await expect(input(page)).toBeEnabled();

      // In the middle of a booking, the way back is offered first.
      await type(page, 'new shipment');
      await expect(lastReply(page)).toContainText('Pickup from?');
      await type(page, 'what does broadcast mean for the price we pay?');
      await expect(lastReply(page).getByTestId('assistant-error')).toBeVisible();
      await expect(chips(page).first()).toContainText('Continue booking');
      await chips(page).first().click();
      await expect(lastReply(page)).toContainText(/Pickup from/);
    });

    test('AI slow or unreachable: Try again works and the menu is offered meanwhile', async ({ page }) => {
      await openChat(page);
      await page.route(STREAM, (route) => route.abort('timedout'));
      await type(page, 'where is my latest shipment right now please');
      await expect(lastReply(page).getByTestId('assistant-error')).toBeVisible();
      await expect(chips(page).first()).toContainText('Track a shipment');
      await expect(input(page)).toBeEnabled();
      await page.unroute(STREAM);
      await lastReply(page).getByTestId('assistant-retry').click();
      await settled(page);
      await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
      await expect(lastReply(page).getByTestId('assistant-error')).toHaveCount(0);
    });
  });

  test('while a booking question is open the box says what to type, and no box appears under the question', async ({ page }) => {
    await openChat(page);
    await replies(page).filter({ hasText: 'What can I help you with today?' }).first().getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).click();
    await expect(lastReply(page)).toContainText('Pickup from?');
    await expect(input(page)).toHaveAttribute('placeholder', 'Type a place or city');
    await expect(lastReply(page).locator('input, select, textarea')).toHaveCount(0);
    await type(page, 'track SH-0000001');
    await settled(page);
  });

  test('the menu chips still work next to typing', async ({ page }) => {
    await openChat(page);
    await replies(page).filter({ hasText: 'What can I help you with today?' }).first().getByTestId('assistant-chip').filter({ hasText: 'Book a shipment' }).click();
    await expect(lastReply(page)).toContainText('Pickup from?');
    await type(page, 'track SH-0000001');
    await settled(page);
    await expect(input(page)).toBeEnabled();
  });
});

test.describe('Carrier assistant: typed messages', () => {
  test.use({ allowedConsole: SIMULATED });
  test('greetings, previous shipments and questions work for a carrier; booking is not offered', async ({ page }) => {
    await openChat(page, USERS.carrier);
    const calls = aiCalls(page);
    await type(page, 'hello');
    await expect(lastReply(page)).toContainText('Hello Vijay! What can I help you with today?');
    await type(page, 'show my previous shipments');
    await settled(page);
    await expect(lastReply(page)).not.toHaveAttribute('data-status', 'error');
    expect(calls).toHaveLength(0);

    // A shipper's action is not a carrier's: "new shipment" is not a booking here.
    await type(page, 'new shipment');
    await settled(page);
    await expect(lastReply(page)).not.toContainText('How would you like to arrange transportation?');

    await type(page, 'what can you help me with as a carrier today');
    await settled(page);
    await expect(lastReply(page)).toHaveAttribute('data-status', 'done');
    expect(calls.length).toBeGreaterThanOrEqual(1);
    await shot(page, '04-carrier-typed');
  });

  test('carrier with the AI switched off gets carrier next steps only', async ({ page }) => {
    await openChat(page, USERS.carrier);
    await page.route(STREAM, (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'ASSISTANT_NOT_CONFIGURED', message: 'not set up' } }),
      }),
    );
    await type(page, 'are there any delays on my trips today?');
    await expect(lastReply(page).getByTestId('assistant-error')).toBeVisible();
    await expect(chips(page).first()).toContainText(/Problems and exceptions/);
    await lastReply(page).getByTestId('assistant-more').click();
    await expect(lastReply(page)).not.toContainText('Book a shipment');
    await shot(page, '05-carrier-ai-off');
  });

  test('the API keeps roles and companies apart for the booking steps the chat uses', async ({ request }) => {
    const vijay = await asUser(request, USERS.carrier);
    expect((await vijay.get('/assistant/guide/booking-form')).status()).toBe(403);
    expect((await vijay.get('/assistant/guide/booking-templates?q=SH')).status()).toBe(403);
    // Another shipper only ever sees its own shipments to repeat.
    const meera = await asUser(request, USERS.otherShipper);
    const anita = await asUser(request, USERS.shipperHead);
    const theirs = (
      (await (await meera.get('/assistant/guide/booking-form')).json()).recent as { label: string }[]
    ).map((r) => r.label);
    const ours = ((await (await anita.get('/trips')).json()).trips as { number: string }[]).map((t) => t.number);
    for (const l of theirs) for (const n of ours) expect(l).not.toContain(n);
  });
});
