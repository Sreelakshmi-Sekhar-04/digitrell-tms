# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: assistant.typed-chat.ui.spec.ts >> Assistant: typed messages >> Send button and Enter both send; Shift+Enter is a new line; the message shows at once with a typing indicator
- Location: tests\assistant.typed-chat.ui.spec.ts:50:3

# Error details

```
Error: expect(locator).toContainText(expected) failed

Locator: locator('[data-testid="assistant-message"][data-role="assistant"]').first()
Expected substring: "What can I help you with today?"
Received string:    "Assistant said: 6 updates6 shipments updatedViewShow all (6)16:32"
Timeout: 15000ms

Call log:
  - Expect "toContainText" locator('[data-testid="assistant-message"][data-role="assistant"]').first() with timeout 15000ms
  - waiting for locator('[data-testid="assistant-message"][data-role="assistant"]').first()
    33 × locator resolved to <li data-status="done" data-role="assistant" data-testid="assistant-message" class="flex items-start gap-2 mt-2 first:mt-0">…</li>
       - unexpected value "Assistant said: 6 updates6 shipments updatedViewShow all (6)16:32"

```

```yaml
- listitem:
  - text: "Assistant said:"
  - paragraph:
    - strong: 6 updates
  - list:
    - listitem:
      - strong: "6"
      - text: shipments updated
  - group "Choices":
    - button "View"
    - button "Show all (6)"
  - text: 16:32
```

# Test source

