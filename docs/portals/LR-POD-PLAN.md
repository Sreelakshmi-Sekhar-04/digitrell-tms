# Consignee tax details, driver details, structured LR, POD verification, receipt and expenses: plan

Status: in progress on branch `claude/project-thread-tkkaga` (extends PR 26). Builds on [PLAN.md](PLAN.md) and [RBAC.md](RBAC.md).
No WhatsApp work. No new trip status. Migration `20261211150000_consignee_tax_lr_pod_expenses` is additive only.

## 1. What already existed and is reused

| Need | Already in the app | How it is reused |
|---|---|---|
| Consignee master | `Consignee` (PR 26): CN number, name, primary contact, one address, default drop address, logins, duplicate check by name/email/mobile | Extended with legal/trade name, business type, GST registration type, GSTIN, PAN, GST state code, CIN, registered address (area, district, state code), designation, payment terms, delivery window, remarks |
| Delivery locations | `Address` (the shipper's saved pickup/drop places, used by `Trip.dropAddressId`) | A consignee's delivery locations are `Address` rows (kind DROP) with `consigneeId`. No second address table. The shipment's `dropAddressId` is the chosen delivery location |
| Receiving contacts | Free text `Trip.receiverContact` | New `ConsigneeContact` (RECEIVING / ACCOUNTS / OTHER); `Trip.consigneeContactId` is the chosen receiving contact |
| Driver master | `Driver` with phone, licence number/class/expiry, UPI | Extended: system code `DR-1001…`, country code, alternate mobile, address, association type, licence issuing state and issue date. Licence document = `FileUpload` (ownerType `DRIVER`, docKey `licence`). Usual truck = existing `Truck.usualDriverId` |
| Driver and truck assignment | `assignTruck` (papers, licence class, busy/overlap checks), `DriverAssignment` history (PR 26) | Unchanged checks; add "driver inactive" / "truck inactive" messages if missing; show the driver's code, licence and carrier in the form |
| Trip milestones | Tracking events REACHED_PICKUP, LOADED, LOCATION, REACHED_DROP and delivery, stored as audit rows | Same events, plus optional remarks, place and photo (`FileUpload` TRIP_FILE, docKey `EVENT:<type>`) |
| Problems | `TripException` with `source`, `reason`, `location` (PR 26) | Category list becomes the 9 in the spec (constants/portal.constants.ts); carrier desk can pick them too |
| POD | `Document` kind POD; a clean POD (QR match, no remarks) was accepted by rule | `Document.podStatus` SUBMITTED / PENDING_VERIFICATION / APPROVED / REJECTED, with uploader, verifier, reason. Pages = `FileUpload` ownerType `POD_PAGE`. **Upload never approves**: a shipper user approves (existing `acceptPod`) or rejects with a reason; the carrier or driver then uploads a new POD. The original is never deleted |
| LR | `Document` kind LR with number from the carrier's `LrSeries`, void + reissue, printable HTML | New `LrDetail` (one per trip) + `LrItem` lines hold the structured LR; `Document.snapshot` freezes the full LR when issued; carrier LR settings (`LrSeries.terms`, `bookingBranch`, `defaultRisk`); PDF download |
| E-way bill | `Document` kind EWAY_BILL with `validUntil` | Reused; validity entered on the LR form |
| Expenses | `DriverExpense` under `DriverSettlement`; add/delete were 501 stubs | Built: driver submits from the driver app (SUBMITTED), carrier desk adds (APPROVED), owner/accounts approve or reject with reason. Only APPROVED counts in the settlement. Never mixed with freight |
| Consignee receipt | `DeliveryConfirmation` (PR 26) | Adds expected quantity (copied from shipped packages), unit, wrong-goods count, PARTIAL outcome, receiver name/contact, delivery location, "recorded on behalf" by a shipper user, and discrepancy resolution (OPEN → RESOLVED with note) |
| Consignor details | Shipper `Company` has `gstin`, `pan`, `address`; pickup `Address` | Printed on the LR from the company and pickup address |
| Lane / distance | `Lane` (no distance) | Distance (km) is entered on the LR; no new route master |

## 2. LR states (derived, no stored status)

`DRAFT` (LrDetail saved, no number) → `GENERATED` (number issued, snapshot frozen, PDF; trip → Ready for pickup as before) → `ISSUED` (truck loaded under it) → `POD_SUBMITTED` (a POD waits for verification) → `POD_VERIFIED` (POD approved). A voided LR stays in the history with its snapshot.

Issuing refuses missing critical data with a list of what is missing: consignor name and address, consignee name and delivery address, from/to, vehicle number, driver name, at least one goods line with packages, description and actual weight, freight payment type. Consignor/consignee GSTIN are printed when present; "Unregistered" when the GST registration type says so.

## 3. Freight on the LR

Three figures are shown side by side and never overwrite each other: **estimated** (booking budget, shipper side only), **agreed** (`Trip.awardedAmount`) and **LR freight** (`LrDetail.freightAmount`, defaults to agreed; a different figure needs a remark). GST payer and rate are picked per LR; no rule is hard-coded. Drivers and consignees never see freight.

## 4. Permissions added (constants/permission.constants.ts)

| Permission | Who |
|---|---|
| `lr.view` | all shipper roles, OWNER, TRAFFIC_MANAGER, ACCOUNTS |
| `lr.manage` (draft, issue, void, settings) | OWNER, TRAFFIC_MANAGER |
| `pod.verify` | LOGISTICS_HEAD, APPROVER |
| `delivery.record_receipt` (on behalf of a consignee without login) | LOGISTICS_HEAD, APPROVER, BOOKING_EXECUTIVE |
| `delivery.resolve_discrepancy` | LOGISTICS_HEAD, APPROVER |
| `expense.submit` | DRIVER (own trip), OWNER, TRAFFIC_MANAGER |
| `expense.review` | OWNER, ACCOUNTS |

## 5. Screens changed (no new app, no redesign)

- Shipper › Master data › Consignees drawer: sections Business, Tax and registration, Registered address, Delivery locations, Contacts, More.
- Shipper › Book a shipment: after the consignee, pick the delivery location (fills the drop) and the receiving contact; quick-create stays inline.
- Shipper › Shipment detail: one Parties card (consignor and consignee with GSTIN, pickup and delivery address, receiving contact), LR card (state, number, view/PDF, history), POD review (pages, approve / reject with reason), Receipt card (expected vs received vs difference, outcome, photos, resolve).
- Carrier › Fleet › Drivers drawer: driver code, country code, alternate mobile, address, association, licence state, issue date, licence file.
- Carrier › Load: LR form in 8 sections (header, consignor/consignee, route, truck/driver, goods, freight, terms, signatures/POD) with preview and PDF; POD upload with several pages; expenses review.
- Carrier › Company profile › LR series: terms, default booking branch, default risk.
- Driver app: remarks/photo on steps, 9 problem categories, multi-page POD, expenses.
- Consignee app: partial / wrong goods, receiver name, expected vs received.
