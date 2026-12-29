# Home shipment states: the contract

Status: reference. Owners: Meena (shipper Home), Kiran (carrier Home). Checked against the code on 2026-12-18.
Code: shipper `backend/src/modules/insights/home.service.ts`, `backend/src/modules/trips/trip-attention.ts`, `frontend/src/components/dashboard/` (`HomeDecisions`, `HomeKpis`, `ExceptionsCard`); carrier `backend/src/modules/carrier/loads/home.actions.ts`, `home.service.ts`, `home.board.ts`, `frontend/src/components/carrier/CarrierHomeCards.tsx`.

## Phase 1 scope

Home answers three questions: (1) what is happening, (2) what needs my attention, (3) what to do next. This is the approved scope. Meena and Kiran build to it as the rule.

Phase 1 events:

- Shipper: Quotes received (Compare & award), No quotes received, Truck not assigned (exceptions card, Remind carrier), In transit (tile), Delayed / at risk (tile and exceptions), POD awaiting review.
- Carrier: New quote requests, Truck assignment pending, Active shipments (tile), Delayed / at risk (tile and exceptions), POD upload pending, Invoice pending.

Everything else in the master table is "later phase" unless already built. Existing approval rows (award, exception, claim, invoice, payment, driver advance) stay.

## 1. Purpose and the rule

A shipment appears on Home only while someone must act or something is going wrong. Anything else lives in the Shipments list.

Five display locations, defined once:

| Location | What it is | Needs action? |
|---|---|---|
| Tile | A count at the top of Home. Links to a filtered Shipments list. | No |
| Action list | Shipper "Needs your action"; carrier "Needs your action". One row per item with a button. Every row shows a priority pill (Urgent / High / Normal). | Yes |
| Exceptions card | "Shipment exceptions": trips that are late or going wrong. Row opens the shipment. | Look, maybe act |
| Bell | In-app notification (`notification` table). Never an item on Home. | No |
| None | Shipments list only. | No |

Priority: `urgent`, `high`, `normal`. Sort: urgent, then high, then normal; inside a level, soonest due first, else longest waiting first. Home shows the top 5 and a "View all" link (the API returns more: shipper 15, carrier 20).

Current sort in code: carrier sorts by `dueAt`, else `waitingSince`, ascending. Shipper sorts by `waitingSince` (oldest first), then `dueDate`; the page then re-sorts by priority only (stable). Due date is therefore only a tie-break on the shipper side. See Gap 7.

## 2. Master table

Key. Shipper roles: any user sees the list; Approve needs the amount within the user's limit, and claims need `LOGISTICS_HEAD`. Carrier roles: OPS = owner + traffic manager; BILL = owner + accounts.
Routes: shipper trip `/shipments/{tripId}`, shipper approvals `/approvals`; carrier trip `/carrier/shipments/{id}`, carrier approvals `/carrier/approvals`.

