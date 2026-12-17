# Click-driven AI assistant and Book a shipment

Phase 1 analysis and the interaction structure this change implements.

## 1. What exists today

### AI assistant (shipper and carrier)

| Piece | Where | What it does |
|---|---|---|
| Floating button and chat modal | `frontend/src/components/assistant/AssistantPopup.tsx` | Empty state "How can I help?", 6 typed-question starter cards, voice card, composer, past chats |
| Chat state | `frontend/src/hooks/useAssistantChat.ts` | Streams `POST /api/assistant/messages/stream` (SSE: `conversation`, `tool`, `status`, `delta`, `action`, `done`, `error`) |
| Messages | `MessageBubble.tsx`, `MessageText.tsx` | User bubble right, AI bubble left; shipment numbers become links |
| Inline form | `AssistantForm.tsx` | The model's `request_details` tool returns a form; the card asks **one field per step with a Next button** (a booking is 11 steps), then a review step |
| Confirm card | `ActionCard.tsx` | `prepare_*` tools store an `AssistantAction`; Confirm / Cancel call `/api/assistant/actions/:id/confirm|cancel` |
| Suggested replies | `SuggestionChips.tsx`, backend `assistant.suggestions.ts` | Up to 4 chips the model writes after each answer |
| Turn loop | `backend/src/modules/assistant/assistant.service.ts` | Azure OpenAI (or the deterministic fake model in tests) with tool calling over the shipper services |
| Booking by chat | `actions/create-booking.action.ts`, `assistant.booking.ts`, `assistant.forms.ts` | Same validation, lane lookup (`laneInfo`) and preview as the booking page; nothing is created until Confirm |

Data access: every tool runs with the signed-in user's company (`ToolContext`), never ids from the model.
Choices in forms come from the server (`source`: addresses, truck types, package units, materials), never from
the model.

### Book a shipment page

`/shipments/new` (`frontend/src/app/(shipper)/shipments/new/page.tsx`) is already one page, named "Book a
shipment" in the sidebar flow, Home and Shipments buttons. Fields: pickup, drop, pickup date, reporting time,
weight + unit, truck type (chips), body type, materials (name, packages, unit, optional dimensions), delivery
order no., budget, how to find a carrier (Contract with ticked carriers / Broadcast with quote window), receiver
contact and notes. APIs: `/addresses`, `/bookings/recent`, `/bookings/lane-info`, `/bookings/preview`,
`POST /bookings`. Review step = `BookingConfirmCard`; nothing is booked before Confirm.

"Book a truck" survives only inside the assistant (starter card, welcome text, fake model phrases).

## 2. Interaction problems found

1. The chat opens on a list of typed questions; every path starts with typing or with a model round trip.
2. The booking form in chat is a wizard: one field, Next, one field, Next (11 required steps).
3. Tracking, exceptions, carriers and bookings need the user to know what to type (a shipment number, a tab name).
4. Nothing in the chat offers the next relevant step or a way back to the menu; options only appear if the model writes them.
5. On the booking page, pickup date and reporting time must be typed in browser pickers; route, timing and cargo
   fields are mixed in one grid (weight sits with the route).
6. "Book a truck" vs "Book a shipment" naming differs between the assistant and the rest of the app.

## 3. Updated interaction structure

```
Hi <name>! What would you like to do today?
[Book a shipment] [Track a shipment] [View shipments] [Find a carrier] [Manage bookings] [View exceptions] [Other]
```

| Option | Next options (all from real data, own company only) | Ends with |
|---|---|---|
| Book a shipment | Grouped booking card: Route → Schedule → Truck and cargo → Find a carrier, optional details; "Repeat a recent shipment" chips prefill it | Summary card from the existing `prepare` + Confirm booking (existing action) → link to the new shipment |
| Track a shipment | Shipments on the road (`/trips?tab=transit`), search box (number, reference, city) | Status card (status, route, carrier, truck, ETA, last location) + **Open shipment details** |
| View shipments | Shipments tabs with live counts (All, Needs action, In transit, Delivered and billed, Closed) | Records → status card; **Open in Shipments** with the same tab |
| Find a carrier | By route (`/lanes` and their carriers) or browse carriers (`/carriers`, searchable) | Carrier card + **Open Master data** |
| Manage bookings | Waiting for a carrier (new `tab=waiting` on `/trips`) or Needs action | Status card + **Open shipment details** (extend, send again, award, cancel live there) |
| View exceptions | All exceptions, Delayed, At risk, PODs to review (the Home `?view=` rules) | Records → status card; **Open in Shipments** with the view |
| Other | The existing typed-question starters + the text box | Existing AI answers (tools, cards, suggestions) |

