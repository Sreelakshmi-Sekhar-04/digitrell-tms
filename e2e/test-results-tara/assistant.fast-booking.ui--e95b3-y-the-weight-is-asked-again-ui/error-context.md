# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: assistant.fast-booking.ui.spec.ts >> Fast booking in the assistant >> a refused weight is said in the chat and only the weight is asked again
- Location: tests\assistant.fast-booking.ui.spec.ts:216:3

# Error details

```
TimeoutError: locator.click: Timeout 15000ms exceeded.
Call log:
  - waiting for locator('[data-testid="assistant-message"][data-role="assistant"]').last().getByTestId('assistant-picker-ok')

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - generic [ref=e2]:
    - banner [ref=e3]:
      - link "DigitRell TMS home" [ref=e4] [cursor=pointer]:
        - /url: /
        - generic [aria-hidden] [ref=e5]: D
        - generic [ref=e6]:
          - generic [ref=e7]: DigitRell TMS
          - generic [ref=e8]: Sunrise Foods Pvt Ltd
      - search [ref=e9]:
        - generic [ref=e10]:
          - textbox "Search all shipments" [ref=e14]:
            - /placeholder: Search shipment, city, carrier, ref.
          - generic [ref=e15]: Ctrl K
      - generic [ref=e16]:
        - button "Notifications, 3 unread" [ref=e18] [cursor=pointer]:
          - generic [ref=e22]: "3"
        - button "Account menu, Anita Rao" [ref=e24] [cursor=pointer]:
          - generic [aria-hidden] [ref=e25]: AR
          - generic [ref=e26]:
            - generic [ref=e27]: Anita Rao
            - generic [ref=e28]: Logistics head (approver)
    - generic [ref=e31]:
      - navigation "Main" [ref=e32]:
        - link "Home" [ref=e33] [cursor=pointer]:
          - /url: /
        - link "Shipments" [ref=e37] [cursor=pointer]:
          - /url: /shipments
        - link "Approvals" [ref=e43] [cursor=pointer]:
          - /url: /approvals
        - link "Master data" [ref=e48] [cursor=pointer]:
          - /url: /masters
        - link "Reports" [ref=e53] [cursor=pointer]:
          - /url: /reports
        - link "AI insights" [ref=e57] [cursor=pointer]:
          - /url: /ai-insights
        - link "Policies" [ref=e62] [cursor=pointer]:
          - /url: /policies
        - button "Collapse sidebar" [expanded] [ref=e67] [cursor=pointer]
      - main [ref=e71]:
        - generic [ref=e72]:
          - generic [ref=e73]:
            - generic [ref=e74]:
              - heading "Good afternoon, Anita" [level=1] [ref=e75]
              - paragraph [ref=e76]: Here's your logistics overview for today. 1 decision is waiting for you.
            - generic [ref=e77]:
              - generic [ref=e78]: Fri, 18 Dec
              - link "Repeat last shipment" [ref=e79] [cursor=pointer]:
                - /url: /shipments/new?repeat=last
              - link "Book a shipment" [ref=e82] [cursor=pointer]:
                - /url: /shipments/new
          - group "Today" [ref=e85]:
            - link "In transit 0 Nothing on the road" [ref=e86] [cursor=pointer]:
              - /url: /shipments?view=in_transit
              - generic [ref=e93]:
                - generic [ref=e94]: In transit
                - generic [ref=e95]: "0"
                - generic "Nothing on the road" [ref=e96]
            - link "Arriving today 0 0 delivered today" [ref=e97] [cursor=pointer]:
              - /url: /shipments?view=arriving_today
              - generic [ref=e103]:
                - generic [ref=e104]: Arriving today
                - generic [ref=e105]: "0"
                - generic "0 delivered today" [ref=e106]
            - link "Delayed / at risk 0 None late or at risk" [ref=e107] [cursor=pointer]:
              - /url: /shipments?view=late
              - generic [ref=e112]:
                - generic [ref=e113]: Delayed / at risk
                - generic [ref=e114]: "0"
                - generic "None late or at risk" [ref=e115]
            - link "PODs to review 0 All reviewed" [ref=e116] [cursor=pointer]:
              - /url: /shipments?view=pods_pending
              - generic [ref=e122]:
                - generic [ref=e123]: PODs to review
                - generic [ref=e124]: "0"
                - generic "All reviewed" [ref=e125]
          - generic [ref=e126]:
            - generic [ref=e127]: AI insights
            - generic [ref=e131]: · 1 insight
            - generic "1 rate card will expire within the next 30 days" [ref=e132]: — 1 rate card will expire within the next 30 days
            - link "View AI Insights →" [ref=e133] [cursor=pointer]:
              - /url: /ai-insights
          - generic [ref=e134]:
            - region "Needs your decision" [ref=e135]:
              - generic [ref=e136]:
                - heading "Needs your decision" [level=2] [ref=e137]
                - generic [ref=e138]: "1"
              - list [ref=e139]:
                - listitem [ref=e140]:
                  - generic [ref=e141]: Rate card
                  - generic "Kaveri Roadlines's rate card ends in 21 days" [ref=e146]: Kaveri Roadlines
                  - generic [ref=e149]: Due 8 Jan
                  - link "Open rate cards" [ref=e151] [cursor=pointer]:
                    - /url: /masters?tab=rate-cards
              - link "View all 1 decision" [ref=e153] [cursor=pointer]:
                - /url: /approvals
                - text: View all 1 decision
                - generic [aria-hidden] [ref=e154]: →
            - region "Shipment exceptions" [ref=e155]:
              - heading "Shipment exceptions" [level=2] [ref=e157]
              - list [ref=e158]:
                - listitem [ref=e159]:
                  - link "SH-24132 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines" [ref=e160] [cursor=pointer]:
                    - /url: /shipments/cmxsvjzof000437g4pem4cpt5
                    - generic [ref=e161]:
                      - generic [ref=e162]:
                        - generic [ref=e163]: SH-24132
                        - generic [ref=e164]: No truck or driver assigned
                      - generic [ref=e167]: Chennai → Bengaluru · Kaveri Roadlines
                - listitem [ref=e170]:
                  - link "SH-24134 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines" [ref=e171] [cursor=pointer]:
                    - /url: /shipments/cmxsvk376001h37g45aiapobi
                    - generic [ref=e172]:
                      - generic [ref=e173]:
                        - generic [ref=e174]: SH-24134
                        - generic [ref=e175]: No truck or driver assigned
                      - generic [ref=e178]: Chennai → Bengaluru · Kaveri Roadlines
                - listitem [ref=e181]:
                  - link "SH-24136 No truck or driver assigned Chennai → Bengaluru · Kaveri Roadlines" [ref=e182] [cursor=pointer]:
                    - /url: /shipments/cmxsvk5go003137g405gk2tg3
                    - generic [ref=e183]:
                      - generic [ref=e184]:
                        - generic [ref=e185]: SH-24136
                        - generic [ref=e186]: No truck or driver assigned
                      - generic [ref=e189]: Chennai → Bengaluru · Kaveri Roadlines
              - link "View all (3)" [ref=e193] [cursor=pointer]:
                - /url: /shipments?view=exceptions
                - text: View all (3)
                - generic [aria-hidden] [ref=e194]: →
    - dialog "AI assistant" [ref=e195]:
      - generic [ref=e196]:
        - generic [ref=e201]:
          - heading "AI assistant" [level=2] [ref=e202]
          - paragraph [ref=e203]:
            - generic [ref=e205]: Online · asks before it changes anything
        - generic [ref=e206]:
          - button "Main menu" [ref=e207] [cursor=pointer]
          - button "New chat" [ref=e210] [cursor=pointer]
          - button "Past chats" [ref=e213] [cursor=pointer]
          - button "Close assistant" [ref=e216] [cursor=pointer]
      - list "Conversation" [ref=e221]:
        - separator "Today" [ref=e222]
        - listitem [ref=e224]:
          - generic [ref=e229]:
            - generic [ref=e230]: "Assistant said:"
            - generic [ref=e232]:
              - paragraph [ref=e233]:
                - strong [ref=e234]: 3 updates
              - list [ref=e235]:
                - listitem [ref=e236]:
                  - strong [ref=e237]: "3"
                  - text: shipments updated
            - group "Choices" [ref=e240]:
              - generic [ref=e241]:
                - button "View" [ref=e242] [cursor=pointer]:
                  - generic [aria-hidden] [ref=e243]: 📋
                - button "Show all (3)" [ref=e245] [cursor=pointer]:
                  - generic [aria-hidden] [ref=e246]: 📋
            - generic [ref=e248]: 16:28
        - listitem [ref=e249]:
          - generic [ref=e250]:
            - generic [ref=e251]: "Assistant said:"
            - paragraph [ref=e254]: Good afternoon, Anita! 👋 Welcome back. What can I help you with today?
            - group "Choices" [ref=e257]:
              - generic [ref=e258]:
                - button "Book a shipment" [disabled] [pressed] [ref=e259]:
                  - generic [aria-hidden] [ref=e260]: 🚚
                - button "Track a shipment" [disabled] [ref=e262]:
                  - generic [aria-hidden] [ref=e263]: 📍
                - button "More options" [disabled] [ref=e265]:
                  - generic [aria-hidden] [ref=e266]: ➕
                  - text: More options
            - generic [ref=e267]: 16:28
        - listitem [ref=e268]:
          - generic [ref=e269]:
            - generic [ref=e270]: "You said:"
            - paragraph [ref=e271]: Book a shipment
            - paragraph [ref=e272]: 16:28
        - listitem [ref=e273]:
          - generic [ref=e278]:
            - generic [ref=e279]: "Assistant said:"
            - paragraph [ref=e282]: Pickup from?
            - group "Choices" [ref=e285]:
              - generic [ref=e286]:
                - button "Ambattur DC, Chennai" [disabled] [ref=e287]
                - button "Chakan Warehouse, Pune" [disabled] [pressed] [ref=e289]
                - button "Hosur Plant, Bengaluru" [disabled] [ref=e291]
            - generic [ref=e293]: 16:28
        - listitem [ref=e294]:
          - generic [ref=e295]:
            - generic [ref=e296]: "You said:"
            - paragraph [ref=e297]: Chakan Warehouse, Pune
            - paragraph [ref=e298]: 16:28
        - listitem [ref=e299]:
          - generic [ref=e304]:
            - generic [ref=e305]: "Assistant said:"
            - paragraph [ref=e308]: Great, Pune it is. Drop to?
            - group "Choices" [ref=e311]:
              - generic [ref=e312]:
                - button "Hosur Plant, Bengaluru" [disabled] [ref=e313]
                - button "Medchal DC, Hyderabad" [disabled] [pressed] [ref=e315]
            - generic [ref=e317]: 16:28
        - listitem [ref=e318]:
          - generic [ref=e319]:
            - generic [ref=e320]: "You said:"
            - paragraph [ref=e321]: Medchal DC, Hyderabad
            - paragraph [ref=e322]: 16:28
        - listitem [ref=e323]:
          - generic [ref=e328]:
            - generic [ref=e329]: "Assistant said:"
            - paragraph [ref=e332]: Material?
            - group "Choices" [ref=e335]:
              - generic [ref=e336]:
                - button "Rice bran oil gzxa7" [disabled] [ref=e337]
                - button "Rice bran oil vz5z8" [disabled] [ref=e339]
                - button "Rice bran oil 63puo" [disabled] [ref=e341]
            - generic [ref=e343]: 16:28
        - listitem [ref=e344]:
          - generic [ref=e345]:
            - generic [ref=e346]: "You said:"
            - paragraph [ref=e347]: Steel parts
            - paragraph [ref=e348]: 16:28
        - listitem [ref=e349]:
          - generic [ref=e354]:
            - generic [ref=e355]: "Assistant said:"
            - paragraph [ref=e358]: Noted. Weight?
            - group "Choices" [ref=e361]:
              - generic [ref=e362]:
                - button "5 tonnes" [disabled] [ref=e363]
                - button "10 tonnes" [disabled] [ref=e365]
                - button "15 tonnes" [disabled] [ref=e367]
                - button "More options" [disabled] [ref=e369]:
                  - generic [aria-hidden] [ref=e370]: ➕
                  - text: More options
            - generic [ref=e371]: 16:28
        - listitem [ref=e372]:
          - generic [ref=e373]:
            - generic [ref=e374]: "You said:"
            - paragraph [ref=e375]: 58 tonnes
            - paragraph [ref=e376]: 16:28
        - listitem [ref=e377]:
          - generic [ref=e382]:
            - generic [ref=e383]: "Assistant said:"
            - paragraph [ref=e386]: Pickup time?
            - generic [ref=e389]:
              - textbox "Pickup date and time" [disabled] [ref=e390]: 2026-12-19T09:00
              - button "OK" [disabled] [ref=e391]
            - generic [ref=e392]: 16:28
        - listitem [ref=e393]:
          - generic [ref=e394]:
            - generic [ref=e395]: "You said:"
            - paragraph [ref=e396]: 19 Dec, 9:00 am
            - paragraph [ref=e397]: 16:28
        - listitem [ref=e398]:
          - generic [ref=e403]:
            - generic [ref=e404]: "Assistant said:"
            - paragraph [ref=e407]: 58 t is more than one truck can carry. The biggest truck I have is a 40 ft Trailer, at up to 25–32 T. Enter the weight for one truck. Weight?
            - group "Choices" [ref=e410]:
              - generic [ref=e411]:
                - button "5 tonnes" [ref=e412] [cursor=pointer]
                - button "10 tonnes" [ref=e414] [cursor=pointer]
                - button "15 tonnes" [ref=e416] [cursor=pointer]
                - button "More options" [ref=e418] [cursor=pointer]:
                  - generic [aria-hidden] [ref=e419]: ➕
                  - text: More options
            - generic [ref=e420]: 16:28
      - generic [ref=e422]:
        - status [ref=e423]
        - generic [ref=e424]:
          - textbox "Your message" [ref=e425]:
            - /placeholder: Type the weight, e.g. 12 tonnes
          - generic [ref=e426]:
            - button "Attach a file (JPG, PNG or PDF, up to 5 MB)" [ref=e428] [cursor=pointer]
            - generic [ref=e431]:
              - button "Start voice input" [ref=e432] [cursor=pointer]
              - button "Send" [disabled] [ref=e436]
        - generic [ref=e439]: Enter to send, Shift+Enter for a new line.
  - alert [ref=e440]
```

