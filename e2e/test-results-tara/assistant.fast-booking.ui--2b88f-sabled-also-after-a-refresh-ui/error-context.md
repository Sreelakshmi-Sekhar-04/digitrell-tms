# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: assistant.fast-booking.ui.spec.ts >> Fast booking in the assistant >> once an answer is given, the earlier messages are not actionable: chosen chip ticked, the rest disabled, also after a refresh
- Location: tests\assistant.fast-booking.ui.spec.ts:241:3

# Error details

```
Error: expect(locator).toBeDisabled() failed

Locator: getByTestId('assistant-empty').getByTestId('assistant-chip').first()
Expected: disabled
Timeout: 15000ms
Error: element(s) not found

Call log:
  - Expect "toBeDisabled" getByTestId('assistant-empty').getByTestId('assistant-chip').first() with timeout 15000ms
  - waiting for getByTestId('assistant-empty').getByTestId('assistant-chip').first()

```

```yaml
- banner:
  - link "DigitRell TMS home":
    - /url: /
    - text: DigitRell TMS Sunrise Foods Pvt Ltd
  - search:
    - textbox "Search all shipments":
      - /placeholder: Search shipment, city, carrier, ref.
    - text: Ctrl K
  - button "Notifications, 3 unread": "3"
  - button "Account menu, Anita Rao": Anita Rao Logistics head (approver)
- navigation "Main":
  - link "Home":
    - /url: /
  - link "Shipments":
    - /url: /shipments
  - link "Approvals":
    - /url: /approvals
  - link "Master data":
    - /url: /masters
  - link "Reports":
    - /url: /reports
  - link "AI insights":
    - /url: /ai-insights
  - link "Policies":
    - /url: /policies
  - button "Collapse sidebar" [expanded]
- main:
  - heading "Good afternoon, Anita" [level=1]
  - paragraph: Here's your logistics overview for today. 1 decision is waiting for you.
  - text: Fri, 18 Dec
  - link "Repeat last shipment":
    - /url: /shipments/new?repeat=last
  - link "Book a shipment":
    - /url: /shipments/new
  - group "Today":
    - link "In transit 0 Nothing on the road":
      - /url: /shipments?view=in_transit
    - link "Arriving today 0 0 delivered today":
      - /url: /shipments?view=arriving_today
    - link "Delayed / at risk 0 None late or at risk":
      - /url: /shipments?view=late
    - link "PODs to review 0 All reviewed":
      - /url: /shipments?view=pods_pending
  - text: AI insights · 1 insight — 1 rate card will expire within the next 30 days
  - link "View AI Insights →":
    - /url: /ai-insights
  - region "Needs your decision":
    - heading "Needs your decision" [level=2]
    - text: "1"
    - list:
      - listitem:
        - text: Rate card Kaveri Roadlines Kaveri Roadlines's rate card ends in 21 days Due 8 Jan
        - link "Open rate cards":
          - /url: /masters?tab=rate-cards
    - link "View all 1 decision":
      - /url: /approvals
  - region "Shipment exceptions":
    - heading "Shipment exceptions" [level=2]
    - list:
      - listitem:
        - link "SH-24132 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines":
          - /url: /shipments/cmxsvjzof000437g4pem4cpt5
      - listitem:
        - link "SH-24134 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines":
          - /url: /shipments/cmxsvk376001h37g45aiapobi
      - listitem:
        - link "SH-24136 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines":
          - /url: /shipments/cmxsvk5go003137g405gk2tg3
    - link "View all (3)":
      - /url: /shipments?view=exceptions
- dialog "AI assistant":
  - heading "AI assistant" [level=2]
  - paragraph: Online · asks before it changes anything
  - button "Main menu"
  - button "New chat"
  - button "Past chats"
  - button "Close assistant"
  - list "Conversation":
    - separator "Today"
    - listitem:
      - text: "Assistant said:"
      - paragraph:
        - strong: 3 updates
      - list:
        - listitem:
          - strong: "3"
          - text: shipments updated
      - group "Choices":
        - button "View"
        - button "Show all (3)"
      - text: 16:28
    - listitem:
      - text: "Assistant said:"
      - paragraph: Good afternoon, Anita! 👋 Welcome back. What can I help you with today?
      - group "Choices":
        - button "Book a shipment" [disabled] [pressed]
        - button "Track a shipment" [disabled]
        - button "More options" [disabled]
      - text: 16:28
    - listitem:
      - text: "You said:"
      - paragraph: Book a shipment
      - paragraph: 16:28
    - listitem:
      - text: "Assistant said:"
      - paragraph: Pickup from?
      - group "Choices":
        - button "Ambattur DC, Chennai"
        - button "Chakan Warehouse, Pune"
        - button "Hosur Plant, Bengaluru"
      - text: 16:28
  - status
  - textbox "Your message":
    - /placeholder: Type a place or city
  - button "Attach a file (JPG, PNG or PDF, up to 5 MB)"
  - button "Start voice input"
  - button "Send" [disabled]
  - text: Enter to send, Shift+Enter for a new line.
- alert
```