Rules applied: clicks first, text box always there (typed text answers an open search, otherwise goes to the AI);
every reply offers Back and Main menu; earlier choices stay clickable to change course; booking groups ask only
for what is missing; a summary card is always shown before anything is created; errors offer Retry.

Book a shipment (chat): a guided submit calls `POST /api/assistant/guide/booking`, which runs the **same**
`createBookingAction.prepare` the AI uses and stores the card in the conversation, so Confirm, stale checks, audit
and history are unchanged. `GET /api/assistant/guide/booking-form` builds the grouped form from master data.

Book a shipment (page): same fields and rules, now in titled groups (Route and timing, Truck and cargo, How to
find a carrier, optional receiver details) with one-click date and reporting-time chips.

## 4. Test results (Playwright)

New specs: `assistant.guided.ui.spec.ts` (12), `book-shipment.guided.ui.spec.ts` (5), `assistant.guided.api.spec.ts` (6),
`assistant.guided.phone.spec.ts` (2), `assistant.guided.tablet.spec.ts` (1). All 26 pass.

Full suite (api, ui, ui-phone, ui-tablet), compared with a clean `main` run on the same machine:

| Run | Passed | Failed | Skipped |
|---|---|---|---|
| `main` (baseline) | 342 | 138 | 18 |
| this branch | 367 | 138* | 18 |

