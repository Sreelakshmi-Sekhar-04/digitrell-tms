# Driver Chat by Link Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A carrier sends a driver a link; it opens a button chat where the driver updates one trip without a login.

**Architecture:** A `DriverLink` row holds the hash of a random token for one trip and driver. A new public backend module checks the token and calls the existing on-road services, so order, status and audit rules stay in one place. A standalone Next.js page at `/d/[token]` renders the chat.

**Tech Stack:** Express 4, TypeScript, Prisma 5 (PostgreSQL), Next.js 14, Tailwind, Playwright. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-18-driver-chat-link-design.md`

## Global Constraints

- No login, paid messaging or AI calls.
- The driver API never returns budget, awarded amount, quotes, invoices, advances, margins or another trip.
- One link covers one trip and one driver. Only the SHA-256 hash of the token is stored. Links expire after 30 days.
- The token travels in the `X-Driver-Link` header, never in an API URL, and is never logged.
- The carrier can still enter every step. For quantity, the first save is the record.
- Languages: `en, hi, ta, te, kn, ml, mr` (`LANGUAGES` in `backend/src/constants/master.constants.ts`).
- Owners: `ravi` reviews the schema, `kiran` builds backend and carrier UI, `tara` the driver page, `arun` the tests, `sam` reviews security (required), `leela` the docs.
- Before Task 1, the unrelated uncommitted changes on the current branch must be committed or moved. Work on `feature/driver-chat`.

## Review Focus

1. A tap is saved but the reply is lost, and the driver taps again: the chat shows the next step, not an error (Tasks 2, 4).
2. Driver and carrier save the quantity at the same moment: exactly one is recorded (Task 2).
3. The driver refuses location permission: they can type the place name instead (Task 4).
4. The truck or driver is swapped mid-trip: the old driver's link stops and the new driver gets their own (Tasks 1, 2).
5. A file that is not really an image, or is over 5 MB, is sent as the POD: a clear refusal, and nothing is stored (Task 2).

---

### Task 1: Driver links and the carrier API

**Files:**
- Modify: `backend/prisma/schema.prisma`, `backend/src/modules/carrier/loads/load.routes.ts`
- Create: `backend/prisma/migrations/20261218120000_driver_links/migration.sql`
- Create: `backend/src/modules/driver-chat/driver-link.service.ts`
- Create: `backend/src/modules/carrier/loads/driver-link.controller.ts`
- Test: `e2e/tests/driver-chat.api.spec.ts`

**Interfaces:**
- Consumes: `newSessionToken()`; `readyTrip`, `assignedTrip` from `e2e/tests/lr.helpers.ts`.
- Produces: model `DriverLink { id, tripId, driverId, tokenHash @unique, createdById, createdAt, expiresAt, revokedAt?, lastOpenedAt? }`, indexed on `tripId`, with a `Trip` relation.
- `createDriverLink(tripId: string, carrierId: string, by: Actor): Promise<{ path: string; expiresAt: Date }>`
- `revokeDriverLink(tripId: string, carrierId: string, by: Actor): Promise<void>`
- `driverLinkStatus(tripId: string, carrierId: string): Promise<{ canSend: boolean; active: boolean; createdAt: Date | null; expiresAt: Date | null; lastOpenedAt: Date | null }>`
- `resolveDriverLink(token: string): Promise<{ link: DriverLink; trip: Trip; driver: Driver }>`
- `GET | POST | DELETE /api/carrier/loads/:id/driver-link`. GET returns the status, POST returns 201 `{ path, expiresAt }`, DELETE returns 204.

- [ ] **Step 1: Write failing tests** in `driver-chat.api.spec.ts`:
  - `creates a link once the LR is issued`: POST gives 201 and `path` matches `/^\/d\/[a-f0-9]{64}$/`; GET gives `{ canSend: true, active: true }`.
  - `refuses a link before the LR`: on `assignedTrip`, POST gives 409 `WRONG_STATE`.
  - `another carrier gets 404` and `accounts role gets 403` on POST.
  - `cancel`: DELETE gives 204; GET then gives `active: false`.
- [ ] **Step 2: Run them.** `cd e2e && npx playwright test --project=api driver-chat` — expected: FAIL with 404.
- [ ] **Step 3: Add the model and migration**, then run `npx prisma generate` in `backend/`.
- [ ] **Step 4: Implement the service.**
  - Sending is allowed in `READY_FOR_PICKUP`, `IN_TRANSIT`, `ON_HOLD` and `DELIVERED` while no live POD exists and a driver is set.
  - Creating revokes the trip's earlier links in the same transaction.
  - Audit `DRIVER_LINK_SENT` and `DRIVER_LINK_CANCELLED`, without the token.
  - `resolveDriverLink` throws `HttpError(410, 'LINK_ENDED', 'This link has ended. Call your transporter for a new one.')` for an unknown, revoked or expired token, a cancelled trip, an inactive driver, or `trip.driverId !== link.driverId`. One message for all cases, so nothing is revealed.
- [ ] **Step 5: Add the routes.** POST and DELETE sit behind the existing `canRun`; GET is open to any user of that carrier.
- [ ] **Step 6: Run the Step 2 command** — expected: PASS.
- [ ] **Step 7: Commit** `Driver chat: links a carrier can send and cancel`.

### Task 2: The driver API

**Files:**
- Create in `backend/src/modules/driver-chat/`: `driver-chat.{routes,controller,service,validation,mapper}.ts`, `driver-chat.middleware.ts`
- Modify: `backend/src/routes/public.routes.ts` (mount `/driver-chat`)
- Modify: `backend/src/modules/billing/billing.service.ts` (`deliveredTx`)
- Modify: `backend/src/modules/activity/activity.mapper.ts`, `backend/src/modules/trips/trip.mapper.ts` (actor label)
- Test: `e2e/tests/driver-chat.api.spec.ts`

**Interfaces:**
- Consumes: `resolveDriverLink`; `recordEvent`, `markDelivered`, `reportProblem`, `uploadPod`, `trackFlags`; `lrHtml`; `uploadSingle`.
- Produces: `type DriverStep = 'REACHED_PICKUP' | 'LOADED' | 'REACHED_DROP' | 'DELIVERED' | 'POD' | 'WAIT' | 'DONE'`
- Produces: `DriverChatView { step: DriverStep; number: string; language: string; driverName: string; carrierName: string; truckNumber: string | null; pickup, drop: { name, line1, city, contactName, contactPhone } | null; material: string | null; eta: string | null; needsEta: boolean; canShareLocation: boolean; canReportProblem: boolean; timeline: { type: string; at: string; location: string | null }[] }`
- All routes need `X-Driver-Link`. Every POST returns the fresh `DriverChatView`:
  - `GET /driver-chat`, `GET /driver-chat/lr`
  - `POST /driver-chat/events` `{ type, location?, eta? }`
  - `POST /driver-chat/delivered` `{ goodQty, damagedQty, remarks? }`
  - `POST /driver-chat/problems` `{ kind, description }`
  - `POST /driver-chat/pod` multipart `photo`, `remarks?`

- [ ] **Step 1: Write failing tests:**
  - `driver completes the trip`: view step goes `REACHED_PICKUP → LOADED → REACHED_DROP → DELIVERED → POD → DONE`; the shipper's trip is `DELIVERED` after the quantity.
  - `no money in the view`: the JSON text does not match `/budget|awardedAmount|quote|invoice|margin|advance/i`.
  - `repeated tap`: a second `REACHED_PICKUP` gives 409 `ALREADY_RECORDED`, and GET gives step `LOADED`.
  - `carrier enters the quantity`: the driver view moves to `POD`; a driver POST to `/delivered` gives 409.
  - `both at once`: `Promise.all` of driver and carrier quantity gives statuses `[200, 409]` once sorted, and one `DELIVERED` audit row.
  - `ended links`: after cancel, after a newer link and after a driver swap, GET gives 410 `LINK_ENDED`; the same for a made-up token and no header.
  - `bad POD`: a text file named `.jpg` gives 400 `FILE_TYPE`; a 6 MB file gives 400 `FILE_TOO_LARGE`; step stays `POD`.
  - `problem`: `BREAKDOWN` puts the trip `ON_HOLD` with step `WAIT`; `DELAY` leaves it `IN_TRANSIT`.
  - `history`: the activity row for a driver step has actor `Driver`.
- [ ] **Step 2: Run** `npx playwright test --project=api driver-chat` — expected: the new tests FAIL.
- [ ] **Step 3: Make quantity first-save-wins.** In `deliveredTx`, replace the update with `updateMany` filtered by `{ id, status: 'IN_TRANSIT' }`; when `count` is 0, throw the existing `WRONG_STATE` conflict.
- [ ] **Step 4: Implement the middleware:** resolve the link from the header, set `lastOpenedAt`, and allow 60 requests a minute per link (in memory), then 429 `TOO_MANY_REQUESTS`. It runs before the upload is read.
- [ ] **Step 5: Implement the service and mapper.**
  - Actor: `{ id: 'driver:' + driver.id, name: driver.name, roles: [] }`. Both mappers label ids starting `driver:` as `Driver`.
  - Step: `READY_FOR_PICKUP` and `IN_TRANSIT` follow `trackFlags`; `DELIVERED` without a live POD is `POD`; with one, and for later statuses, `DONE`; anything else is `WAIT`.
  - In `DONE`, return only step, number, language and an empty timeline, with the other fields null or false. Every other route then gives 410.
  - Check the file's leading bytes for JPG, PNG, WebP and PDF.
  - Send `lrNumber: ''` to `uploadPod`. A driver's photo is never auto-matched, so the shipper reviews and accepts it.
- [ ] **Step 6: Run** the driver-chat tests, then `npx playwright test --project=api carrier.onroad execution` — expected: PASS.
- [ ] **Step 7: Commit** `Driver chat: driver records trip steps, quantity, problems and POD`.

### Task 6: Carrier alert when a driver reports a problem

Added 18 Dec 2026 at the user's request. Build it after Task 2 and before Task 3.

**Files:**
- Modify: `backend/src/modules/driver-chat/driver-chat.service.ts`
- Test: `e2e/tests/driver-chat.api.spec.ts`

**Interfaces:**
- Consumes: `notifyCarrier(carrierCompanyId, { kind, tripId, title, body })` (never throws).
- Produces: a notification of kind `DRIVER_PROBLEM`.

- [ ] **Step 1: Write failing tests:**
  - `a driver's breakdown alerts the carrier`: the carrier's `GET /notifications` has one new unread row with kind `DRIVER_PROBLEM`, the trip's id, title `Breakdown reported on {number}` and body `{driver name}: {description}`.
  - `each kind has its title`: `Accident reported on {number}`, `Delay reported on {number}`, `Problem reported on {number}` (for `OTHER`).
  - `no false alerts`: a refused report adds no row; a problem the carrier records adds no row; the shipper and other carriers get none.
