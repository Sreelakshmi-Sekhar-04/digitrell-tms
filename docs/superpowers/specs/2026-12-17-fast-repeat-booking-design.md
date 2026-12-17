# Faster booking in the assistant: repeat or suggested new shipment

Goal: a repeat or familiar booking in the chat takes 3–5 real user actions instead of 7–10, with the same rules,
APIs and Confirm as today. Builds on `2026-12-16-assistant-conversation-design.md` (one question per message, 2 chips +
More options) and `2026-12-16-booking-method-first-availability-design.md` (method first, live availability).

## Fields of a booking

| Group | Fields | How it is handled |
|---|---|---|
| **Reusable** (copied from a template or a suggestion) | pickup and drop address, truck type, body type, material name(s), package unit, package quantity, weight and unit, the usual reporting time (time of day only), receiver contact, oversized | Prefilled, marked *Suggested* in the summary, editable in place |
| **Needs rechecking** (never trusted from the old shipment) | address still saved and active; material and unit still in the masters; truck type still offered for the method and route (`route-availability`); free trucks on the new date; contract active and covering the route, truck and date (`booking-carriers` / lane-info, the same `sourcing.service` rules); the contract carrier of the old shipment still having a rate; rates; quote window | Fetched again for the new date and route. A carrier or truck that no longer qualifies is said and left out, never silently kept or swapped |
| **Always fresh** | pickup date, reporting date, a changed quantity or weight, notes / instructions, reference, delivery order number, budget | Never copied. The date is the next valid one (today if the usual time is still ahead, else tomorrow) and is shown as a suggestion with date and time pickers |

Templates never come from cancelled shipments or from shipments whose booking approval was rejected.

## Flow (chat)

1. Method: Contract or Broadcast (unchanged, first).
2. With booking history: **Repeat a previous shipment** or **Create a new shipment**. Without history this question is skipped
   and the existing simple flow runs (no empty suggestion steps).
3. Repeat: compact cards (reference, pickup → drop, booked date, carrier, truck and body, method, goods), two shown, the rest
   under More options with a filter; typing searches all of the user's shipments. Picking one starts a **new** draft.
   Suggested date and usual time, truck and contracts rechecked; the old shipment's contract carrier is pre-ticked only when it
   still has a rate for this route, truck and date. Then the summary.
4. New: What (frequent goods with qty and weight) → Where (frequent routes, pickup and drop in one tap) → truck → When
   (next valid date at the usual time, or pick) → the summary. "Something else" at any step falls back to the plain questions.
5. Summary: the existing server-prepared card (same preview, validation, stale check and Confirm), now with each value editable
   in place and suggested values marked. A change re-runs the rules and replaces the card; a change that needs a new answer
   (a truck no longer offered) asks it in the chat. Nothing is created or broadcast before Confirm.

## Web page

`/shipments/new` uses the same template list (same exclusions, search and more) and the same next-date rule, and offers
the same frequent routes and goods as one-click fills. Booking, preview and create are unchanged.

## API (read only, no schema change)

- `GET /api/bookings/recent?q=&limit=` → `{ recent: BookingTemplate[] }` (default 3; adds number, carrier, method, usual time, times booked).
- `GET /api/bookings/suggestions` → `{ goods, routes, usualTime }`.
- `GET /api/assistant/guide/booking-form` gains `templates` data on each recent entry and `suggestions`; `GET /api/assistant/guide/booking-templates?q=` searches.