\* The same tests that already fail on `main` (stale truck types such as `20ft SXL`, `/trips/` links now `/shipments/`,
old wording; see open PR #23). The 3 demo-count tests that first failed here were caused by a new API test booking in
the demo company; it now books in the seed company and they pass. No test that passes on `main` fails on this branch.

Screenshots: `docs/assistant/screenshots/` (desktop 01-18, phone 20-23, tablet 24).

## 5. Assumptions and limitations

- Labels follow the app's sentence case ("Book a shipment", "Track a shipment"), not the title case in the request.
- Both workspaces have a guided menu; the carrier's is described in [CARRIER-GUIDED-CHAT.md](CARRIER-GUIDED-CHAT.md).
- Guided lookups (track, lists, carriers) are read-only views over existing APIs and are not saved in Past chats;
  the guided booking and anything sent to the AI are saved.
- "Find a carrier" shows lanes and carrier master data; contract rates per route appear on the booking card itself
  (from `lane-info` via the booking action), as on the booking page.
- Lists show the latest 6 records with a link to the full page; the chat is not a replacement for the Shipments list.
- Truck types in the chat use their master-data names (e.g. `32ft SXL`); the booking page shows the display labels.

## 6. Compact redesign (shipper and carrier)

- Look: one type scale and one chip/button style in `frontend/src/constants/assistant.styles.ts`. Panel 920 px wide, header 48 px,
  one-row message box. Chips are 32 px with a mouse and 44 px on touch. A choice with more than 6 options is a dropdown.
- Booking: repeat chips are deduplicated; a repeated value that is no longer offered (a retired truck type) is asked again; past dates
  and times cannot be chosen; options under a card follow its state (waiting, confirmed, cancelled, expired).
- New chat, or opening a past chat, drops any reply still loading for the old one.
- Past chats do not link shipments named in old AI replies, except the ones on a booking card.
- Tests: `assistant.guided.compact`, `assistant.guided.fixes`, `assistant.guided.carrier.phone`. Before and after:
  `screenshots/00-before-after-desktop.png` and `screenshots/00-before-after-phone.png`.

## 7. Five-step booking, method first (December 2026)

Same order as the Book a shipment page. Design:
[2026-12-16-booking-method-first-availability-design.md](../superpowers/specs/2026-12-16-booking-method-first-availability-design.md)
(the earlier [five-step design](../superpowers/specs/2026-12-16-assistant-booking-5-steps-design.md) is superseded in its step order).

| Step | Asked | Notes |
|---|---|---|
| 1 Method | Contract or Broadcast; for Contract, tick at least one contract | Broadcast moves on by itself; nothing is ticked for the user. `GET /assistant/guide/booking-contracts` |
| 2 Route | Pickup, drop | Who can carry the route shows as soon as both are chosen (`GET /assistant/guide/route-availability`); no auto-advance. Tapping a truck type picks it; uncovered contracts are warned, other contracts have Add; no availability gives the message and its actions at once. Continue stays possible unless nobody can be asked |
| 3 Shipment | Material, packages, unit, weight, pickup date, reporting time; optional details | As before |
| 4 Transport ("Finalize transportation") | Truck type, body type; Contract: the ticked contracts at their rate for this lane, truck and date; Broadcast: carrier count and quote window; optional budget; free-truck state for the chosen truck and date | A ticked contract with no rate for the truck is a problem that blocks Review; never dropped or swapped. `GET /assistant/guide/booking-carriers` gives rates |
| 5 Review | Confirm booking, Edit details, Cancel | The existing card, with a "Truck availability" line |

- The method can be changed from its answer row until Confirm; every other answer is kept. Ticked contracts are kept by carrier id
  in `values.contracts`; the `carriers` answer sent to the server is derived from them (`contracts` itself is never sent).
- Repeat a recent shipment never picks the method: it opens at step 1, then jumps to the first card still unanswered.
- Code: `frontend/src/components/assistant/booking/` (`StepMethod`, `StepRoute`, `StepShipment`, `StepCarrier`), reusing
  `useRouteAvailability`, `RouteAvailability` and `ContractPicker` (`compact` for the chat's type scale).
- Tests: `assistant.method-first.ui`, `assistant.method-first.phone`, `assistant.booking-steps.*`, `assistant.guided.*`,
  `book-shipment.guided.ui`. Screenshots: `screenshots/method-first/` and `40-booking-*` to `49-booking-*`.
- Not covered: several trucks per booking, payment terms, several materials or package dimensions (use the booking page).

## 8. Repeat or new, with suggestions (December 2026)

Design and field groups (reusable, rechecked, always fresh):
[2026-12-17-fast-repeat-booking-design.md](../superpowers/specs/2026-12-17-fast-repeat-booking-design.md).

- After Contract or Broadcast: **Repeat a previous shipment** or **Create a new shipment** (only with booking history).
- Repeat: two template cards (reference, route, booked date, carrier, truck and body, method, goods) and the rest under More options
  with a filter; typed words search every past shipment (`GET /assistant/guide/booking-templates?q=`). Cancelled shipments and
  ones with a rejected approval are never templates. A pick makes a new draft with the next valid day at the usual time; the
  truck and the contract are checked again, and the old contract carrier is ticked again only while it still has a rate.
- New: What (usual goods with packages and weight), Where (usual routes, both places in one tap), the truck, When (the next valid
  day at the usual time, or a date and time) and the summary. "Something else" / "Another route" fall back to the plain questions.
- Summary: the same server-prepared card and Confirm, with **Change** on each line (a list, date, time or typed value in the card),
  **Suggested** on values that came from a template or habit, and **+ Add a detail**. A change is checked with the booking's own
  rules, then the card is prepared again in the same place; a change that needs a new answer asks it in the chat.
- Without history the flow is the plain one above (no empty suggestion steps).
- Book a shipment page: the same templates (search and Show more), the same next-date rule, and "Your usual" routes and goods.
- Tests: `assistant.fast-booking.ui`, `booking.templates.api`. Screenshots: `screenshots/fast-booking/`.

## 9. Typed messages and the AI (December 2026)

**Why "new shipemt" showed "The assistant is not switched on for your company yet".** Typed text goes through three
steps (`AssistantPopup.route`): an answer to the open question (`talk.say`), then a local phrase (`talk.free`: greetings,
help, a menu action in other words, a shipment number), else the AI (`POST /assistant/messages/stream`). Two things
went wrong together:

1. The local phrase rules had no typo tolerance, so "new shipemt" did not match *Book a shipment* and went to the AI.
2. The API picks the model in `assistant.service.chatModel()`: Azure OpenAI when `AZURE_OPENAI_ENDPOINT`,
   `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_DEPLOYMENT` are set, otherwise a 503 `ASSISTANT_NOT_CONFIGURED`. The local
   `backend/.env` has none of them, so every message that reached the AI failed, and the error bubble offered nothing
   to do next.

**What changed.**

- Phrases (`utils/assistant-talk/phrases.ts`): small typos are put right against the menu's own words and a short
  list of known words (`fixTypos`, edit distance 1 for 4–6 letters, 2 for 7+). New phrases: "repeat my last shipment"
  (starts the booking in repeat mode), "show my previous shipments" (the shipments list), "book a contract / broadcast
  shipment" (the method is filled in), "change the pickup" with nothing open (says so and offers to book), and more
  greetings ("helo", "hi how are you"). Anything else still goes to the AI: not every message is a booking.
- AI errors never dead-end: `useAssistantChat.send` now returns the error its reply ended in, and the popup adds the
  next steps under the error: *Continue booking* when a booking is open, then the menu actions the text was about
  ("which carriers…" offers *Find a carrier* first), then the rest of the menu (two show, the others under More
  options). Retryable errors keep *Try again*.
- A question that names a choice is not that choice: "what does broadcast mean?" at the method question goes to the
  AI and the question stays open (`asksAbout`); before, it was taken as the answer *Broadcast*.
- While a list with a search is open, a typed question still goes to the AI instead of being searched for.
- The text for `ASSISTANT_NOT_CONFIGURED` says what is missing (the AI on this server) instead of blaming the company.
- One send at a time: a second Enter or click while the first send is under way does nothing.

**To switch the AI on** set the three `AZURE_OPENAI_*` values in `backend/.env` (see `.env.example`) and restart the
API. Nothing in the frontend changes.

Tests: `e2e/tests/assistant.typed-chat.ui.spec.ts`. Screenshots: `docs/assistant/screenshots/typed-chat/`.

## 10. Booking from history, few clicks (December 2026)

**Flow before → after (chat)**

| Path | Before | After |
|---|---|---|
| Repeat a past shipment | Book → method → Repeat → card → Confirm (5) | Book → suggestion card → slot → Confirm (**4**) |
| Familiar new shipment | Book → method → New → goods → route → (truck) → time → Confirm (7–8) | Book → Usual route → method → slot → (truck) → goods preset + Continue → Confirm (**7**) |
| New shipper (no history) | Book → method → pickup → drop → … one question each | Book → Contract Booking / Broadcast Booking → pickup **and** drop in one card → date **and** slot in one card → goods **and** total weight in one card → Confirm |

**Suggestions** (only for shippers with history; only real, non-cancelled, non-rejected shipments of the user's company):
- *Most booked*: the shipment kind (pickup, drop, truck, goods, oversize) booked most often; the newest wins a tie.
- *Last booked*: the newest kind, when it differs.
- *Usual route*: the most frequent pickup → drop.
- *Create a new shipment*; under More options: other past shipments, "Search previous shipments", the menu. Typing a reference, place or goods at the suggestions searches every past shipment.

**Auto-filled (editable, marked Suggested):** method, pickup, drop, truck, body type, goods, packages, total weight (with a "please check" note), receiver, contract carriers.
**Always fresh / rechecked:** the pickup date and slot are never copied; slot capacity is rechecked at preview and at booking; contract rates, carrier eligibility and truck availability are re-read for the new date, route and truck.

**Time slots** are 1-hour windows inside the pickup address's working hours (Masters → Addresses → Working hours, e.g. `08:00–20:00`, `9am-6pm`, `24x7`), at least 2 hours from now and at most 60 days ahead. **Trucks per slot** (new, optional, per address) marks a slot Full once that many live shipments report in it; a full slot cannot be chosen or booked, and when a day is full the next free slots (up to 7 days ahead) are offered. Without working hours every hour is offered and the card says the hours are not saved.

**APIs:** `GET /bookings/slots?pickupAddressId=&date=` (page) and `GET /assistant/guide/booking-slots?pickup=&date=` (chat, by address label; shippers only); `Address.slotCapacity` (migration `20261217100000_address_slot_capacity`). Booking preview and create refuse a full slot (`reportingAt`: "That pickup slot at … is full").

**Limitations:** slots are whole hours; capacity counts shipments, not bays per truck size; working hours are one range per day (no lunch breaks or weekly holidays); rates still show in the carriers step and summary rather than on the suggestion card.

Screenshots: `screenshots/history-booking/`. Tests: `booking.history.ui.spec.ts`, `booking.slots.api.spec.ts`.