| # | Event | Trip status | Responsible | Shipper display | Carrier display | Trigger condition | Priority rule | Action (button, route) | State |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Booked / quotes requested | `BOOKED`, `QUOTES_REQUESTED` | Carrier (to quote) | None | Action list (`QUOTE_REQUEST`, OPS) + Bell `LOAD_OFFER` | Offer open to this carrier, not yet quoted or passed | By close time: urgent at or under 2 h, high at or under 6 h, else normal | Carrier: Quote, `/carrier/shipments/{id}` | Built |
| 2 | No quotes, round closing | `QUOTES_REQUESTED` | Shipper | Action list (`NO_QUOTES`) + Bell `OFFERS_EXHAUSTED` | None | Round open, 0 quotes, `quoteDeadline` within 2 h or passed, `quotesClosedAt` empty; or round closed with all offers expired and 0 quotes. A trip is never both `NO_QUOTES` and `ALL_PASSED` | Urgent | Shipper: Open shipment, `/shipments/{tripId}` | Phase 1. Open round built; closed-expired round to build (Gap 4 resolved: yes) |
| 3 | Quotes received, ready to award | `QUOTES_RECEIVED` | Shipper | Action list (`QUOTES_IN`) + Bell `QUOTE_RECEIVED` / `QUOTES_RECEIVED` | None (carrier sees only its own quote) | At least 1 quote, no carrier awarded, no pending AWARD approval | Urgent if pickup within 24 h or window closed; high within 48 h; else normal | Shipper: Compare & award, `/shipments/{tripId}`. Same rule drives the tile "Quotes to award" (`/shipments?view=to_award`) | Built; tile is phase 1 |
| 4 | All carriers passed | `QUOTES_REQUESTED` | Shipper | Action list (`ALL_PASSED`) + Bell `OFFERS_EXHAUSTED` | None | Round over, no open offer, every asked carrier `DECLINED`, 0 quotes. Not shown if the trip is `NO_QUOTES` (expired offers) | Urgent | Shipper: Open shipment, `/shipments/{tripId}` | Built |
| 5 | Award above limit (approval) | `QUOTES_RECEIVED` | Shipper approver | Action list (`AWARD`) + Bell `AWARD_APPROVAL` | None | Pending AWARD approval | Urgent if waiting over 48 h; high over 24 h; else normal | Shipper: Approve (if within limit) and Review, `/shipments/{tripId}` | Built |
| 6 | Awarded, carrier accepted | `AWARDED` | Carrier (next: assign truck) | Bell only for offer accept (`OFFER_ACCEPTED`) and contract-rate accept (`QUOTE_RECEIVED`); none for a shipper award | Bell `OFFER_ACCEPTED` ("You won") + row 7 | Award done or carrier accepted the offer | n/a | None | Built for offers; Gap 1 for a shipper award |
| 7 | Truck not assigned before pickup | `AWARDED`, `SOURCING_TRUCK` | Carrier (OPS) | Exceptions card (`NO_TRUCK_DRIVER`) with Remind carrier | Action list (`ASSIGN_TRUCK`) | No truck or driver, pickup (reporting time, else end of pickup day) within 24 h or passed | Carrier: urgent within 12 h of pickup, high within 24 h, else normal (no pickup date: normal) | Carrier: Assign truck, `/carrier/shipments/{id}`. Shipper: Remind carrier | Built |
| 8 | Truck confirmed / ready for pickup | `TRUCK_CONFIRMED`, `CLEARED`, `READY_FOR_PICKUP` | Carrier | None | Bell "Truck assigned for SH-…" (truck number, driver name and mobile, pickup time); Bell "Truck changed for SH-…" if the truck is replaced. Still no Home row | Truck and driver assigned | n/a | None | Truck bells built in this phase (Gap 1); the shipper-made-award bell stays a later phase |
| 9 | Pickup missed | `AWARDED` to `READY_FOR_PICKUP` | Carrier | Exceptions card (`MISSED_PICKUP`) | None (health rule ignores pre-pickup trips) | Before pickup, truck was due at the plant and has not left | Shipper: severity 80 of 100 (below delayed, above no-truck). Carrier: same rule, only for trips with a truck assigned whose pickup time has passed. Trips with no truck stay only as `ASSIGN_TRUCK` (row 7) | Shipper: open shipment. Carrier: open shipment | Shipper built; carrier phase 1 (was Gap 2) |
| 10 | In transit, on time | `IN_TRANSIT` | Carrier | Tile "In transit" ("Arriving today" removed) | Tile "Active shipments"; active board, no Home exception | In transit, not delayed, not at risk | n/a | Shipper tile opens `/shipments?view=in_transit`. Carrier tile opens `/carrier/shipments?tab=transit` | Built; arriving-today removal is phase 1 |
| 11 | Delayed / at risk | `IN_TRANSIT`, `ON_HOLD` | Carrier | Tile "Delayed / at risk" + Exceptions card (`DELAYED`) | Tile "Delayed / at risk" (opens `/carrier/shipments?tab=transit`) + Exceptions card (delayed / at-risk) | Shipper: delayed = past the expected delivery time and not delivered; at risk = in transit and due within 6 h, or (in transit or on hold) the reported arrival is after the expected delivery time. Carrier: past it = delayed; within 6 h, reported arrival after it, on hold, or no update for 12 h = at risk | Exceptions are not priority-ranked: delayed first (longest late first), then others | Open shipment | Built |
| 12 | No tracking update | `IN_TRANSIT` | Carrier | Exceptions card (`NO_TRACKING`) | Exceptions card with the chip "No tracking update" (still counts as at risk) | No location update for 12 h or more, or none yet | As row 11 | Shipper: open shipment (Remind from insight actions). Carrier: open shipment | Shipper built; carrier chip is phase 1 (was Gap 2) |
| 13 | Missing documents | `READY_FOR_PICKUP`, `IN_TRANSIT` | Carrier | Exceptions card (`MISSING_DOCS`) | None | No LR or e-way bill on file | Shipper: severity 50 (lowest) | Shipper: open shipment | Shipper built; carrier Gap 6 |
| 14 | On-road exception, fix proposed | `ON_HOLD` | Shipper approver | Action list (`EXCEPTION`) + Bell on decision to carrier (`FIX_APPROVED` / `FIX_REJECTED`) | Active board (on hold); Bell `FIX_APPROVED` / `FIX_REJECTED` | Carrier reported a problem with a fix; approval pending | Always urgent | Shipper: Approve and Review, `/shipments/{tripId}` | Built. Problem reported without a fix: no shipper row or bell (Gap 3) |
| 15 | Delivered, POD missing (carrier) | `DELIVERED` | Carrier (OPS) | None until the carrier uploads a non-void POD (then row 16) | Action list (`UPLOAD_POD`) | Delivered, no non-void POD document | Age since delivery: urgent over 3 days, high over 1 day | Carrier: Upload POD, `/carrier/shipments/{id}` | Built. A clean POD is accepted automatically (see row 16), so it never leaves this row for the shipper's review |
| 16 | Delivered, POD to review (shipper) | `DELIVERED` | Shipper | Tile "PODs to review" + Action list (`POD`) + `pods_pending` view | None for a non-clean POD (bell `POD_ACCEPTED` on accept). A clean POD (LR number matched, no remarks, no damage or shortage, no consignee remarks; `billing.service.ts` `podReceivedTx`, BRD §4.10) is accepted automatically, moves to `POD_RECEIVED` and never reaches "PODs to review". The shipper gets Bell "POD accepted automatically for SH-…"; the carrier keeps `POD_ACCEPTED` | Status `DELIVERED` and the carrier has uploaded a non-clean, non-void POD (only non-clean PODs reach the shipper's tile and action row). `waitingSince` = POD upload time | Urgent over 3 days, high over 1 day (counted from upload) | Shipper: Review POD, `/shipments/{tripId}` | Phase 1 (upload condition to build; removes overlap with row 15). Carrier rail hides this insight (Gap 5, later phase) |
| 17 | Claim raised | `DELIVERED`, `POD_RECEIVED` | Shipper head, then carrier | Action list (`CLAIM`) while awaiting the head | Action list (`CLAIM_RESPONSE`, OPS) + Bell `CLAIM_RAISED` | Shipper: claim awaiting `LOGISTICS_HEAD`. Carrier: claim `RAISED` | Shipper: as row 5. Carrier: age rule, urgent over 3 days, high over 1 day | Shipper: Approve (head only) and Review. Carrier: Respond, `/carrier/shipments/{id}` | Built |
| 18 | Invoice not raised | `POD_RECEIVED` | Carrier (BILL) | Tile none | Action list (`CREATE_INVOICE`) + Tile "Invoice pending" (was "Unbilled after POD"; opens `/carrier/shipments?tab=delivered`) | POD accepted, no open claim, no pending owner approval | Age rule: urgent over 3 days, high over 1 day | Carrier: Create invoice, `/carrier/shipments/{id}` | Built |
| 19 | Invoice above carrier limit | `POD_RECEIVED` | Carrier owner only | None | Action list (`INVOICE`) | Pending invoice approval | High after 24 h, else normal (never urgent) | Carrier: Review, `/carrier/approvals` | Built |
| 20 | Driver advance approval | `IN_TRANSIT` and others | Carrier owner + accounts | None | Action list (`DRIVER_ADVANCE`); own request shown but not approvable | Pending advance approval | High after 24 h, else normal | Carrier: Review, `/carrier/approvals` | Built |
| 21 | Invoice to pay (shipper approval) | `INVOICED` | Shipper approver | Action list (`PAYMENT`) + Bell to carrier `INVOICE_APPROVED` / `INVOICE_QUERIED` | Tile "Payments to collect" | Invoice raised and not auto-approved (auto only at autonomy level 2, under the payment limit, all checks pass) | Waiting rule as row 5; urgent past due date; at least high within 3 days of due date | Shipper: Approve and Review, `/shipments/{tripId}` | Built |
| 22 | Payments to collect | `INVOICED` | Shipper | Bell `PAYMENT_REMINDER` (when carrier reminds) | "Payments to collect" card, shown when unpaid count > 0; Bell `INVOICE_PAID` | Invoice not paid | n/a | Carrier: opens `/carrier/shipments?tab=delivered` | Built |
| 23 | Closed | `CLOSED` | none | None | None | Paid | n/a | None | Built |
| 24 | On hold | `ON_HOLD` | Depends on cause | Cause 1 (carrier problem): row 14. Cause 2 (refused delivery): Bell `DELIVERY_REFUSED`, no Home row. Else Delayed if past ETA | Active board (on hold, at risk) + Bell `DELIVERY_REFUSED` | Status `ON_HOLD` | See rows 11 and 14 | Refused delivery decision: deliver again, return or hold, on the shipment page | Partly built (Gap 3) |
| 25 | Cancelled by carrier after award | would be `CANCELLED` or back to `QUOTES_RECEIVED` | Shipper (re-tender) | Nothing | Nothing | No carrier-cancel endpoint exists today; only the shipper cancels (`TRIP_CANCELLED` bell to carrier) | Proposed urgent | Proposed: Re-tender | Gap 3 (feature and Home row) |

Row 6 note: for a shipper-made award there is no separate carrier accept step. The carrier is told "You won" (`OFFER_ACCEPTED`); the shipper gets no bell. For sequential offers (`loads/:id/accept`) and contract rates the shipper does get a bell.

### Non-shipment items

| Item | Shipper | Carrier | Trigger | Priority | Action | State |
|---|---|---|---|---|---|---|
| Rate card expiring | Action list (`RATE_CARD`) | None | Carrier rate card ends within the alert window | Urgent at 7 days or fewer, high at 14 or fewer, else normal | Open rate cards, `/masters?tab=rate-cards` | Built |
| Free trucks tomorrow | None | Removed from Home (phase 1) | n/a | n/a | None | Removed from Home |
| Average margin | None | Removed from Home (phase 1) | n/a | n/a | None | Removed from Home |

Tiles (phase 1).

- Shipper: Quotes to award (new; same rule as `QUOTES_IN`; `/shipments?view=to_award`), In transit, Delayed / at risk, PODs to review. "Arriving today" is removed. The PODs-to-review tile and the `pods_pending` view count only trips where the carrier has uploaded a non-void POD.
- Carrier: Quote requests open (`/carrier/shipments?tab=action`), Active shipments (in transit; `tab=transit`), Delayed / at risk (`tab=transit`), Invoice pending (was Unbilled after POD; `tab=delivered`). Trucks free tomorrow and Average margin are removed. The API keys `openRequests`, `freeTomorrow`, `unbilled`, `margin` are the current ones; Kiran sets the new keys.

## 3. Gaps to build

| # | Gap | Owner | Note |
|---|---|---|---|
| 1 | Shipper bell for "carrier accepted award" (shipper-made award) and "truck assigned". Today the shipper gets `OFFER_ACCEPTED` only for sequential offers and `QUOTE_RECEIVED` for contract-rate accepts. The "truck assigned" half is now built in this phase (Bell "Truck assigned for SH-…", and "Truck changed for SH-…" on replacement). | Meena (bell), Kiran (send from assign) | Truck half built in this phase. The shipper-made-award bell stays a later phase. Bell only, no Home row |
| 2 | Carrier exceptions for "pickup missed" and a clear "no tracking update" label. `tripHealth` returns on-track for any trip not `IN_TRANSIT` or `ON_HOLD`, so a missed pickup never shows. Stale tracking shows only as "at risk". | Kiran | Built in phase 1. Pickup missed only for trips with a truck assigned and pickup time passed (reuse the shipper `MISSED_PICKUP` rule); stale tracking shows the chip "No tracking update" |
| 3 | Shipper urgent "re-tender" row when a carrier cancels, or a trip goes on hold, after award. There is no carrier cancel action today, so this needs that action first. A reported problem with no fix, and a refused delivery, put the trip on hold with no shipper Home row. | Meena (row), Kiran (carrier cancel) | Later phase. Proposed priority: urgent |
| 4 | Whether a quote round where all offers expired with no declines counts as "No quotes". | Meena | Resolved: yes. Row 2 covers it; a trip is never both `NO_QUOTES` and `ALL_PASSED` |
| 5 | Carrier AI rail hides `PODS_PENDING` as a duplicate, but that insight also covers PODs awaiting shipper acceptance, which no carrier Home row shows. Recommend un-hiding it (remove it from `CARRIER_DUPLICATES` in `AiInsightsRail.tsx`). | Kiran | Later phase. Shipper rail keeps hiding it (row 16 lists it) |
| 6 | Carrier has no Home row for missing LR or e-way bill, though the carrier issues the LR. | Kiran | Later phase. Found while checking; not in the brief |
| 7 | Sort order differs from section 1: shipper uses oldest waiting first and treats due date as a tie-break; shipper "View all" goes to `/approvals`, which lists approvals only, so POD, quote and rate-card rows are not in it. | Meena | Later phase. Align sort to the rule; decide the View all target |

## 4. Open questions for the user

1. Closed: should an all-expired quote round show as "No quotes"? Answered yes (see Gap 4).
2. Later phase. Gap 3: may a carrier cancel after award at all, or only ask the shipper to release the load? Default used: not possible today.
3. Later phase. Should "at risk" mean the same on both desks? Shipper: in transit and due within 6 h, or a reported arrival after the expected delivery time. Carrier: also on hold, or no update for 12 h. Default used: leave as is.
4. Later phase. Should the carrier see "POD awaiting shipper" on Home (Gap 5), or only on the rail?
5. Later phase. Gap 7: should shipper "View all" open a page covering every decision kind? Default used: keep `/approvals`.
6. Later phase. A policy setting "Review every POD myself" so a shipper can opt out of automatic acceptance of clean PODs. Not built; the user chose the bell for now. Default used: clean PODs are accepted automatically.
