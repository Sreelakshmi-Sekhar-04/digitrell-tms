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
