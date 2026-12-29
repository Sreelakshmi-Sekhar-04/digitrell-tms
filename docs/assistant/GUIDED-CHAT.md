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
order no., budget, how to find a carrier (Contract with one chosen carrier / Broadcast with quote window), receiver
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
| 1 Method | Contract or Broadcast; for Contract, choose one contract carrier (only it gets the enquiry) | Broadcast moves on by itself; nothing is ticked for the user. `GET /assistant/guide/booking-contracts` |
| 2 Route | Pickup, drop | Who can carry the route shows as soon as both are chosen (`GET /assistant/guide/route-availability`); no auto-advance. Tapping a truck type picks it; uncovered contracts are warned, other contracts have Add; no availability gives the message and its actions at once. Continue stays possible unless nobody can be asked |
| 3 Shipment | Material, packages, unit, weight, pickup date, reporting time; optional details | As before |
| 4 Transport ("Finalize transportation") | Truck type, body type; Contract: the one chosen contract at its rate for this lane, truck and date; Broadcast: carrier count and quote window; optional budget; free-truck state for the chosen truck and date | A ticked contract with no rate for the truck is a problem that blocks Review; never dropped or swapped. `GET /assistant/guide/booking-carriers` gives rates |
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

## 10. Capacity left and carrier warnings on the card (December 2026)

In a Contract booking each carrier line on the card is `name · rate · 12 of 40 left this month`, and under it at most one
amber line starting with the warning sign (the most serious warning from this shipper's own trips with that carrier, e.g.
"Late to pickup on 2 of the last 5 shipments"). A carrier with no limit shows no "left" text; a new carrier shows no
warning line on the card (the booking page says "No history with you yet"). The number is the monthly total the shipper set on
the carrier in Master data, or the lane commitment when that has less room. A carrier at its monthly total is not offered, with
the same wording as a used-up commitment. Rules, thresholds and fields: `docs/shipper/API.md`. The workflow and step order are
unchanged, and the "left" text is not sent to the AI model.

## Messages grouped by shipment and by day

Chat messages are grouped by shipment (`components/assistant/ShipmentGroups.tsx`, `utils/assistant-groups.utils.ts`). The groups sit under day headings in India time: "Today", "Yesterday", else "20 Dec", and "Earlier" when a message has no time. A group goes under the day of its latest message, newest day first. Inside a day, groups that need action come first, then the newest. The General group is placed the same way. In the plain message list, a heading shows whenever the day changes (`dayDivider`). Test: `e2e/tests/assistant.groups-days.ui.spec.ts`.

## Chat and web app stay in sync (data bus)

One client bus, `frontend/src/lib/dataSync.ts`, says "something changed" with `{ kind, id?, source: chat | page | remote, via?: tab | poll }`.

- **Emit**: every successful POST/PUT/PATCH/DELETE in `lib/api.ts` (kind and shipment id from the path; `/assistant/actions/*` and steps run through `runAsChat` are `chat`, everything else `page`); the notification poll in `NotificationBell` for each new notification's shipment (`remote`, `poll`). Events are mirrored to the user's other tabs with `BroadcastChannel` (`via: tab`). Reads never emit, so there are no loops.
- **Pages**: `useApi` reads again quietly (no skeleton, scroll kept, same data = no re-render) on any event (250 ms debounce) and when the window regains focus (at most every 10 s). Opt out with `useApi(path, { live: false })`. The carrier availability grid and `useDriverTrip` subscribe the same way.
- **Chat** (`hooks/useAssistantSync.ts`): follows the shipments its messages are about. On a change it reads the shipment again and (1) removes choices that no longer apply (Accept / Pass after the offer was answered, Assign after a truck is set, Award / Broadcast on the shipper side) with a line such as "Accepted on the Shipments page"; (2) if the change was made on a page (this tab or another), adds ONE follow-up: `SH-x accepted on the Shipments page` + the assign step (Assign / Change / Later), `Truck assigned for SH-x` + Issue LR, or `SH-x is now <state>`. The chat's own steps and poll-seen changes only refresh (they already have their own message). Only the tab where the panel is open and visible appends, once per change (de-duplicated by shipment + state), and only when the user is not typing or answering a card.
- **Polling**: unchanged (15 s carrier / 30 s shipper), 10 s while the chat panel is open.
- Test: `e2e/tests/assistant.sync.ui.spec.ts`.

## Documents in the chat (View and Download)

Every document of a shipment can be opened or saved from the chat, for shipper, carrier and driver.

- **Where they appear.** A message about a new document carries its buttons: the LR issued or re-issued, the POD uploaded, the invoice sent, delivery photos, a driver's expense receipt. Both the notification-driven messages (`utils/assistant-notify.ts`) and the sync follow-ups (`hooks/useAssistantSync.ts`, for a change made on a page or in the chat) add them. A group of three or more updates shows only View; open the shipment's Documents for the files.
- **Documents option.** The shipment card (shipper), the load card (carrier), the By shipment group and the driver's trip message have Documents. It lists the LR (number; a voided one shown as Void with the LR that replaced it), the e-way bill (number and valid-until only, there is no file), the POD photo, delivery photos and the invoice. The carrier sees the invoice only with a billing role, as in the load summary.
- **Typed requests.** "show LR for SH-24408", "download POD", "invoice for SH-x", "documents": local rule `docRequest` in `utils/assistant-talk/phrases.ts`, before the AI. Without a number it uses the shipment of the last message. It answers with the file's View and Download buttons (not an automatic open, so a phone never blocks the tab). "issue LR" and "send invoice" stay actions.
- **How.** `utils/document.utils.ts` `openChatDoc(doc, 'view' | 'download')`: View opens the tab in the tap, then loads the file with the session token; Download saves a blob named `LR-<number>.html`, `POD-<shipment>.png`, `INVOICE-<number>.html`. The doc lists are built in `utils/assistant-docs.utils.ts`; the buttons are `components/assistant/DocButtons.tsx` (outside a locked message, so old messages still work).
- **Access.** Only existing scoped endpoints, plus three new read endpoints (same checks as their neighbours): `GET /trips/:id/invoice/print` (shipper), `GET /carrier/loads/:id/invoice/print` (carrier), `GET /driver/trips/:id/lr` and `/driver/trips/:id/pod/photo` (the driver's own trip only; the driver's LR leaves out the freight). Other companies and drivers get 404.
- Tests: `e2e/tests/assistant.docs.ui.spec.ts`, `assistant.docs.api.spec.ts`.