- [ ] **Step 2: Run** `npx playwright test --project=api driver-chat.api` — expected: the new tests FAIL.
- [ ] **Step 3: Call `notifyCarrier`** for the trip's carrier once the report is saved.
- [ ] **Step 4: Run** the Step 2 command, then `notifications.api` — expected: PASS.
- [ ] **Step 5: Commit** `Driver chat: alert the carrier when a driver reports a problem`.

### Task 3: "Send link to driver" on the carrier's load page

**Files:**
- Create: `frontend/src/components/carrier/road/DriverLinkCard.tsx`
- Modify: `frontend/src/app/carrier/shipments/[id]/page.tsx`, `frontend/src/components/carrier/DriversTab.tsx` (line 110 copy)
- Test: `e2e/tests/driver-chat.ui.spec.ts`

**Interfaces:**
- Consumes: the Task 1 routes; `useCanRun()`; `load.execution.driverPhone`.
- Produces: `DriverLinkCard({ load }: { load: LoadDetail })`

- [ ] **Step 1: Write failing UI tests:**
  - `Send link to driver` opens a URL starting `https://wa.me/91` whose text contains the shipment number and `/d/`.
  - `Copy link` shows the toast `Link copied.`
  - After `Cancel link`, the card shows `No active link`.
  - The accounts role sees no buttons. The card is absent before the LR is issued.
