> **Superseded in step order** by [2026-12-16-booking-method-first-availability-design.md](2026-12-16-booking-method-first-availability-design.md): the chat now asks method, route (with availability), shipment, transport, review.

# Assistant: Book a shipment in five interactions (approved 2026-12-16)

**Why:** shippers find booking through the assistant too long. Goal: a standard booking in 4-5 main interactions, mostly
taps, with every rule of the Book a shipment page kept. Anti-goal: one big form, or fewer clicks by dropping required data.

## Current and proposed

| Booking | Cards today | Cards proposed | Taps today | Taps proposed |
|---|---|---|---|---|
| Broadcast | 6 (route, schedule, cargo, carrier, form review, summary) | 5 | 13 | 13 |
| Contract, several carriers | 8 (as above, then carriers and form review again) | 5 | 16 | 13 |
| Repeat a recent shipment, Broadcast | 5 | 3 | 9 | 8 |

A tap is a click or one filled field. Counts are from the code and specs before the change.

## The five interactions

Progress reads "Shipment booking: Step N of 5".

1. **Where would you like to move your shipment?** Pickup, drop. Searchable; recent places first, as one-tap chips. Same address twice is refused at once.
2. **What are you shipping, and when?** Material (list or new text), packages, package unit, weight + unit, pickup date, reporting time. Optional, folded: reference, delivery order no., receiver contact, notes.
3. **What type of vehicle do you need?** Truck cards from the TruckType master with capacity; optional body type from the BodyType master ("Any body type").
4. **How would you like to arrange transportation?** Only the methods this lane, truck and date has. Contract: the company's own contract carriers with rate, the recommended one ticked. Broadcast: how many carriers are asked, quote window (company default shown). Optional budget flags carriers over it, never blocks.
5. **Review and confirm.** The existing confirm card: Confirm booking, Edit details, Cancel; then the reference and a link to the shipment.

Rules: a step made only of taps moves on by itself once complete; others have one Continue. Continue is always pressable and
shows a message on each missing field. Edit keeps every answer; changing route, truck or date refreshes only the carrier
choices and says so. Repeat fills route, truck, body type, material, package unit and weight (shown, editable); date, time and
quantity are always asked. Nothing is booked before Confirm. When the lane has one method only, it is preselected and shown.

## Approaches

- **Chosen: improve the existing cards** for the guided booking; same prepare, confirm, stale check, audit and API.
- One large form: fewest cards, but ruled out by the request.
- The AI asks in conversation: slower, needs typing, less predictable.

## Out of scope

Number of vehicles (a booking is one truck; needs a schema change), payment terms (not part of booking), several materials
and package dimensions (the booking page, linked from the chat). The AI's own forms and the carrier chat stay as they are.
