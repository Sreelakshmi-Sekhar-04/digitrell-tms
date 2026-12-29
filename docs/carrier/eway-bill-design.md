# E-way bill: technical design (Phase 1, mock provider)

Author: Ravi (design stage). Spec: [eway-bill-spec.md](eway-bill-spec.md). Product owner chose the spec's recommended answers to all open questions.

## 0. Two facts that change the spec
- **`Invoice` is already taken** (`schema.prisma` `Invoice` = carrier's freight bill). The shipper's goods invoice is **`GoodsInvoice`**.
- **Cargo lines are deleted and recreated on every edit and locked after award** (`exception.service.ts` editBookingTx / lock). An EWB never points at a `TripMaterial`. "Shipper edits missing data" needs a narrow post-award edit path (section 5, PATCH goods-invoices).

## 1. Schema (migration `20261222100000_eway_bills`, expand only)

```prisma
model GoodsInvoice {            // shipper's invoice; one EWB per invoice
  id              String    @id @default(cuid())
  tripId          String
  trip            Trip      @relation(fields: [tripId], references: [id], onDelete: Cascade)
  number          String              // as printed
  numberKey       String              // lower(trim(number)), the uniqueness key
  date            DateTime? @db.Date
  value           Decimal?  @db.Decimal(14, 2)   // total incl. GST, declared by the shipper
  otherValue      Decimal?  @db.Decimal(14, 2)   // other charges on the invoice
  docType         String?   // INV | CHL | BIL | BOE | OTH
  supplyType      String    @default("O")        // O outward | I inward
  subSupplyType   String?   // SUPPLY | JOB_WORK | SKD_CKD | EXHIBITION | OTHERS ... [confirm with GSP]
  transactionType String?   // REGULAR | BILL_TO_SHIP_TO | BILL_FROM_DISPATCH_FROM | COMBINATION
  fromGstin       String?   // null = pickup Address.gstin; "URP" = unregistered
  toGstin         String?   // null = drop Address.gstin
  materials       TripMaterial[]
  ewayBills       EwayBill[]
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  @@unique([tripId, numberKey])
}
```

Totals are **not stored**: taxable, CGST, SGST, IGST and cess totals are computed from the lines at generate time. Generate is refused (`EWB_TOTAL_MISMATCH`) if `value` differs from (sum of lines + otherValue) by more than Rs 1.

Add to `TripMaterial`:
```prisma
  invoiceId    String?
  invoice      GoodsInvoice? @relation(fields: [invoiceId], references: [id], onDelete: SetNull)
  hsnCode      String?                       // 4–8 digits
  uqc          String?                       // government UQC code (constants list)
  quantity     Decimal?  @db.Decimal(14, 3)  // in UQC; null = packageQty
  taxableValue Decimal?  @db.Decimal(14, 2)
  cgstRate     Decimal?  @db.Decimal(5, 2)
  sgstRate     Decimal?  @db.Decimal(5, 2)
  igstRate     Decimal?  @db.Decimal(5, 2)
  cessRate     Decimal?  @db.Decimal(5, 2)
  cgstAmount   Decimal?  @db.Decimal(14, 2)
  sgstAmount   Decimal?  @db.Decimal(14, 2)
  igstAmount   Decimal?  @db.Decimal(14, 2)
  cessAmount   Decimal?  @db.Decimal(14, 2)
  @@index([invoiceId])
```
- Tax amount empty → service computes round(taxable × rate / 100, 2). Entered → must be within Rs 1 of that. Fixed rule.
- Keep `invoiceNo`, `invoiceDate`, `invoiceValue` this release. `invoiceNo` is the line's link key (lines are recreated). Service upserts `GoodsInvoice` by `(tripId, numberKey)` then sets `invoiceId`. A later contract migration drops `invoiceDate`, `invoiceValue`.

Other changes:
- `Company`: `transporterId String?` (TRANS ID, 15 chars).
- `Address`: no new column. State code from `INDIAN_STATES[name].gst[0]` (`constants/master.constants.ts`) via helper `gstStateCode(state)`. Pincode checked `^[1-9]\d{5}$` at Generate; location form makes it required (DB stays nullable).
- `Truck`: no column. Vehicle type = `Trip.oversized` (true → `O`, false → `R`).
- `Trip`:
```prisma
  ewbOverrideReason String?
  ewbOverrideById   String?
  ewbOverrideAt     DateTime?
  goodsInvoices     GoodsInvoice[]
  ewayBills         EwayBill[]
  consolidatedEwbs  ConsolidatedEwayBill[]
```

```prisma
model EwayBill {
  id               String    @id @default(cuid())
  tripId           String
  trip             Trip      @relation(fields: [tripId], references: [id])
  carrierId        String
  invoiceId        String?                    // null only on migrated MANUAL rows
  invoice          GoodsInvoice? @relation(fields: [invoiceId], references: [id], onDelete: Restrict)
  number           String?                    // 12 digits; null while PENDING
  status           String    @default("PENDING") // PENDING | ACTIVE | CANCELLED | EXPIRED | VOID
  source           String                     // GENERATED | FETCHED | MANUAL
  provider         String?                    // mock | <gsp name>
  generatedAt      DateTime?
  validUntil       DateTime?                  // null until Part-B (vehicle) is given
  distanceKm       Int?
  vehicleType      String    @default("R")    // R | O
  vehicleNo        String?                    // current Part-B, no spaces
  transporterId    String?
  extendCount      Int       @default(0)
  generatedById    String?
  cancelReasonCode String?
  cancelRemark     String?
  cancelledById    String?
  cancelledAt      DateTime?
  consolidatedId   String?
  consolidated     ConsolidatedEwayBill? @relation(fields: [consolidatedId], references: [id])
  vehicles         EwayBillVehicle[]
  createdAt        DateTime  @default(now())
  updatedAt        DateTime  @updatedAt
  @@index([tripId])
  @@index([number])
  @@index([status, validUntil])
}
model EwayBillVehicle {
  id            String   @id @default(cuid())
  ewayBillId    String
  ewayBill      EwayBill @relation(fields: [ewayBillId], references: [id], onDelete: Cascade)
  vehicleNo     String
  reasonCode    String   // FIRST_TIME | BREAKDOWN | TRANSHIPMENT | OTHERS
  remark        String?
  fromPlace     String?
  fromStateCode String?
  validUntil    DateTime?
  changedById   String
  changedAt     DateTime @default(now())
  @@index([ewayBillId])
}
model ConsolidatedEwayBill {
  id          String     @id @default(cuid())
  tripId      String
  trip        Trip       @relation(fields: [tripId], references: [id])
  carrierId   String
  number      String
  vehicleNo   String
  status      String     @default("ACTIVE")   // ACTIVE | SUPERSEDED
  generatedAt DateTime
  createdById String
  ewayBills   EwayBill[]
  createdAt   DateTime   @default(now())
  @@index([tripId])
}
model EwbApiLog {
  id         String   @id @default(cuid())
  carrierId  String
  tripId     String?
  ewayBillId String?
  operation  String   // GENERATE | GET | GET_BY_DOC | UPDATE_VEHICLE | CANCEL | EXTEND | CONSOLIDATE | PRINT | AUTH
  provider   String
  request    Json     // redacted
  response   Json?    // redacted
  ok         Boolean
  errorCode  String?
  httpStatus Int?
  durationMs Int
  actorId    String?
  createdAt  DateTime @default(now())
  @@index([carrierId, createdAt])
  @@index([tripId])
}
model EwbStateLimit {
  stateCode       String   @id          // 2-digit GST code
  stateName       String
  intrastateLimit Decimal  @db.Decimal(14, 2)
  note            String?
  updatedById     String?
  updatedAt       DateTime @updatedAt
}
```

`GspCredential` comes in a **separate Phase 2 migration** (so Phase 1 needs no encryption key):
```prisma
model GspCredential {
  id String @id @default(cuid())
  companyId String
  gstin String
  usernameEnc String
  passwordEnc String          // AES-256-GCM, key EWAY_CRED_KEY
  tokenEnc String?
  tokenExpiresAt DateTime?
  status String @default("UNTESTED")   // UNTESTED | OK | FAILED
  lastTestedAt DateTime?
  lastError String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
  @@unique([companyId, gstin])
}
```

Partial unique indexes (Prisma 5 cannot express them): raw SQL at the end of the migration.
```sql
CREATE UNIQUE INDEX "EwayBill_one_live_per_invoice" ON "EwayBill"("invoiceId")
  WHERE "status" IN ('PENDING','ACTIVE') AND "invoiceId" IS NOT NULL;
CREATE UNIQUE INDEX "EwayBill_number_active" ON "EwayBill"("number") WHERE "status" = 'ACTIVE';
```
The PENDING row is also the per-invoice lock. Future `migrate dev` output will try to DROP these two indexes: delete those lines by hand (as for the trip and claim number drift lines).

## 2. Data migration (same migration, after the DDL)
1. **Invoices.** Insert `GoodsInvoice` from `TripMaterial` where `invoiceNo` is not null, grouped by `(tripId, lower(trim(invoiceNo)))`. Date and value from the line with the lowest `position` (each line repeats the whole invoice value today; see `lr.html.ts`). Ids `gen_random_uuid()::text`. Then set `TripMaterial.invoiceId`.
2. **EWB documents.** Insert `EwayBill` from `Document` kind `EWAY_BILL` joined to a `Trip` with `carrierId` not null: `source='MANUAL'`, `number`, `generatedAt=createdAt`, `generatedById=issuedById`, `validUntil`, `vehicleNo` = trip truck number without spaces. Status VOID if `isVoid`; EXPIRED if `validUntil < now() - 8h`; else ACTIVE. `invoiceId` only when the trip has exactly one `GoodsInvoice`. Mark older duplicate active numbers VOID first so the unique index does not fail.
3. **Stop writing `Document` EWAY_BILL.** Old rows stay read-only one release, then the contract migration deletes them.

Checks: `npx prisma validate`, then apply to a database copy with data.

## 3. Module layout: `backend/src/modules/eway/`
- `eway.provider.ts` interface and error class; `mock.provider.ts` (later `gsp.provider.ts`); `provider.factory.ts` (picks by `env.ewayProvider`)
- `eway.rules.ts` pure functions (requirement, validity, windows)
- `eway.service.ts` generate, fetch, manual, vehicle, cancel, extend, consolidate
- `eway.query.ts` `listForTrip(tripId, viewer)`, `requirementFor(trip)`, `activeForLr(trip)`
- `eway.validation.ts` (`readEwayBill` moves here from `lr.service.ts`), `eway.mapper.ts`, `eway.html.ts` (mock print)
- `eway.controller.ts`, `eway.routes.ts` (carrier, mounted in `routes/carrier.routes.ts`); `log.ts` (redaction and `EwbApiLog` writes)
- Shipper endpoints live in the trips module and call `eway.query` only.

Shared lists: `backend/src/constants/eway.constants.ts` — UQC, doc types, sub-supply types, transaction types, reason codes, GST rates, `EWB_INTERSTATE_LIMIT = 50000`, `EWB_DEFAULT_INTRASTATE_LIMIT = 50000`.

`env.ts`: `ewayProvider` (`EWAY_PROVIDER`, `mock | gsp`, default `mock`; production must set it explicitly or startup fails); `ewayMockFailures` (`EWAY_MOCK_FAILURES`, never in production); `ewayAllowMockInProd` (`EWAY_ALLOW_MOCK_IN_PROD`, demo/staging only: lets `mock` start under `NODE_ENV=production`, logs a warning, and every mock bill is labelled "Mock - not valid" in print and UI). Phase 2: `GSP_BASE_URL`, `GSP_CLIENT_ID`, `GSP_CLIENT_SECRET`, `EWAY_CRED_KEY`.

Provider interface:
```ts
export type EwbVehicleType = 'R' | 'O';
export interface EwbParty { gstin: string /* or 'URP' */; name: string; addr1: string; place: string; pincode: string; stateCode: string }
export interface EwbItem { name: string; hsn: string; quantity: number; uqc: string; taxable: number;
  cgstRate: number; sgstRate: number; igstRate: number; cessRate: number }
export interface EwbGenerateInput { docType: string; docNo: string; docDate: string /*YYYY-MM-DD*/; supplyType: 'O' | 'I';
  subSupplyType: string; transactionType: string; from: EwbParty; to: EwbParty; items: EwbItem[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; cess: number; other: number; invoiceValue: number };
  distanceKm: number; transporterId: string; transporterName: string; vehicleNo: string | null;
  vehicleType: EwbVehicleType; transDocNo: string | null; transDocDate: string | null }
export interface EwbResult { number: string; generatedAt: Date; validUntil: Date | null; alert?: string }
export interface EwbDetail extends EwbResult { status: 'ACTIVE' | 'CANCELLED'; docType: string; docNo: string; docDate: string;
  fromGstin: string; toGstin: string; invoiceValue: number; vehicleNo: string | null; distanceKm: number }
export interface ProviderCtx { carrierId: string; gstin: string; tripId?: string; actorId: string; mockFail?: string }
export interface EwayProvider {
  readonly name: string;
  generate(c: ProviderCtx, i: EwbGenerateInput): Promise<EwbResult>;
  getByNumber(c: ProviderCtx, number: string): Promise<EwbDetail>;
  getByDocument(c: ProviderCtx, docType: string, docNo: string): Promise<EwbDetail | null>;
  updateVehicle(c: ProviderCtx, i: { number: string; vehicleNo: string; reasonCode: string; remark?: string;
    fromPlace: string; fromStateCode: string; transDocNo?: string }): Promise<{ validUntil: Date | null; updatedAt: Date }>;
  cancel(c: ProviderCtx, i: { number: string; reasonCode: string; remark: string }): Promise<{ cancelledAt: Date }>;
  extend(c: ProviderCtx, i: { number: string; vehicleNo: string; reasonCode: string; remark: string; remainingKm: number;
    fromPlace: string; fromPincode: string; fromStateCode: string }): Promise<{ validUntil: Date }>;
  consolidate(c: ProviderCtx, i: { vehicleNo: string; fromPlace: string; fromStateCode: string; numbers: string[] }):
    Promise<{ number: string; generatedAt: Date }>;
  print(c: ProviderCtx, number: string): Promise<{ contentType: 'text/html' | 'application/pdf'; body: string | Buffer }>;
}
export class EwayProviderError extends Error { constructor(public kind: 'VALIDATION' | 'DUPLICATE' | 'TOO_LATE' |
  'NOT_FOUND' | 'AUTH' | 'TIMEOUT' | 'UNAVAILABLE', public providerCode: string | null, message: string,
  public existingNumber?: string) { super(message) } }
```

Mock: state in memory. Unknown 12-digit number on `getByNumber` returns a synthetic EWB (fetch demo works). Failures forced by invoice-number suffix (`-FAIL-GSTIN`, `-FAIL-DUP`, `-FAIL-DIST`, `-FAIL-VEH`, `-FAIL-TIMEOUT`, `-FAIL-500`) or header `x-ewb-mock-fail`, only when `ewayMockFailures` is on.

## 4. Rules (`eway.rules.ts`)
- **Value required (per invoice):** `intra = fromStateCode === toStateCode`; limit = `intra ? (EwbStateLimit[code] ?? 50000) : 50000`; unknown state counts as interstate. `required = value > limit`. Missing value or invoice → `UNKNOWN` (does not block). Seed: MH (27) and DL (07) at 100000, note "[confirm]".
- **Mock validity:** `days = max(1, ceil(km / (odc ? 20 : 200)))`; `validUntil` = 23:59:59 IST on (IST date of `generatedAt` + days). Null when no vehicle.
- **Cancel:** ACTIVE and `now - generatedAt <= 24h`, else `409 EWB_CANCEL_WINDOW_CLOSED`. GENERATED and FETCHED go through the provider. MANUAL: VOID locally, note "cancel it on the portal yourself".
- **Extend:** `validUntil - 8h <= now <= validUntil + 8h`, else `409 EWB_EXTEND_WINDOW`. Needs a vehicle.
- **Update vehicle:** ACTIVE EWB, trip TRUCK_CONFIRMED through IN_TRANSIT. Vehicle format `^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$` [confirm with GSP].
- **Statuses:** PENDING → ACTIVE, or row deleted on clear failure. ACTIVE → CANCELLED | VOID | EXPIRED. Hourly job writes EXPIRED only after `validUntil + 8h`; between expiry and then it stays ACTIVE, shown "Expired, extend now".
- **Generate sequence:** (1) insert PENDING row (partial index = lock); (2) call provider outside any transaction; (3) on TIMEOUT call `getByDocument`: found → ACTIVE + audit `EWB_RECOVERED`; not found → delete row, `504 EWB_PROVIDER_TIMEOUT`; (4) on DUPLICATE with existing number → fetch and store as FETCHED; (5) a PENDING row older than 2 minutes is recovered the same way on the next attempt.
- **Readiness gate in `issueLr`:** every `required` invoice needs an ACTIVE EWB whose `vehicleNo` equals the trip truck, else `409 EWB_REQUIRED` with `fields` per invoice. Override `ewbOverride: { reason }`, OWNER only (pattern of `assignment.service.ts` override), stored on Trip.
- **Audit actions:** `EWB_GENERATED`, `EWB_RECOVERED`, `EWB_FETCHED`, `EWB_MANUAL_ENTERED`, `EWB_VEHICLE_UPDATED`, `EWB_CANCELLED`, `EWB_VOIDED`, `EWB_EXTENDED`, `EWB_CONSOLIDATED`, `EWB_DATA_REQUESTED`, `EWB_REQUIREMENT_OVERRIDDEN`, `EWB_EXPIRED` (actor `system`).
- **Error codes:**

| Status | Code |
|---|---|
| 400 | `VALIDATION_FAILED` (with `fields`) |
| 422 | `EWB_DATA_MISSING` (`fields` keyed `invoice.x` or `materials.i.x`, plus owner SHIPPER or CARRIER), `EWB_TOTAL_MISMATCH`, `EWB_PROVIDER_REJECTED` |
| 409 | `EWB_IN_PROGRESS`, `EWB_ALREADY_ACTIVE`, `EWB_REQUIRED`, `EWB_CANCEL_WINDOW_CLOSED`, `EWB_EXTEND_WINDOW`, `EWB_ACTIVE` (shipper edit blocked), `WRONG_STATE` |
| 502 | `EWB_PROVIDER_ERROR`, `EWB_PROVIDER_AUTH` |
| 504 | `EWB_PROVIDER_TIMEOUT` |

## 5. API
Carrier, under `/api/carrier/loads/:id/eway`. `W` = OWNER or TRAFFIC_MANAGER; `R` = any carrier role incl. ACCOUNTS. Every endpoint checks `trip.carrierId === company`; `:ewbId` must belong to the trip.

| Method and path | Roles | Body | Returns |
|---|---|---|---|
| GET `` | R | none | `{ requirement: { perInvoice: [{ invoiceId, required: true \| false \| null, limit, reason }] }, invoices, ewayBills, consolidated, actions }` |
| GET `/invoices/:invoiceId/preview` | W | none | `{ payload, missing: [{ field, label, owner }] }` |
| POST `/invoices/:invoiceId/generate` | W | `{ distanceKm, withVehicle: boolean }` | 201 EWB view |
| POST `/request-data` | W | `{ invoiceId?, fields[], note? }` | `{ ok }`; notifies the shipper |
| POST `/fetch` | W | `{ number, invoiceId }` | 201, FETCHED |
| POST `/manual` | W | `{ number, validUntil, invoiceId \| null, reason }` | 201, MANUAL |
| POST `/:ewbId/vehicle` | W | `{ vehicleNo, reasonCode, remark?, fromPlace, fromStateCode }` | EWB view |
| POST `/:ewbId/cancel` | W | `{ reasonCode: DUPLICATE \| ORDER_CANCELLED \| DATA_ENTRY_MISTAKE \| OTHERS, remark }` | EWB view |
| POST `/:ewbId/extend` | W | `{ reasonCode, remark, remainingKm, fromPlace, fromPincode, fromStateCode }` | EWB view |
| POST `/consolidate` | W | `{ ewbIds[] }` (2+, ACTIVE, same vehicle) | consolidated view |
| GET `/:ewbId/print`, `/consolidated/:cid/print` | R | none | HTML or PDF |

POST `/loads/:id/lr` gains `ewbOverride?: { reason }`, OWNER only.

Shipper, under `/api/trips/:id`, own company only:
- GET `/eway`: number, status, source, invoice number, generated and valid-until, vehicle, open data requests. Never API logs or credentials.
- GET `/eway/:ewbId/print`
- GET `/goods-invoices`
- PATCH `/goods-invoices/:invoiceId`: header fields and per-line tax fields (keyed by material id; never name, quantity or weight). Booking-edit roles. `409 EWB_ACTIVE` when the invoice has a PENDING or ACTIVE EWB.

## 6. Changes to existing code
- `documents/lr.service.ts` issueLr/reissueLr: remove the `ewayBill` option and EWAY_BILL document create/void. Add the gate and override. `DOCUMENTS_ISSUED` lists active numbers or "to follow".
- `carrier/loads/load.validation.ts`, `execution.controller.ts`: drop `ewayBill` and `ewayValidUntil`; parse `ewbOverride`.
- `lr.html.ts`: list every ACTIVE EWB with validity. `lr.mapper.ts`, `load-detail.mapper.ts`: `ewayBills[]` array.
- `tender.service.ts` `loadTrip`: include ACTIVE `ewayBills` and `goodsInvoices`.
- `trips/exception.service.ts`: `cancelTripTx` voids LR only; MANUAL EWBs → VOID; GENERATED/FETCHED stay ACTIVE and the carrier is notified to cancel. `cancelPreview` text to match. `editBookingTx`: resync goods invoices.
- `trip-attention.ts`: `MISSING_DOCS` = no LR, or a required invoice without an ACTIVE EWB and no override. New `EWB_EXPIRING` (IN_TRANSIT, ≤ 8h to `validUntil`) in types and severity order.
- Carrier `home.board.ts`: rows `EWB_MISSING`, `EWB_EXPIRING`, `EWB_VEHICLE_MISMATCH`, `EWB_CANCEL_DUE` (closes Gap 6).
- `billing.service.ts` `truckConfirmed`: before `issueLr`, generate through the mock per invoice; a stand-in `ewayBillNumber` is recorded as MANUAL; delete the `document.updateMany`; `integration.validation.ts` `ewayBillNumber` optional. Number match reads `prisma.ewayBill`.
- Truck change (`assignment.service.ts`, `on-road.service.ts` SWAP): return `ewbVehicleUpdateNeeded: ewbId[]`; no automatic provider call.
- `booking.validation.ts` `readLrLine`: hsnCode, uqc, quantity, taxableValue, rates, amounts; optional `body.invoices[]` (header fields keyed by number). `material.mapper.ts`, `booking.service.ts`: carry the columns; new `syncGoodsInvoices(db, tripId)`.
- `trip.constants.ts`: activity labels for the new audit actions.
- `seed.ts`: `EwbStateLimit` rows. `seed-demo.ts`: one `GoodsInvoice` per trip and an `EwayBill` (GENERATED, provider mock) instead of the `ewayBill` string.

## 7. Split of work
- **A. Foundation (gate):** schema, migration + SQL, `constants/eway.constants.ts`, `env.ts`. Kiran applies; Ravi reviews before anyone builds on it.
- **B. Kiran (carrier):** all `modules/eway/*`; `lr.service.ts`, `lr.html.ts`, `lr.mapper.ts`, `load-detail.mapper.ts`, `load.validation.ts`, `execution.controller.ts`; `tender.service` include; `billing.service.ts`, `integration.validation.ts`; assignment/on-road swap flag; `home.board.ts`; `trip.constants.ts` labels; `seed-demo.ts`; carrier frontend (EWB card, dialogs; Tara confirms designs). Order: provider, mock, rules, service, routes → LR → integration and seed → Home.
- **C. Meena (shipper, after A, parallel with B):** `booking.validation.ts`, `material.mapper.ts`, `booking.service.ts`, `syncGoodsInvoices`; `exception.service.ts`; `trip-attention.ts`; goods-invoice GET/PATCH and shipper EWB read/print routes (import `eway.query.ts` only; Kiran publishes its signatures first as stubs); booking form, shipper EWB card, Home alerts; assistant booking still works.
- **D.** Arun: tests incl. mock failure cases. Sam: security review (redaction, visibility, roles).

## 8. Risks and disagreements with the spec
1. `Invoice` taken → `GoodsInvoice`.
2. Q4 needs the new post-award PATCH goods-invoices path.
3. Missing invoice value → UNKNOWN, does not block (else every existing, seeded, integration and assistant booking stops at the LR). **Product owner to confirm.**
4. **Differs from spec §9:** shipper cancel does not call the carrier's GSP account. The carrier is notified and cancels. After 24 h it cannot be cancelled; the EWB simply expires. **Product owner to confirm.**
5. Government consolidated EWB can span several shipments; ours is one trip until multi-drop exists.
6. Per-invoice check lets split invoices stay under the limit; the law says "consignment". Confirm with GSP.
7. `Lane.distanceKm` is city-to-city; the portal checks pincode distance (±10%). Carrier can edit distance on the review screen.
8. Mock memory is lost on restart. Fine for dev and Playwright.
9. State limits, GST rates, UQC list, reason codes, vehicle number format: [confirm with GSP].
