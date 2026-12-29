# E-way bill generation through a GSP

Status: draft for review. Owner of this document: Leela. Product owner decisions are in section 1.
Government rule details marked **[confirm with GSP]** must be checked against the chosen GSP's documentation
before build. Do not treat them as final.

## 1. Purpose and scope

**Purpose.** The carrier generates the e-way bill (EWB) inside the TMS, through a GSP (GST Suvidha Provider)
API. Nobody types the number in by hand, except as a fallback.

**Decisions already made by the product owner**

- The carrier generates the EWB, from the shipment (trip) it won, on the carrier's load detail screen.
- The shipper only views and prints.
- An EWB belongs to a shipment. Legally there is one EWB per invoice. A shipment can carry several invoices.
- Manual entry stays only as a fallback: "I already have an e-way bill" (fetch by number) or type it when the
  portal or GSP is down.

**Phases**

| Phase | What | In this spec |
|---|---|---|
| 1 | Build everything against a **mock provider** | In detail |
| 2 | Connect the **GSP sandbox**, fix API-specific issues | In detail |
| 3 | Production onboarding, live credentials | Short checklist (section 13) |

**Not in scope:** e-invoice (IRN) generation, GST returns, shipper-side generation, WhatsApp flows, vendor
(truck-owner) sourcing, part loads and multi-drop.

## 2. Today

| Area | What exists |
|---|---|
| Carrier entry | Carrier types an optional 12-digit EWB number and "valid till" when issuing the LR. Files: `frontend/src/components/carrier/execution/AssignedPanel.tsx`, `ReadyExtras.tsx`, `LrEntryFields.tsx` |
| Backend | `backend/src/modules/documents/lr.service.ts` (`issueLr`, `reissueLr`) creates a `Document` row of kind `EWAY_BILL`. Only one is active per trip. Changing the number voids the old one locally. No government call |
| Shipper view | `frontend/src/components/trips/panels/DocumentsCard.tsx` and `ReadyPanel.tsx` |
| LR print | `backend/src/modules/documents/lr.html.ts` shows one EWB number, or "To follow" |
| Cancel | `cancelTripTx` in `backend/src/modules/trips/exception.service.ts` marks LR and EWB void locally |
| Alerts | `MISSING_DOCS` exception on shipper Home (`backend/src/modules/trips/trip-attention.ts`). Carrier Home has no row (Gap 6 in `docs/design/home-shipment-states.md`) |
| Schema | `Company.gstin`; `Address` has `gstin`, `state`, optional `pincode`; `Lane.distanceKm`; `TripMaterial` has `weightKg`, `invoiceNo`, `invoiceDate`, `invoiceValue`. No HSN, quantity unit, taxable value or tax fields |
| Stand-in | `backend/src/modules/integration` (`truckConfirmed` issues an LR with an EWB number) |
| Roles | Carrier OWNER and TRAFFIC_MANAGER can assign trucks and issue the LR (`backend/src/modules/carrier/loads/load.routes.ts`) |

Also read by: `billing.service.ts` (matches an EWB doc by number) and `load-detail.mapper.ts`, `lr.mapper.ts`.
These will change with the new table (section 9).

## 3. Target flow

| # | Step | Who and where | Trip status |
|---|---|---|---|
| 1 | Shipper books with invoice and tax data (optional fields, section 4) | Shipper, booking form | Booking |
| 2 | Carrier wins the load, assigns truck and driver | Carrier OWNER or TRAFFIC_MANAGER, load detail | Truck assigned |
| 3 | Carrier presses **Generate e-way bill**. Shown as required when the value or state rule says so, otherwise as optional | Carrier, load detail, EWB card | Truck assigned, ready for pickup |
| 4 | **Review screen** shows every value pulled from the booking. Missing values are highlighted with a link to fix. Shipper-owned data (invoice, HSN, tax) cannot be edited by the carrier: the carrier asks the shipper (Q4) | Carrier | Same |
| 5 | Carrier confirms. TMS calls the provider | Carrier | Same |
| 6 | EWB number, date and validity are stored | System | Same |
| 7 | EWB shown on carrier and shipper screens with view and print. Shipper is view-only | Carrier and shipper | Same |
| 8 | LR shows all active EWB numbers and validity automatically | Print, both | Same |
| 9 | **Update vehicle** when the truck changes (including breakdown swap), with a reason code | Carrier | Ready, in transit |
| 10 | **Cancel** within 24 hours of generation, and only if not verified in transit **[confirm with GSP]** | Carrier | Before pickup mostly |
| 11 | **Extend** in the window around expiry, about 8 hours before to 8 hours after **[confirm with GSP]** | Carrier | In transit |
| 12 | **Consolidated EWB** when several EWBs travel on one truck | Carrier | In transit |