- [ ] **Step 2: Run** `npx playwright test --project=ui driver-chat` — expected: FAIL.
- [ ] **Step 3: Implement the card.**
  - The link is `window.location.origin + path`. Open the WhatsApp tab during the click, then set its address, so the browser does not block it.
  - Message: `{carrier}: shipment {number}, {pickup city} to {drop city}. Open this link to update your trip: {link}`
  - Because only the hash is stored, sending or copying again creates a new link. Show `Sending a new link ends the earlier one.`
  - Show sent time, and `Opened {time}` or `Not opened yet`.
- [ ] **Step 4: Update the Drivers tab copy** to `Drivers get a link to a trip chat. They need no app or login.`
- [ ] **Step 5: Run the Step 2 command** — expected: PASS.
- [ ] **Step 6: Commit** `Driver chat: carrier sends the link from the load page`.

### Task 4: The driver's chat page

**Files:**
- Create: `frontend/src/app/d/[token]/page.tsx` (outside the app shell; `noindex`)
- Create: `frontend/src/components/driver/{DriverChat,StepCard,LocationButton,ProblemCard,PodCard}.tsx`
- Create: `frontend/src/lib/driver-api.ts`, `frontend/src/types/driver.types.ts`, `frontend/src/constants/driver.copy.ts`
- Test: `e2e/tests/driver-chat.phone.spec.ts`