# Test source

```ts
  135 |     await expect(lastReply(page).getByTestId('assistant-chip').filter({ hasText: `${material} · 16 tonnes` })).toBeVisible();
  136 |     await shot(page, '03-route-suggestions');
  137 |     await typeIn(page, material);
  138 |     await asked(page, 'Weight?');
  139 |     await expect(lastReply(page).locator('input, select')).toHaveCount(0);
  140 |     await shot(page, '05-weight');
  141 |     await typeIn(page, '8 tonnes');
  142 |     await asked(page, 'Pickup time?');
  143 |     await onlyPicker(page);
  144 |     await shot(page, '06-when');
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
> 235 |     await lastReply(page).getByTestId('assistant-picker-ok').click(); // the one date and time input: tomorrow 9:00 is filled in
      |                                                              ^ TimeoutError: locator.click: Timeout 15000ms exceeded.
  236 |     await expect(summary(page)).toBeVisible();
  237 |     await expect(line(page, 'Material')).toContainText('Steel parts');
  238 |     await expect(line(page, 'Weight')).toContainText('5 t');
  239 |   });
  240 | 
  241 |   test('once an answer is given, the earlier messages are not actionable: chosen chip ticked, the rest disabled, also after a refresh', async ({ page }) => {
  242 |     await startBooking(page);
  243 |     // The greeting's chips are history once the booking has started from them.
  244 |     const greeting = page.getByTestId('assistant-empty');
  245 |     await expect(greeting.getByTestId('assistant-chip').first()).toBeDisabled();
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
```