**One EWB per invoice, plus consolidated.** A shipment with three invoices gets three EWBs. If they are on one
truck, the carrier can also create one consolidated EWB (a trip sheet) that lists them. Whether we allow several
invoices at all is Q1.

### Rules from the product owner

**Validity.** The portal returns the real validity. The mock computes it like this.

| Cargo | Distance | Validity |
|---|---|---|
| Normal cargo | Up to 200 km | 1 day, plus 1 day for every extra 200 km or part of it |
| Over-dimensional cargo (ODC) | Up to 20 km | 1 day, plus 1 day for every extra 20 km or part of it |

A "day" ends at midnight of the following day. The API's `validUntil` is the truth. The mock is only a stand-in.
**[confirm with GSP]**

**Value limit.**

- An EWB is mandatory when the consignment value (including GST) is above Rs 50,000.
- It applies to interstate and intrastate movement.
- The interstate limit is Rs 50,000 everywhere.
- Some states set a higher intrastate limit (for example Rs 1 lakh in Maharashtra and Delhi). Kerala follows
  Rs 50,000.
- So: a configurable per-state intrastate limit table, default Rs 50,000. **[confirm each state with GSP or
  GST notification before filling the table]**

**The 50 km rule.** There is no 50 km exemption from the EWB itself. A 2 km trip needs one if the value is above
the limit. The 50 km rule only lets Part-B (vehicle number) be skipped for movement inside one state, from the
consignor's place to the transporter's place, up to 50 km. Low priority for us: the carrier's truck picks up at
the shipper. We note it and do not build it. **[confirm with GSP]**

## 4. Data needed

New booking fields stay **optional at booking**. They are checked only when the carrier presses Generate. This
keeps existing bookings and the assistant booking flow
(`backend/src/modules/assistant/actions/create-booking.action.ts`) working.

| Field | Source | Exists today? | Required when |
|---|---|---|---|
| Invoice number, date, value (incl. GST) | Booking, per cargo line | Yes (on `TripMaterial`) | Generate |
| Document type (tax invoice, delivery challan, bill of supply) | Booking, per invoice | No | Generate |
| Supply type (outward) and sub-type (supply, job work, etc.) | Booking, per invoice | No | Generate |
| Transaction type (regular, bill-to/ship-to, etc.) | Booking, per invoice | No | Generate |
| Goods description | Booking, per line | Yes (`name`) | Generate |
| HSN code | Booking, per line | No | Generate |
| Quantity | Booking, per line | Partly (`packageQty`) | Generate |
| Unit code (UQC) | Booking, per line | No (`packageUnit` is free text) | Generate |
| Taxable value | Booking, per line | No | Generate |
| CGST, SGST, IGST, cess: rate and amount | Booking, per line | No | Generate |
| From GSTIN, to GSTIN | Booking (address GSTIN) | Yes (`Address.gstin`) | Generate |
| From and to state code | Location master | Partly (`Address.state`, name only) | Generate |
| From and to pincode | Location master | Optional today | Generate |
| From and to address lines | Location master | Yes | Generate |
| Distance (km) | Lane | Yes (`Lane.distanceKm`) | Generate |
| Transport mode | Fixed: road | n/a | Generate |
| Transporter ID (carrier GSTIN or TRANS ID) | Carrier company | GSTIN yes; TRANS ID no | Generate |
| Vehicle number (no spaces) | Trip truck | Yes | Part-B; can be added later by Update vehicle |
| Vehicle type (regular or ODC) | Truck or load | Partly (dimensions on cargo) | Generate |
| Transport document number (LR) | Trip | Yes | Optional |

Vehicle number is not needed to generate Part-A. Phase 2 confirms with the GSP whether Part-A alone is allowed.
**[confirm with GSP]**

## 5. Database changes (proposal for Ravi to review)

| Table | Purpose | Main columns |
|---|---|---|
| `EwayBill` | One row per EWB | tripId, invoice reference, number, generatedAt, validUntil, status `ACTIVE` / `CANCELLED` / `EXPIRED`, source `GENERATED` / `FETCHED` / `MANUAL`, cancelReason, generatedBy, cancelledBy, consolidatedInId (optional) |
| `EwayBillVehicle` | Vehicle history (Part-B) | ewayBillId, vehicleNo, reasonCode, changedBy, changedAt |
| `EwbApiLog` | Every provider call | operation, request and response with secrets removed, error code, duration, createdAt |
| `ConsolidatedEwayBill` | Trip sheet number and its EWBs | tripId, number, validUntil, status |
| `GspCredential` | Per carrier GSTIN | companyId, gstin, encrypted user, encrypted secret, status, last tested at |
| `EwbStateLimit` | Intrastate limit per state | stateCode, limitAmount (default 50,000) |

Rules:

- **Unique active EWB per invoice** (database constraint). This is the last line of defence against duplicates.
- Booking additions (HSN, UQC, taxable value, tax fields, document type, supply type, transaction type) are new
  optional columns on `TripMaterial` or on an `Invoice` table. See Q2.
- Existing `Document` rows of kind `EWAY_BILL` are migrated into `EwayBill` with source `MANUAL`.
- GSP client id and secret are not in the database. They are in `.env` only (section 11).

## 6. Provider interface

One interface, two adapters. **No service or screen calls an adapter directly.** They go through the
`EwayBillService`.

| Operation | Use |
|---|---|
| `generate` | Create an EWB from invoice, route and (optional) vehicle |
| `getByNumber` | Fetch an EWB the carrier already has |
| `getByDocument` | Find an EWB by invoice number and type. Used to recover after a timeout |
| `updateVehicle` | Part-B: set or change vehicle, with reason code |
| `cancel` | Cancel with reason |
| `extend` | Extend validity, with reason, remaining distance and place |
| `consolidate` | Create a consolidated EWB from several EWB numbers |
| `print` | Return a PDF or HTML for view and print |

Adapters: `MockEwayProvider` and `GspEwayProvider`. A setting `EWAY_PROVIDER=mock|gsp` in `.env` chooses one. The
default in dev and Playwright is `mock`. Both return the same internal shapes. Provider-specific code (state codes,
UQC, date format, field names) lives inside the GSP adapter only.

## 7. Mock behaviour

**Success.** Returns a 12-digit number, generated date and time, `validUntil` computed by the rules in section 3,
and the vehicle and route echoed back. `print` returns a simple HTML page.

**Failure switches.** The mock picks a failure from the invoice number or a test header, so tests can force each.

| Switch | Result |
|---|---|
| Invalid GSTIN | Validation error |
| Already generated for this document | Error with the existing EWB number |
| Distance out of range | Validation error |
| Invalid vehicle number | Validation error |
| Cancel after 24 hours | "Too late to cancel" |
| Timeout | No answer, but the EWB **is** created (to test recovery by `getByDocument`) |
| Server error | Generic 5xx |

Phase 2 aligns these shapes and codes to the real sandbox responses.

## 8. Screens

**Carrier**

- Load detail: **EWB card** per invoice. Shows number, date, validity, vehicle, status, view and print.
- Generate review screen (section 3, steps 3 to 5).
- Update vehicle dialog (vehicle, reason code).
- Cancel dialog (reason). Shows "too late" clearly when refused.
- Extend dialog (reason, remaining distance, current place). Shown only inside the window.
- Consolidated EWB dialog (pick EWBs on the truck).
- Print for each EWB and for the consolidated one.
- Carrier Home: rows for "EWB missing" and "EWB expiring". This also closes Gap 6.
- Company settings (phase 2): GSP credentials per GSTIN and a **Test connection** button.
- Fallback: "I already have an e-way bill" (fetch by number) and "Type it" when the portal or GSP is down.

**Shipper**

- View-only EWB card and print on the shipment.
- Home: EWB missing and expiring alerts (extends the existing `MISSING_DOCS`).
- Booking form additions: HSN, unit, taxable value, tax, document type, supply type, transaction type. All
  optional. Meena owns these.

## 9. Changes to existing code

| Change | Where |
|---|---|
| `issueLr` and `reissueLr` stop creating or voiding EWB records. They only read the active ones | `lr.service.ts` |
| LR print lists all active EWB numbers and validity | `lr.html.ts`, `lr.mapper.ts`, `load-detail.mapper.ts` |
| Shipment cancel calls provider `cancel` and handles "too late to cancel" | `exception.service.ts` |
| Breakdown truck swap offers **Update vehicle** | Breakdown flow |
| Manual entry kept as fallback, source `MANUAL` | Carrier execution panels |
| Integration stand-in creates `EwayBill` rows through the mock | `backend/src/modules/integration` |
| Billing match by EWB number reads from `EwayBill` | `billing.service.ts` |
| `MISSING_DOCS` and new "expiring" check read `EwayBill` | `trip-attention.ts` |
| Does READY_FOR_PICKUP need a valid EWB when required? | Q3 |

## 10. Rules and errors

- **Duplicate protection.** Disable the button after the first click and take a lock per invoice. The unique
  constraint is the backstop. On "already generated", fetch the existing EWB and show it.
- **Timeout.** Never retry blindly. Call `getByDocument` first. If the EWB exists, store it. If not, retry.
- **Error messages.** Provider error codes map to plain messages. The table is filled in phase 2 from real
  responses. Until then the mock codes are used.
- **Audit entries:** `EWB_GENERATED`, `EWB_VEHICLE_UPDATED`, `EWB_CANCELLED`, `EWB_EXTENDED`.
- **Expiry watch job.** A scheduled job marks `EXPIRED` and raises the Home "expiring" alert before expiry.
- **Value check.** Required or optional is decided on Generate and on Home, using the per-state limit table
  (Q8 for per-invoice or per-shipment).