```ts
  1   | import type { Page, Request } from '@playwright/test';
  2   | import { USERS, asUser, expect, loginUi, test } from './helpers';
  3   | import { book, carrierAccepts, refs } from './trips.helpers';
  4   | 
  5   | /**
  6   |  * Typed messages in the assistant, for shippers and carriers: Send and Enter, no empty or double sends, the user's
  7   |  * text at once and a typing indicator, real AI replies (the test server runs the fake model behind the same API),
  8   |  * kept conversation context, everyday phrases with typos ("new shipemt"), and errors that never dead-end: when the AI
  9   |  * is switched off, down or slow, the reply says so and offers the next steps.
  10  |  */
  11  | const SHOTS = '../docs/assistant/screenshots/typed-chat';
  12  | const STREAM = '**/api/assistant/messages/stream';
  13  | 
  14  | const panel = (page: Page) => page.getByTestId('assistant-panel');
  15  | const input = (page: Page) => page.getByTestId('assistant-input');
  16  | const userMessages = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="user"]');
  17  | const replies = (page: Page) => page.locator('[data-testid="assistant-message"][data-role="assistant"]');
  18  | const lastReply = (page: Page) => replies(page).last();
  19  | const chips = (page: Page) => lastReply(page).getByTestId('assistant-chip');
  20  | const shot = (page: Page, name: string) => panel(page).screenshot({ path: `${SHOTS}/${name}.png` });
  21  | 
  22  | async function openChat(page: Page, user: { email: string; password: string } = USERS.shipperHead) {
  23  |   await loginUi(page, user);
  24  |   await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  25  |   await page.getByTestId('assistant-open').click();
  26  |   await expect(panel(page)).toBeVisible();
> 27  |   await expect(replies(page).first()).toContainText('What can I help you with today?');
      |                                       ^ Error: expect(locator).toContainText(expected) failed
  28  | }
  29  | /** Every message the page sends to the AI, in order. */
  30  | function aiCalls(page: Page): { message: string; conversationId?: string }[] {
  31  |   const calls: { message: string; conversationId?: string }[] = [];
  32  |   page.on('request', (r: Request) => {
  33  |     if (r.method() === 'POST' && r.url().includes('/assistant/messages/stream')) calls.push(r.postDataJSON());
  34  |   });
  35  |   return calls;
  36  | }
  37  | async function type(page: Page, text: string) {
  38  |   await input(page).fill(text);
  39  |   await input(page).press('Enter');
  40  | }
  41  | async function settled(page: Page) {
  42  |   await expect(lastReply(page)).not.toHaveAttribute('data-status', 'streaming');
  43  |   await expect(input(page)).toBeEnabled();
  44  | }
  45  | 
  46  | /** The simulated 503 and timeout are logged by the browser itself; the app handles both. */
  47  | const SIMULATED = /status of 503|net::ERR_TIMED_OUT|Failed to load resource/;
  48  | 
  49  | test.describe('Assistant: typed messages', () => {
  50  |   test('Send button and Enter both send; Shift+Enter is a new line; the message shows at once with a typing indicator', async ({
  51  |     page,
  52  |   }) => {
  53  |     await openChat(page);
  54  |     const calls = aiCalls(page);
  55  |     // Slow the AI a little so the waiting state can be seen.
  56  |     await page.route(STREAM, async (route) => {
  57  |       await new Promise((r) => setTimeout(r, 1200));
  58  |       await route.continue();
  59  |     });
  60  | 
  61  |     await input(page).fill('what can you help me with on this page today');
  62  |     await page.getByTestId('assistant-send').click();
  63  |     await expect(userMessages(page).last()).toContainText('what can you help me with on this page today');
  64  |     await expect(lastReply(page).getByTestId('assistant-typing')).toBeVisible();
  65  |     await expect(input(page)).toHaveValue('');
  66  |     await settled(page);
  67  |     await expect(lastReply(page)).toContainText('I can look up a trip by its number');
  68  |     await page.unroute(STREAM);
  69  | 
  70  |     // Shift+Enter adds a line and sends nothing.
  71  |     await input(page).fill('first line');
  72  |     await input(page).press('Shift+Enter');
  73  |     await input(page).pressSequentially('second line');
  74  |     await expect(input(page)).toHaveValue('first line\nsecond line');
  75  |     await expect(userMessages(page)).toHaveCount(1);
  76  |     // Enter sends both lines as one message.
  77  |     await input(page).press('Enter');
  78  |     await expect(userMessages(page)).toHaveCount(2);
  79  |     await expect(userMessages(page).last()).toContainText('first line');
  80  |     await expect(userMessages(page).last()).toContainText('second line');
  81  |     await settled(page);
  82  |     expect(calls.map((c) => c.message)).toEqual([
  83  |       'what can you help me with on this page today',
  84  |       'first line\nsecond line',
  85  |     ]);
  86  |   });
  87  | 
  88  |   test('empty and space-only messages are not sent; a double Enter and click send once', async ({ page }) => {
  89  |     await openChat(page);
  90  |     const calls = aiCalls(page);
  91  |     await input(page).fill('   ');
  92  |     await input(page).press('Enter');
  93  |     await page.getByTestId('assistant-send').click({ force: true });
  94  |     await expect(userMessages(page)).toHaveCount(0);
  95  | 
  96  |     await page.route(STREAM, async (route) => {
  97  |       await new Promise((r) => setTimeout(r, 800));
  98  |       await route.continue();
  99  |     });
  100 |     await input(page).fill('please tell me what you are able to do here');
  101 |     await input(page).press('Enter');
  102 |     await input(page).press('Enter');
  103 |     await page.getByTestId('assistant-send').click({ force: true });
  104 |     await settled(page);
  105 |     await expect(userMessages(page)).toHaveCount(1);
  106 |     expect(calls).toHaveLength(1);
  107 |   });
  108 | 
  109 |   test('greetings are answered in the chat; a typo in "new shipemt" still starts a booking', async ({ page }) => {
  110 |     await openChat(page);
  111 |     const calls = aiCalls(page);
  112 |     await type(page, 'hello');
  113 |     await expect(lastReply(page)).toContainText('Hello Anita! What can I help you with today?');
  114 |     await type(page, 'good morning');
  115 |     await expect(lastReply(page)).toContainText('Good morning Anita!');
  116 |     await type(page, 'hi how are you');
  117 |     await expect(lastReply(page)).toContainText('Hi Anita!');
  118 |     // At most two choices show; the rest are under More options.
  119 |     await expect(chips(page)).toHaveCount(2);
  120 |     await expect(lastReply(page).getByTestId('assistant-more')).toBeVisible();
  121 | 
  122 |     await type(page, 'new shipemt');
  123 |     await expect(lastReply(page)).toContainText('Pickup from?');
  124 |     await shot(page, '01-shipper-typo-booking');
  125 |     expect(calls).toHaveLength(0);
  126 |   });
  127 | 
```