# Test source

```ts
  145 |     await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
  146 |     await expect(summary(page)).toBeVisible();
  147 |     // What the server works out (truck, packages, availability) is not shown to the shipper.
  148 |     for (const label of ['Truck', 'Packages', 'Body type', 'Truck availability']) await expect(line(page, label)).toHaveCount(0);
  149 |     // Half the weight of the last booking (16 t, 20 drums): half the drums.
  150 |     await expect(line(page, 'Weight').getByTestId('summary-suggested')).toHaveCount(0);
  151 |     await expect(carriers(page)).toContainText('Kaveri Roadlines');
  152 |     await shot(page, '07-card');
  153 |     const number = await confirm(page);
  154 |     await shot(page, '08-booked');
  155 |     const made = await tripOf(request, number);
  156 |     expect(made.materials[0]).toMatchObject({ name: material, packageQty: 10, packageUnit: 'Drums' });
  157 |     expect(made.weightTonnes).toBe(8);
  158 |     expect(made.pickupDate.slice(0, 10) >= IST(0)).toBe(true);
  159 |   });
  160 | 
  161 |   test('tapping a past booking of the route goes straight to the card with its material and weight; the original is unchanged', async ({ page, request }) => {
  162 |     const { trip: original, material } = await pastContractShipment(request);
  163 |     const before = await tripOf(request, original.number);
  164 |     await startBooking(page);
  165 |     await chooseRoute(page);
  166 |     await asked(page, 'Your past trips on this route');
  167 |     expect(await lastReply(page).locator('[data-testid="assistant-chip"]:not([aria-pressed])').count()).toBeLessThanOrEqual(3);
  168 |     // The newest booking of the route is first: goods, weight, usual time and how often.
  169 |     const first = lastReply(page).getByTestId('assistant-chip').first();
  170 |     await expect(first).toContainText(`${material} · 16 tonnes`);
  171 |     // The complete data of the trip, and no price.
  172 |     await expect(first).toContainText(/Usually \d+:\d\d [ap]m/);
  173 |     await expect(first).toContainText('Carrier: Kaveri Roadlines');
  174 |     await expect(first).toContainText(original.number);
  175 |     await expect(first).toContainText(/booked (once|\d+ times) · last \d+ \w+/);
  176 |     await expect(first).not.toContainText('₹');
  177 |     await expect(first).not.toContainText(/Drums|32ft|MXL/);
  178 |     await first.click();
  179 |     // No more questions: the card, with the goods, weight and the next valid day.
  180 |     await expect(summary(page)).toBeVisible();
  181 |     await expect(line(page, 'Material')).toContainText(material);
  182 |     await expect(line(page, 'Weight')).toContainText('16 t');
  183 |     // The trip's packages and truck are booked, not shown.
  184 |     await expect(line(page, 'Packages')).toHaveCount(0);
  185 |     await expect(line(page, 'Truck')).toHaveCount(0);
  186 |     await expect(panel(page)).not.toContainText(/\d+\s*ft\b|\b[MS]XL\b|Drums|Packages|Truck availability|Truck:/);
  187 |     await expect(summary(page).getByTestId('assistant-action-confirm')).toBeEnabled();
  188 |     const number = await confirm(page);
  189 |     expect(number).not.toBe(original.number);
  190 |     expect(await tripOf(request, original.number)).toEqual(before);
  191 |     const made = await tripOf(request, number);
  192 |     // Nothing about the truck or packages was shown in the whole chat, yet the trip's are booked.
  193 |     expect(made.truckType).toBe('32ft MXL');
  194 |     expect(made.materials[0]).toMatchObject({ name: material, packageQty: 20, packageUnit: 'Drums' });
  195 |   });
  196 | 
  197 |   test('the past trips and the material options are one message; tapping a material continues to the weight', async ({ page, request }) => {
  198 |     await pastContractShipment(request);
  199 |     await startBooking(page);
  200 |     await chooseRoute(page);
  201 |     const msg = lastReply(page);
  202 |     await asked(page, 'Your past trips on this route');
  203 |     await asked(page, 'Material?');
  204 |     // Trip cards (rows) and the material options (pills) sit in the same message.
  205 |     await expect(msg.locator('[data-testid="assistant-chip"]').filter({ hasText: /tonnes/ }).first()).toBeVisible();
  206 |     const pills = msg.locator('button[data-testid="assistant-chip"][aria-pressed]');
  207 |     await expect(pills.first()).toBeVisible();
  208 |     const name = ((await pills.first().getAttribute('data-value')) ?? '').trim();
  209 |     await shot(page, '04-trips-and-material');
  210 |     await pills.first().click();
  211 |     await expect(userBubbles(page).last()).toContainText(name);
  212 |     await asked(page, 'Weight?');
  213 |     await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  214 |   });
  215 | 
  216 |   test('a refused weight is said in the chat and only the weight is asked again', async ({ page }) => {
  217 |     await startBooking(page);
  218 |     // Nothing is booked on this lane: the answers are typed.
  219 |     await choose(page, 'Chakan Warehouse, Pune');
  220 |     await choose(page, 'Medchal DC, Hyderabad');
  221 |     await asked(page, MATERIAL_Q);
  222 |     await typeIn(page, 'Steel parts');
  223 |     await asked(page, 'Weight?');
  224 |     await typeIn(page, '58 tonnes');
  225 |     await asked(page, 'Pickup time?');
  226 |     await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
  227 |     await asked(page, 'more than one truck can carry');
  228 |     await asked(page, 'Weight?');
  229 |     await expect(page.getByTestId('assistant-action-card')).toHaveCount(0);
  230 |     await shot(page, '09-weight-refused');
  231 |     // Only the weight is asked again: the places, material and time are kept and not asked a second time.
  232 |     await expect(replies(page).filter({ hasText: 'Weight?' })).toHaveCount(2);
  233 |     for (const q of ['Pickup from?', 'Drop to?', MATERIAL_Q, 'Pickup time?'])
  234 |       await expect(replies(page).filter({ hasText: q })).toHaveCount(1);
  235 |     await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
  236 |     await expect(summary(page)).toBeVisible();
  237 |     await expect(line(page, 'Material')).toContainText('Steel parts');
  238 |     await expect(line(page, 'Weight')).toContainText('5 t');
  239 |   });
  240 | 
  241 |   test('once an answer is given, the earlier messages are not actionable: chosen chip ticked, the rest disabled, also after a refresh', async ({ page }) => {
  242 |     await startBooking(page);
  243 |     // The greeting's chips are history once the booking has started from them.
  244 |     const greeting = page.getByTestId('assistant-empty');
> 245 |     await expect(greeting.getByTestId('assistant-chip').first()).toBeDisabled();
      |                                                                  ^ Error: expect(locator).toBeDisabled() failed
  246 |     await expect(greeting.getByTestId('assistant-chip').filter({ hasText: /^Book a shipment/ })).toHaveAttribute('aria-pressed', 'true');
  247 |     await choose(page, PICKUP);
  248 |     await asked(page, 'Drop to?');
  249 |     const pickupQ = replies(page).filter({ hasText: 'Pickup from?' });
  250 |     const live = async () => {
  251 |       const chips = pickupQ.getByTestId('assistant-chip');
  252 |       const n = await chips.count();
  253 |       for (let k = 0; k < n; k++) await expect(chips.nth(k)).toBeDisabled();
  254 |       await expect(pickupQ.getByTestId('assistant-chip').filter({ hasText: PICKUP.split(',')[0]! }).first()).toHaveAttribute('aria-pressed', 'true');
  255 |       // Everything in an earlier message is off (inert), including More options: forcing a click does nothing.
  256 |       await expect(pickupQ.locator('[inert]')).toHaveCount(1);
  257 |       const count = await replies(page).count();
  258 |       for (const id of ['assistant-more', 'assistant-picker-ok']) {
  259 |         const b = pickupQ.getByTestId(id);
  260 |         if (await b.count()) await b.first().click({ force: true, timeout: 2000 }).catch(() => undefined);
  261 |       }
  262 |       expect(await replies(page).count()).toBe(count);
  263 |       // The open question is still live.
  264 |       expect(await lastReply(page).getByTestId('assistant-chip').first().isEnabled()).toBe(true);
  265 |     };
  266 |     await live();
  267 |     await page.reload();
  268 |     await expect(page.getByTestId('assistant-panel')).toBeVisible();
  269 |     await asked(page, 'Drop to?');
  270 |     await live();
  271 |   });
  272 | 
  273 |   test('typed answers work at every step, and Back changes an earlier answer', async ({ page }) => {
  274 |     await startBooking(page);
  275 |     await typeIn(page, 'Ambattur');
  276 |     await asked(page, 'Drop to?');
  277 |     await typeIn(page, 'Hosur');
  278 |     // Past bookings of the route, or the material: typing the goods answers either.
  279 |     await asked(page, MATERIAL_Q);
  280 |     await typeIn(page, 'Steel parts');
  281 |     await asked(page, 'Weight?');
  282 |     await typeIn(page, 'back');
  283 |     await asked(page, 'Material?');
  284 |     await typeIn(page, 'Cotton bales');
  285 |     await typeIn(page, '9 tonnes');
  286 |     await asked(page, 'Pickup time?');
  287 |     await typeIn(page, 'tomorrow 4 pm');
  288 |     await expect(summary(page)).toBeVisible();
  289 |     await expect(line(page, 'Material')).toContainText('Cotton bales');
  290 |     await expect(line(page, 'Pickup time')).toContainText('4:00 pm');
  291 |   });
  292 | 
  293 |   test('another date and time can be typed', async ({ page }) => {
  294 |     await startBooking(page);
  295 |     await chooseRoute(page);
  296 |     await asked(page, MATERIAL_Q);
  297 |     await typeIn(page, 'Steel parts');
  298 |     await typeIn(page, '9 tonnes');
  299 |     await asked(page, 'Pickup time?');
  300 |     await typeIn(page, `${IST(5)} 4:30 pm`);
  301 |     await expect(line(page, 'Pickup time')).toContainText('4:30 pm');
  302 |     await expect(line(page, 'Pickup time')).toContainText(String(Number(IST(5).slice(8, 10))));
  303 |   });
  304 | 
  305 |   test('changes in the card: one card stays, suggestions follow, a refusal is said in the editor, Confirm books the changes', async ({ page, request }) => {
  306 |     await pastContractShipment(request);
  307 |     await startBooking(page);
  308 |     await chooseRoute(page);
  309 |     await lastReply(page).getByTestId('assistant-chip').first().click();
  310 |     const cards = page.getByTestId('assistant-action-card');
  311 |     await expect(cards).toHaveCount(1);
  312 |     // The packages follow the weight while they are a suggestion.
  313 |     await changeLine(page, 'weight', (e) => e.getByRole('spinbutton', { name: 'Weight' }).fill('8'));
  314 |     await expect(line(page, 'Packages')).toHaveCount(0);
  315 |     // Once the user sets them, they stay.
  316 |     await changeLine(page, 'material', (e) => e.getByRole('spinbutton', { name: 'Packages' }).fill('35'));
  317 |     await expect(line(page, 'Packages')).toContainText('35 Drums');
  318 |     await expect(line(page, 'Packages').getByTestId('summary-suggested')).toHaveCount(0);
  319 |     await changeLine(page, 'weight', (e) => e.getByRole('spinbutton', { name: 'Weight' }).fill('58'));
  320 |     await expect(summary(page).getByTestId('summary-error')).toContainText('more than one truck can carry');
  321 |     await shot(page, '10-change-refused');
  322 |     await summary(page).getByTestId('summary-cancel').click();
  323 |     await changeLine(page, 'pickupDate', (e) => e.locator('input[type="datetime-local"]').fill(`${IST(-1)}T10:00`));
  324 |     await expect(summary(page).getByTestId('summary-error')).toHaveText('Pickup date must be today or within 60 days.');
  325 |     await summary(page).getByTestId('summary-cancel').click();
  326 |     await summary(page).getByTestId('summary-add-link').click();
  327 |     await summary(page).getByTestId('summary-add').selectOption('notes');
  328 |     await summary(page).getByTestId('summary-editor').getByRole('textbox').fill('Gate 2, call before arrival');
  329 |     await summary(page).getByTestId('summary-save').click();
  330 |     await expect(line(page, 'Notes')).toContainText('Gate 2');
  331 |     await summary(page).getByTestId('assistant-switch').click();
  332 |     await expect(line(page, 'Carrier search')).toContainText(/Broadcast/);
  333 |     await expect(line(page, 'Packages')).toContainText('35 Drums');
  334 |     await expect(cards).toHaveCount(1);
  335 |     await shot(page, '11-card-changed');
  336 |     const made = await tripOf(request, await confirm(page));
  337 |     expect(made.materials[0]!.packageQty).toBe(35);
  338 |     expect(made.weightTonnes).toBe(8);
  339 |     expect(made.sourcingMode).toBe('BROADCAST');
  340 |   });
  341 | 
  342 |   test('Edit details lets the user pick which answer to change; the new card replaces the old one', async ({ page, request }) => {
  343 |     await pastContractShipment(request);
  344 |     await startBooking(page);
  345 |     await chooseRoute(page);
```