## 11. Security and visibility (for Sam)

- Shipper invoice and tax data is visible only to the winning carrier, and only after the award.
- Proposed roles for generate, update vehicle, cancel and extend: carrier OWNER and TRAFFIC_MANAGER (Q6).
  Accounts: view only.
- GSP credentials per GSTIN are stored encrypted. They are never logged and never returned by the API.
- GSP client id and secret live in `.env` only.
- `EwbApiLog` removes tokens, secrets and passwords before saving.
- Shipper sees EWB number, validity and vehicle, not the carrier's credentials or raw API logs.

## 12. Phase 2: GSP sandbox

**Choosing the GSP.** Criteria:

- price per EWB (Q7)
- consolidated EWB and extend support
- sandbox parity with production
- PDF or print support
- enrolled-transporter (TRANS ID) API support (Q5)

**Onboarding per carrier company.** Each carrier GSTIN must create an API user on the government e-way bill
portal and choose the GSP there. We cannot do this for them. The settings screen guides them and runs
**Test connection**. **[confirm steps with GSP]**

**Build.**

- Token caching and renewal (a token expires; refresh before it does, and retry once on "token expired").
- One request mapper: state codes, UQC, date format, vehicle number without spaces.
- Align the mock to real responses and fill the error-message table.
- Playwright stays on the mock. The sandbox is tested by hand.

**Sandbox test list**

1. Intrastate EWB.
2. Interstate EWB.
3. Multiple invoices, then consolidated.
4. Update vehicle.
5. Cancel within 24 hours.
6. Extend.
7. Duplicate generation.
8. Wrong GSTIN.
9. Wrong distance.
10. Expired token.
11. Timeout and recovery.

## 13. Phase 3: production checklist

- GSP production agreement signed and price confirmed.
- Each carrier GSTIN has an API user and has chosen the GSP.
- Live GSP client id and secret in the production `.env` (not in the repo).
- `EWAY_PROVIDER=gsp` in production only.
- State limit table checked against current notifications.
- Test one real EWB per carrier, then cancel it within 24 hours.
- Error-code table reviewed. Alerting on `EwbApiLog` failures.
- Sam's security review signed off.
- Support note for carriers: what to do when the portal is down.

## 14. Build order

| Step | Work | Owner |
|---|---|---|
| 1 | This spec, answers to open questions | Leela, product owner |
| 2 | Database design and migration | Ravi |
| 3 | Provider interface, mock, `EwayBillService` | Ravi |
| 4 | Booking form fields and assistant flow check | Meena |
| 5 | Generate screen, EWB card, multiple EWBs | Kiran |
| 6 | LR, cancel and truck-swap changes | Kiran (carrier side), Meena (shipper view) |
| 7 | Update vehicle, extend, consolidated, Home alerts, expiry job | Kiran, Meena, Ravi |
| 8 | Tests: unit, mock failure cases, Playwright on mock | Arun |
| 9 | Security review | Sam |
| 10 | Phase 2: GSP adapter, settings screen, sandbox tests | Ravi, Kiran, Tara (settings UI), Arun |

Tara's role here: confirm the screen designs for the review, dialogs and settings before Kiran builds them.

## 15. Open questions

Each has the default we use until the owner answers.

| # | Question | Recommended default |
|---|---|---|
| 1 | Allow several invoices per shipment (several EWBs plus consolidated), or restrict a shipment to one invoice = one EWB? | Allow several. Design above assumes it. If restricted, drop section 3 consolidated step from the first release |
| 2 | Add an `Invoice` table, or keep invoice fields on cargo lines? | Add an `Invoice` table, because the EWB is per invoice. Needs Ravi's view |
| 3 | Does READY_FOR_PICKUP require a valid EWB when the value is over the limit? | Yes. Carrier can override with a named reason (like the compliance override) |
| 4 | Who fixes missing shipper data? | Carrier requests, shipper edits. The carrier never edits shipper invoice data |
| 5 | Carriers without a GSTIN (TRANS ID only): supported? | Ask GSPs in phase 2. Support only if the GSP does, otherwise manual fallback |
| 6 | Which roles may generate, update vehicle, cancel and extend? | OWNER and TRAFFIC_MANAGER. Accounts view only |
| 7 | Who pays the GSP per-EWB cost? | Platform pays at first, and we decide pass-through with pricing later |
| 8 | Is the value check per invoice or per shipment total? | Per invoice, since the EWB is per invoice. **[confirm with GSP]** whether the rule is on the consignment or the invoice |
| 9 | Do carriers who already hold a portal EWB for a shipment need "fetch by number" at launch? | Yes. It is the fallback the owner asked for |