**Interfaces:**
- Consumes: the Task 2 routes and `DriverChatView`.
- Produces: `driverApi<T>(token: string, path: string, init?: RequestInit & { json?: unknown }): Promise<T>`. It sends `X-Driver-Link` and never the signed-in user's token.
- Produces: `DRIVER_COPY: Record<'en'|'hi'|'ta'|'te'|'kn'|'ml'|'mr', DriverCopy>`. Every language has every key (enforced by the type).

- [ ] **Step 1: Write failing phone tests (390 px):**
  - The whole trip through the buttons ends with `All done. Thank you.`
  - A driver saved as `hi` sees Hindi; switching to English changes the buttons and survives a reload.
  - With location granted, `Share location` records the coordinates; with it denied, a place-name box appears and works.
  - The reply to `Reached pickup` is dropped after the server saves it; tapping again shows the Loaded step and no error.
  - Offline, a tap shows `No connection. Try again.` and the button stays.
  - A cancelled link shows the ended message and no trip details.
  - No sideways scrolling, and main buttons are at least 48 px high.
- [ ] **Step 2: Run** `npx playwright test --project=ui-phone driver-chat` — expected: FAIL.
- [ ] **Step 3: Build the chat.**
  - Past steps show as sent bubbles with times; the current step is the last card, with one main button.
  - The trip card has tap-to-call contacts and `View LR` (fetched with the header, opened as a blob).
  - On 409, reload the view and show the current step. Reload also when the page regains focus, so carrier entries appear.
  - Disable buttons while saving.
- [ ] **Step 4: Build the inputs.**
  - Loaded asks for the expected arrival only when `needsEta`.
  - Quantity has good, damaged and remarks.
  - POD uses `accept="image/*,application/pdf"` and shrinks photos over 5 MB to 2000 px JPG before sending.
  - Location is read only on tap and sent as `12.97160, 77.59460` (five decimals).
- [ ] **Step 5: Add the privacy notice** above the first button: `Your trip updates, and your location when you share it, are sent to {carrier} and the shipper.`
- [ ] **Step 6: Run the Step 2 command** — expected: PASS.
- [ ] **Step 7: Commit** `Driver chat: phone page for drivers`.

### Task 5: Security review, regression and docs

**Files:**
- Modify: `docs/MODULES.md`, `docs/carrier/TRACKER.md`, `.claude/agents/kiran.md`, `.claude/agents/tara.md`, `.claude/team/ROSTER.md`

- [ ] **Step 1: Security review by `sam`** of token handling, 410 behaviour, fields returned, upload checks, logs and CORS for `X-Driver-Link`. Fix every confirmed finding, with a test for each.
- [ ] **Step 2: Full regression.** `npm run typecheck` in `backend/`, `npx tsc --noEmit` in `frontend/`, `npm test` in `e2e/` — expected: no type errors, and no failures that were not there before Task 1.
- [ ] **Step 3: Update the docs:** the flow, the https hosting requirement, what is not included, and ownership of `driver-chat` (`kiran`) and the driver page (`tara`).
- [ ] **Step 4: Have a speaker of each language check `driver.copy.ts`.** Until then, list unchecked languages in `TRACKER.md`.
- [ ] **Step 5: Commit** `Driver chat: review fixes and docs`.
