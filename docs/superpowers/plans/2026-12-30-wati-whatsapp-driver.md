# Wati WhatsApp for drivers: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drivers receive trip assignments on WhatsApp (Wati API v3) and accept, reject, send trip steps, report
delays and breakdowns, and send POD and receipt photos. Each action goes through the existing driver services.

**Architecture:** A backend Wati client (`lib/wati.ts`) and a `whatsapp` module. The module sends templates and session
messages, receives a token-protected webhook, deduplicates and logs events, identifies the driver by phone, and calls
the existing `driver.service` / `driver-expense.service` functions with a login-less `DriverCtx`. Three new tables: an
event log with a dedupe key, an outbox of sends with delivery state, and the per-driver conversation state.

**Tech Stack:** Express 4, TypeScript, Prisma 5 (PostgreSQL), Zod (as used in the `*.validation.ts` files), Node
`fetch`, Playwright API tests with a local mock Wati server.

**Spec:** `docs/superpowers/specs/2026-12-30-wati-whatsapp-driver-design.md`

**Working copy:** worktree `d:\USERS\TMS\digitrell-tms-wati`, branch `feature/wati-whatsapp` (from `origin/main`), its
own PR. Never commit on `ux/phase2-components`.

**Owners (CLAUDE.md, delegate by default):** Kiran builds the module (driver/carrier side). Ravi reviews Task 2 (schema)
and Task 4 (`DriverCtx` change). Sam reviews Tasks 3 and 6 (webhook auth, phone-to-trip visibility). Arun owns the e2e
mock and the specs. Leela writes the setup doc in Task 8.

## Global Constraints

- Env names exactly `WATI_API_KEY`, `WATI_BASE_URL` (existing), plus new `WATI_WEBHOOK_TOKEN`,
  `WATI_TPL_TRIP_ASSIGNED` (default `trip_assigned`), `WATI_TPL_TRIP_UPDATE` (default empty = off) and `WATI_CHANNEL`
  (default empty = the default channel). No other credential names.
- All Wati paths start with `/api/ext/v3`. Only these are used: `GET /channels`, `GET /messageTemplates`,
  `POST /messageTemplates/send`, `POST /conversations/messages/text`,
  `POST /conversations/messages/interactive`, `GET /conversations/messages/file/{message_id}`.
- Request timeout 8000 ms. Only GETs are retried: at most 2 retries, on 429, 5xx or timeout, honouring `Retry-After`
  capped at 10 s, otherwise 500 ms then 1500 ms. POSTs are never retried.
- Never log or return: the API key, the webhook token, full phone numbers (mask as `******1234`), message text or
  media. The raw webhook payload is never stored.
- "ACCEPTED" (Wati took the send) is never shown or reported as "delivered".
- Business code never throws because of WhatsApp: a failed send is recorded in the outbox, and the trip action stands.
- Reply copy is plain English, at most 300 characters, with no money amounts other than the receipt amount the driver
  typed, and no shipper budget, rate or freight.
- Interactive buttons: at most 3, each 1–20 characters.
- No backfill: `tellOpenTrips` does not send WhatsApp.
- Loading/unloading evidence is out of scope; WhatsApp accepts only POD and expense receipts.

## Review Focus

1. **A driver with two active trips taps a step button.** Expected: the step goes to the trip the buttons were last sent for
   (v3 buttons carry only `text`, so `sendButtons` sets the session `activeTripId`), never to "the first active
   trip". Test in
   Task 6.
2. **The phone is stored differently in `Driver.phone` and `waId`** (`9876543210` vs `919876543210` vs
   `+91 98765 43210`). Expected: all three match the same driver, and two drivers never match one number. Test in
   Task 6.
3. **The driver was swapped off the trip after the assignment message, then taps Accept or Loaded on that old
   message.** Expected: refused with "You're no longer on SH-…", and nothing recorded. Test in Task 6.
4. **Wati sends the same inbound message twice, close together** (concurrent requests, not sequential). Expected: one
   action, one reply. The dedupe insert must be the gate, not a select-then-insert. Test in Task 3.
5. **WATI_API_KEY is missing or Wati is down while a carrier assigns a truck.** Expected: the assignment still
   succeeds, with an outbox row `NOT_CONFIGURED` or `FAILED`. Test in Task 5.

---

### Task 0: Worktree ready

- [ ] **Step 1:** Copy `d:\USERS\TMS\digitrell-tms\backend\.env` to `d:\USERS\TMS\digitrell-tms-wati\backend\.env`
  (untracked; `e2e/test-env.ts` reads it). Run `npm ci` in `backend` and `e2e`, and `npx prisma generate` in `backend`.
- [ ] **Step 2:** Baseline: `cd e2e && npx playwright test --project=api driver. exceptions. carrier.driver-money` and
  record the pass/fail counts in `docs/superpowers/plans/wati-baseline.txt` (not committed). Later regressions are
  judged against this.

### Task 1: Config, Wati client, mock Wati, connection test

**Files:**
- Modify: `backend/src/config/env.ts` (the `wati` block)
- Create: `backend/src/lib/wati.ts`
- Create: `backend/src/modules/whatsapp/wati-admin.controller.ts`
- Modify: `backend/src/modules/platform/platform.routes.ts` (one route)
- Create: `e2e/mocks/wati-mock.ts` (mock server)
- Modify: `e2e/playwright.config.ts` (a third `webServer`; Wati env on the backend server), `e2e/test-env.ts`
  (`WATI_MOCK_PORT`, default 4190; `WATI_MOCK_URL`; `WATI_TEST_TOKEN = 'test-wati-webhook-token-0123456789abcdef'`)
- Test: `e2e/tests/whatsapp.connection.api.spec.ts`, `e2e/tests/whatsapp.mock.ts` (test-side helpers for the mock)

**Interfaces:**
- Produces:
  - `env.wati: { apiKey: string; baseUrl: string; webhookToken: string; tplAssigned: string; tplUpdate: string; channel: string | null }`
  - `watiConfig(): { ok: true } | { ok: false; problem: 'MISSING_KEY' | 'MISSING_URL' | 'BAD_URL' }`. BAD_URL means
    not https in production, not http(s) otherwise, or a path other than `/`.
  - `type WatiResult<T> = { ok: boolean; status: number; error: string | null; data: T | null }`. `status` is 0 for a
    timeout or network error or when not configured. `error` is a short safe code: `NOT_CONFIGURED`, `TIMEOUT`,
    `NETWORK`, `RATE_LIMITED`, `HTTP_<status>`, or `WATI_REJECTED` (200 with `success:false`).
  - `watiGet<T>(path: string, query?: Record<string, string | number>): Promise<WatiResult<T>>` (with retries)
  - `watiPost<T>(path: string, body: unknown): Promise<WatiResult<T>>` (no retries)
  - `watiGetFile(messageId: string): Promise<WatiResult<{ buffer: Buffer; mimeType: string }>>` (with retries;
    stops reading past 5 MB and returns `error: 'TOO_LARGE'`)
  - `maskPhone(p: string): string`
  - Route `GET /api/platform/integrations/wati/test` (`requirePlatform(PLATFORM_ADMIN)`) →
    `{ configured: boolean, problem: string | null, ok: boolean, httpStatus: number, error: string | null, channels: { id: string; name: string | null; phone: string | null; isDefault: boolean }[], note: 'Connection check only. It does not prove a message can be delivered.' }`
  - Mock (`e2e/mocks/wati-mock.ts`, plain Node `http`, run with `npx ts-node`):
    - Records every request (method, path, query, auth header present y/n, JSON body).
    - `GET /__mock/requests?since=<iso>`, `POST /__mock/reset`, and `POST /__mock/next` with
      `{ path: string; status: number; body?: unknown; delayMs?: number; headers?: Record<string,string>; times?: number }`
      to queue canned responses per path prefix.
    - `PUT /__mock/files/:messageId` with `{ mimeType, base64 }` to stage media.
    - Default responses: `/channels` → `{ "channels": [{ "id": "ch1", "name": "Default", "phone_number": "919000000000", "is_default": true }] }`;
      `messageTemplates/send` → `{ "success": true, "broadcast_id": "b1", "recipients": [] }`; text/interactive →
      `{ "message": { "id": "<uuid>", "status": "SENT" } }`; `messageTemplates` GET → one approved `trip_assigned`.
      The 401 check: a missing `Authorization: Bearer test-wati-key` gets 401.
  - Backend webServer env: `WATI_API_KEY=test-wati-key`, `WATI_BASE_URL=http://localhost:<mock>`,
    `WATI_WEBHOOK_TOKEN=<WATI_TEST_TOKEN>`. These are always set explicitly, so the real key in `backend/.env` is
    never used by tests (dotenv does not override existing env).

- [ ] **Step 1: Write the failing tests** in `whatsapp.connection.api.spec.ts` (as the platform admin, using
  the login from `admin.auth.api.spec.ts`):
  - `connection ok lists channels`: 200 with `ok:true`, `httpStatus:200`, one channel `isDefault:true`, the `note` as
    above, and the JSON text contains neither `test-wati-key` nor `Bearer`.
  - `wati 401 reported safely`: queue `/channels` → 401; expect `ok:false, httpStatus:401, error:'HTTP_401'`.
  - `429 retried with Retry-After then ok`: queue 429 with `Retry-After: 1` once; expect `ok:true`, and the mock saw 2
    `/channels` requests.
  - `timeout reported`: queue `delayMs: 9000` twice plus a third; expect `ok:false, error:'TIMEOUT'` (test timeout 60 s).
  - `tenant user refused`: a carrier user token gets 401.
- [ ] **Step 2:** Run `npx playwright test --project=api whatsapp.connection` → FAIL (404 route).
- [ ] **Step 3:** Implement the env block, `lib/wati.ts`, the controller, the route and the mock. Validation is done
  in `watiConfig()`, not at boot, so the app starts without Wati. Log one line per call:
  `wati GET /channels 200 123ms`.
- [ ] **Step 4:** Rerun → PASS. `cd backend && npx tsc --noEmit` → no errors.
- [ ] **Step 5: Commit** `Wati client, admin connection test and mock Wati for tests`.

### Task 2: Tables (Ravi reviews)

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261230100000_whatsapp_driver/migration.sql` (via `npx prisma migrate dev --name whatsapp_driver`, then renamed to this timestamp)

**Interfaces — Produces (Prisma models, exact fields):**
```prisma
// Every Wati webhook event and every send we make: dedupe key and processing log. No message text or raw payload.
model WhatsAppEvent {
  id          String    @id @default(cuid())
  waEventKey  String    @unique
  eventType   String
  direction   String    // IN | OUT
  driverId    String?
  carrierId   String?
  tripId      String?
  status      String    @default("RECEIVED") // RECEIVED | PROCESSED | IGNORED | FAILED
  outcome     String?   // short code, e.g. STEP_REACHED_PICKUP, UNKNOWN_NUMBER, WRONG_STATE, NOT_ON_TRIP
  phoneMasked String?
  createdAt   DateTime  @default(now())
  processedAt DateTime?
  @@index([driverId, createdAt])
  @@index([tripId])
}

// One row per message we ask Wati to send. state moves only forward (QUEUED<ACCEPTED<DELIVERED<READ; FAILED/NOT_CONFIGURED terminal).
model WhatsAppOutbox {
  id            String   @id @default(cuid())
  kind          String   // TRIP_ASSIGNED | TRIP_UPDATE | REPLY | UNKNOWN_NUMBER
  driverId      String?
  tripId        String?
  dedupeKey     String?  @unique // TRIP_ASSIGNED: `${driverId}:${tripId}:${truckNumber}`
  template      String?
  watiMessageId String?  @unique
  state         String   @default("QUEUED")
  error         String?
  phoneMasked   String
  createdAt     DateTime @default(now())
  updatedAt     DateTime @updatedAt
  @@index([driverId, tripId])
}

// The conversation with one driver: the session window and what the bot is waiting for.
model WhatsAppSession {
  driverId      String    @id
  lastInboundAt DateTime?
  activeTripId  String?
  pending       Json?     // { kind: 'AWAIT_PROBLEM_TEXT'|'AWAIT_PHOTO_KIND'|'AWAIT_EXPENSE_TYPE'|'AWAIT_EXPENSE_AMOUNT', tripId, fileKey?, ext?, problemKind?, expenseType?, until: ISO }
  updatedAt     DateTime  @updatedAt
}

// Numbers that are not a driver got the generic reply: once a day at most.
model WhatsAppUnknownReply {
  phoneHash String   @id // sha256 of the normalised number
  repliedAt DateTime
}
```
- [ ] **Step 1:** Add the models and run `npx prisma migrate dev --name whatsapp_driver` against the dev DB. Expected:
  a migration is created and the client is generated.
- [ ] **Step 2:** Run `cd e2e && npx playwright test --project=api whatsapp.connection` (global-setup applies
  migrations to the test DB) → still PASS.
- [ ] **Step 3:** Ravi reviews the schema and migration. Apply his findings.
- [ ] **Step 4: Commit** `WhatsApp event log, outbox and session tables`.

### Task 3: Webhook: token, validation, dedupe, statuses (Sam reviews)

**Files:**
- Create: `backend/src/modules/whatsapp/webhook.routes.ts`, `webhook.controller.ts`, `webhook.validation.ts`, `event-log.service.ts`, `phone.ts`
- Modify: `backend/src/app.ts` (mount `/api/webhooks/wati` **before** `express.json` with its own `express.json({ limit: '256kb' })`, after `securityHeaders`)
- Test: `e2e/tests/whatsapp.webhook.api.spec.ts`

**Interfaces:**
- Produces:
  - `POST /api/webhooks/wati/:token`: wrong or missing token, or `WATI_WEBHOOK_TOKEN` shorter than 32 characters → 404
    with the standard not-found body. A valid token → always 200 `{ ok: true }` (invalid bodies too, so Wati doesn't
    retry them). Per-IP rate limit: 600/min using the existing `ipRateLimit`.
  - `normalisePhone(raw: string): string | null`: digits only; 10 digits → prefix `91`; 12 digits starting `91` kept;
    anything else → null.
  - `eventKey(e): string`: `in:${whatsappMessageId ?? id}` for `eventType === 'message'`, otherwise
    `st:${eventType}:${whatsappMessageId ?? id}:${statusString ?? ''}`.
  - `claimEvent(key, fields): Promise<WhatsAppEvent | null>`: `create`; on P2002 returns null (duplicate).
  - `finishEvent(id, status, outcome, refs?: { driverId?, carrierId?, tripId? }): Promise<void>`
  - `applyStatus(watiMessageId: string, eventType: string): Promise<void>`: maps
    `sentMessageDELIVERED*` → DELIVERED and `sentMessageREAD*` → READ, and any event type containing `Failed` →
    FAILED. A state only moves forward; FAILED only from QUEUED or ACCEPTED.
  - `handleInbound(e: WatiMessageEvent): Promise<void>`: a stub that finishes as IGNORED/`NOT_YET`. Task 6 replaces it.
  - `WatiMessageEvent` (Zod, `.passthrough()`): `eventType: string`, `id: string`, `whatsappMessageId?: string`,
    `waId?: string`, `type?: string`, `text?: string | null`, `data?: unknown`, `buttonReply?: unknown`,
    `interactiveButtonReply?: unknown`, `listReply?: unknown`, `statusString?: string`, `timestamp?: string`.
  - Processing order: validate → claim → respond 200 → `setImmediate` process → finish. Errors are caught and marked
    FAILED with outcome `ERROR`; the log never includes the body.
- [ ] **Step 1: Write the failing tests:**
  - `wrong token is 404`, `no token is 404`.
  - `garbage body is 200 and logged IGNORED` (DB check through `db()` from `driver.notify.helpers.ts`:
    `WhatsAppEvent` with `status='IGNORED'` and `outcome='INVALID'` and the key `invalid:<sha256 of body>`).
  - `duplicate inbound processed once`: send the same `message` event 3 times **concurrently** (`Promise.all`);
    exactly one `WhatsAppEvent` row; all three responses 200.
  - `delivered then read then late delivered`: seed an outbox row `watiMessageId='w1', state='ACCEPTED'`; post
    `sentMessageREAD_v2` then `sentMessageDELIVERED_v2` for `w1` → the state is `READ`.
  - `no payload stored`: after a `message` event with text `SECRET-TEXT-123`, no column of `WhatsAppEvent` contains it.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; `tsc --noEmit` clean.
- [ ] **Step 5:** Sam reviews (token compare with `crypto.timingSafeEqual` on equal-length buffers, logging, limit).
- [ ] **Step 6: Commit** `Wati webhook with token, dedupe and delivery statuses`.

### Task 4: Driver services work without an app login (Ravi reviews)

**Files:**
- Modify: `backend/src/modules/driver/driver.service.ts`, `driver-expense.service.ts`, `driver.controller.ts`
  (`ctxOf`), `driver-money.controller.ts`
- Test: the existing `e2e/tests/driver.*.api.spec.ts` and `carrier.driver-money.api.spec.ts` (regression)

**Interfaces:**
- Produces:
  - `DriverCtx` becomes `{ actorId: string; name: string; carrierId: string; driverId: string; channel: 'APP' | 'WHATSAPP' }`.
    In the app `actorId` is the user id, as before. On WhatsApp it is `whatsapp:driver:<driverId>`.
  - `ackState(tripId, driverId)`: a `DRIVER_ACKNOWLEDGED` row counts when `data.driverId == driverId` **or**
    `actor` is that driver's user id (old rows). Every new `DRIVER_ACKNOWLEDGED` audit writes `data.driverId` and
    `data.channel`.
  - `whatsappCtx(driver: { id: string; name: string; carrierId: string }): DriverCtx` exported from `driver.service.ts`.
  - `declineAssignment(d: DriverCtx, tripId: string): Promise<{ declinedAt: Date; already: boolean }>`:
    - `ownTrip` must pass.
    - The trip status must be one of `TRUCK_CONFIRMED | CLEARED | READY_FOR_PICKUP`; otherwise it throws 409
      `WRONG_STATE` "You can only decline before loading."
    - Once per assignment (same rule as `ackState`).
    - Writes the audit `DRIVER_DECLINED` with `{ driver, driverId, channel }`.
    - Calls `notifyCarrier` with the new `NOTICE.DRIVER_DECLINED` (add it to `notification.kinds.ts`, as urgent
      the same way other urgent carrier kinds are marked there), title `${number} ${firstName} declined the trip`,
      body `Reassign a driver.`
    - No trip status change, no exception, nothing on shipper notices or the activity feed.
  - Where an `Actor` is built from the ctx, `id: d.actorId`. Check every `actor.id` use downstream
    (`recordEvent`, `reportProblem`, `uploadPod`, `addExpense`, `resendDeliveryCode`) for a foreign key to `User`; the
    schema has none on these paths (`AuditLog.actor` is a String). If any is found, stop and ask Ravi.
- [ ] **Step 1:** Make the change; `tsc --noEmit` clean.
- [ ] **Step 2:** Run the Task 0 baseline set → the same counts as the baseline.
- [ ] **Step 3:** Ravi reviews (audit actor format, the ack rule, the urgent notice).
- [ ] **Step 4: Commit** `Driver services accept a login-less WhatsApp driver; decline notice for carriers`.

### Task 5: Outbound assignment and session messages

**Files:**
- Create: `backend/src/modules/whatsapp/outbound.service.ts`, `messages.ts` (all reply copy and button labels)
- Modify: `backend/src/modules/carrier/execution/assignment.service.ts` (next to lines 339–340) and
  `on-road.service.ts` (next to line 502): call `notifyAssignedWhatsApp(...)` next to `tellDriverAssigned`, not
  inside it.
- Test: `e2e/tests/whatsapp.outbound.api.spec.ts`

**Interfaces:**
- Produces:
  - `notifyAssignedWhatsApp(driverId: string, trip: TripFacts & { truckNumber?: string | null }, truckNumber: string): Promise<void>`.
    It never throws.
    - Loads the active driver with a valid `normalisePhone`; otherwise returns.
    - Claims the outbox with `dedupeKey = ${driverId}:${tripId}:${truckNumber}`; a P2002 → return.
    - Not configured → state `NOT_CONFIGURED`.
    - Otherwise `POST /api/ext/v3/messageTemplates/send` with:
      ```json
      { "template_name": "<env.wati.tplAssigned>", "broadcast_name": "trip_assigned_<tripNumber>", "channel": "<env.wati.channel or null>",
        "recipients": [{ "phone_number": "<normalised>", "local_message_id": "<outbox id>",
          "custom_params": [ {"name":"trip_number","value":"SH-…"}, {"name":"route","value":"Chakan → Medchal"},
            {"name":"reporting_time","value":"<startText>"}, {"name":"truck_number","value":"<formatted>"},
            {"name":"pickup_address","value":"<pickup name, line1, city>"} ] }] }
      ```
    - On `success:true` → ACCEPTED, and `watiMessageId` is taken from the response `recipients[0]` when it has an id.
      Then set `WhatsAppSession.activeTripId = tripId`. Otherwise FAILED with the safe error.
  - `sendText(driverId, tripId | null, text, kind = 'REPLY')` → `POST /api/ext/v3/conversations/messages/text` with
    `{ target: <phone>, text }`, but only when `lastInboundAt` is within 24 h. Otherwise, with `tplUpdate` set, it
    sends that template with param `message`; otherwise it records `SKIPPED_NO_SESSION`.
  - `sendButtons(driverId, tripId, body, buttons: string[])` → `POST /api/ext/v3/conversations/messages/interactive`
    with `{ target, type: 'buttons', button_message: { body, buttons: [{ text }] } }`. Asserts 1–3 buttons of 1–20
    characters each. Within the session window only. Sets `WhatsAppSession.activeTripId = tripId`.
  - Unassign, cancel and reschedule: `tellDriverOff`, `tellDriverCancelled` and `tellDriverRescheduled` also call
    `sendText`.
- [ ] **Step 1: Write the failing tests** (the assign helper from `lr.helpers.ts`; mock requests via
  `whatsapp.mock.ts`):
  - `assignment sends the template once`: after `assignedTrip`, the mock saw exactly one
    `POST /api/ext/v3/messageTemplates/send` with `template_name:'trip_assigned'`, the recipient `phone_number` is
    the driver's normalised number, and `custom_params` names are exactly the 5 above. Re-saving the same assignment →
    still one.
  - `truck change sends again`: change the truck → 2 sends.
  - `driver without login still gets it`: the fleet driver has no login (default) → sent.
  - `wati down does not block assignment`: queue 500 for `messageTemplates/send` → the assign returns 200 and the
    outbox state is `FAILED` with error `HTTP_500`. The mock saw exactly one send attempt (no retry).
  - `config validation` (in `whatsapp.connection.api.spec.ts`): spawn `npx ts-node -e` in `backend` (no DB) with
    the env overridden, printing `JSON.stringify(watiConfig())` and the `error` of `await watiPost('/x', {})`:
    `WATI_API_KEY=''` → `MISSING_KEY` + `NOT_CONFIGURED`; `WATI_BASE_URL='https://h/api'` → `BAD_URL`;
    `NODE_ENV=production` with `http://` → `BAD_URL`. The `NOT_CONFIGURED` outbox state follows from that error
    (one line in `notifyAssignedWhatsApp`).
  - `200 with success:false is FAILED`: queue `{ success:false, error:'x' }` → FAILED, error `WATI_REJECTED`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; rerun the baseline set.
- [ ] **Step 5: Commit** `Send trip assignment on WhatsApp through an approved Wati template`.

### Task 6: Inbound driver actions (Sam reviews)

**Files:**
- Create: `backend/src/modules/whatsapp/inbound.service.ts` (replaces the Task 3 stub), `intent.ts`
- Modify: `messages.ts`
- Test: `e2e/tests/whatsapp.driver.api.spec.ts`, helper `e2e/tests/whatsapp.mock.ts` gains
  `driverSays(request, phone, { text?, button?, type? })`, which posts a realistic `message` event (unique
  `whatsappMessageId`) to the webhook.

**Interfaces:**
- Consumes: `whatsappCtx`, `acknowledge`, `declineAssignment`, `recordStep`, `problem`, `ownTrip` (Task 4);
  `sendText`, `sendButtons` (Task 5); `claimEvent`, `finishEvent`, `normalisePhone` (Task 3).
- Produces:
  - `parseIntent(e: WatiMessageEvent, session): Intent`, where
    `Intent = { kind: 'ACCEPT'|'REJECT'|'REACHED_PICKUP'|'LOADED'|'REACHED_DROP'|'DELAY'|'BREAKDOWN'|'HELP'|'TRIPS'|'PICK_TRIP'|'TEXT'|'MEDIA'|'UNKNOWN'; tripNumber?: string; text?: string }`.
    - The button text is read from `buttonReply`, `interactiveButtonReply` or `listReply`, whichever has a string
      `text` or `title` (then `payload` or `id`), else `e.text` when `type` is `button` or `interactive`.
    - The labels match case-insensitively: `Accept`, `Reject`, `Reached pickup`, `Loaded`, `Reached drop`,
      `Delay`, `Breakdown`, `Help`.
    - Plain-text keywords (whole word, case-insensitive): `accept|ok|yes` → ACCEPT; `reject|decline|no` → REJECT;
      `pickup|reached pickup` → REACHED_PICKUP; `loaded` → LOADED; `drop|reached drop|unloading` → REACHED_DROP;
      `delay|late` → DELAY; `breakdown|accident` → BREAKDOWN; `trips` → TRIPS; `help|hi|hello|menu` → HELP.
    - A word matching `/SH-\d+/i` sets `tripNumber`.
    - `type` in `image|document` → MEDIA (Task 7).
  - The trip a message acts on, in order: the `tripNumber` in the message, then the session `activeTripId`, then the
    driver's only open trip (statuses `TRUCK_CONFIRMED, CLEARED, READY_FOR_PICKUP, IN_TRANSIT, ON_HOLD` with
    `deliveredAt null`). With more than one and no pick → a list message (`type:'list'`, one row per trip,
    `title` = trip number) and outcome `ASK_TRIP`. A pick sets `activeTripId`.
  - Every action runs `ownTrip` through the service. Service errors map to replies: 404 → "You're no longer on
    {number}."; 409 → the service's message; other errors → "Something went wrong. Your carrier has not been
    updated. Try again or call them." with outcome `ERROR`.
  - After success: the confirmation via `sendText`, then `sendButtons` with the next steps:
    - After ACCEPT: [Reached pickup, Delay, Help].
    - After REACHED_PICKUP: [Loaded, Delay, Help].
    - After LOADED: [Reached drop, Delay, Breakdown].
    - After REACHED_DROP: text only: "Get the consignee to confirm receipt with the code sent to them. Your carrier
      will mark it delivered." Then the photo prompt: "Send a photo of the signed LR."
  - DELAY/BREAKDOWN: set `pending = { kind: 'AWAIT_PROBLEM_TEXT', tripId, problemKind, until: now+15m }` and reply
    "What happened? Reply in one message." The next TEXT calls `problem(ctx, tripId, { kind, description: text.slice(0, 500) })`.
    A pending prompt that expires gets the description `Reported on WhatsApp` the next time that driver's session is
    touched (the earliest inbound after `until`); no timers.
  - An unknown number (no active driver with a matching `normalisePhone(Driver.phone)`): reply
    "This number isn't registered with a carrier on DigitRell." At most once per 24 h per `phoneHash`, sent directly
    (no driver id), outcome `UNKNOWN_NUMBER`. Nothing else.
  - Every inbound from a known driver sets `lastInboundAt = now`.
  - A driver with no open trips: "You have no open trips right now."
  - Replies never include the shipper's name beyond what the driver app shows (pickup and drop place names and
    contacts are fine; no budget, rate, freight or other drivers).
- [ ] **Step 1: Write the failing tests** (an assigned trip whose driver phone is known; the mock records replies):
  - `unknown number gets one generic reply and no trip data`: twice from `919999900001` → one outbound text in the
    mock; its text has no `SH-`; the event outcome is `UNKNOWN_NUMBER`.
  - `phone formats match`: the driver stored as `9876543210`; `waId` `919876543210` → recognised (outcome is not
    UNKNOWN_NUMBER).
  - `accept acknowledges once`: button `Accept` → audit `DRIVER_ACKNOWLEDGED` with `data.channel='WHATSAPP'`; the
    carrier notice `DRIVER_ACKNOWLEDGED` exists; a second Accept → no second notice.
  - `reject alerts carrier only`: `Reject` → a carrier notice of kind `DRIVER_DECLINED`; the trip status is unchanged;
    no `TripException` rows; the shipper's `/notifications` has nothing new for this trip; the trip is still
    assigned to the same driver.
  - `steps in order`: Reached pickup → Loaded → Reached drop. Each produces the same trip events and status as
    `driver.updates.api.spec.ts` expects for the app; each reply's buttons are as listed above.
  - `step out of order refused`: Reached drop before Loaded → 409 text relayed; trip unchanged; outcome `WRONG_STATE`.
  - `other driver's trip refused`: driver B sends `Loaded SH-<A's trip>` → "You're no longer on SH-…" (or the 404
    copy); trip unchanged; outcome `NOT_ON_TRIP`.
  - `swapped off then taps old button`: swap the driver (on-road swap helper) → the old driver's `Loaded` is refused.
  - `two trips: asks which, then acts on the picked one`: two assigned trips → `Reached pickup` → a list message
    with both numbers; pick the second → the step lands on the second only.
  - `delay with reason`: `Delay` then the text `Traffic at toll` → a `TripException` kind `DELAY` with that
    description (the trip must be in transit: run after `Loaded`).
  - `concurrent duplicate Loaded`: the same `whatsappMessageId` twice in parallel → one LOADED event.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; rerun the baseline set.
- [ ] **Step 5:** Sam reviews (identity match, trip visibility, unknown-number replies).
- [ ] **Step 6: Commit** `Driver trip actions over WhatsApp through the existing driver services`.

### Task 7: POD and receipt photos

**Files:**
- Create: `backend/src/modules/whatsapp/media.service.ts`
- Modify: `inbound.service.ts`, `messages.ts`
- Test: `e2e/tests/whatsapp.media.api.spec.ts`

**Interfaces:**
- Consumes: `watiGetFile` (Task 1), `uploadDriverPod`, `addExpense` (Task 4), `storage` (`backend/src/lib/storage.ts`),
  `POD_FILE_TYPES` / `POD_MAX_FILE` (`documents/pod-photo.service.ts`), `EXPENSE_TYPES` (`constants/carrier.constants.ts`).
- Produces:
  - On MEDIA: resolve the trip as in Task 6.
    - `watiGetFile(whatsappMessageId ?? id)`; error → "Couldn't get that file. Send it again." (outcome
      `MEDIA_FETCH_FAILED`). `TOO_LARGE` → "That file is over 5 MB. Send a smaller photo."
    - The MIME type is checked by its magic bytes (jpeg, png, webp, pdf) and must be in `POD_FILE_TYPES` (receipts
      use the same set); otherwise "Send a photo or a PDF."
    - Save to `storage` and keep `{ fileKey, ext, mimeType }` in `pending = AWAIT_PHOTO_KIND` (15 min); then buttons
      [POD, Receipt, Other].
  - POD → `uploadDriverPod(ctx, tripId, <photo object shaped like the multer file uploadDriverPod expects, built from the stored buffer>, 'Sent on WhatsApp')`.
  - Receipt → a list message with Diesel, Toll, Food, Other (values `DIESEL|TOLL|FOOD|OTHER`) → pending
    `AWAIT_EXPENSE_AMOUNT` → the text must match `/^\s*(₹|rs\.?)?\s*\d{1,6}(\.\d{1,2})?\s*$/i` and be 1–100000 → `addExpense(ctx, tripId,
    { type, amount, note: 'Sent on WhatsApp' }, receipt)`; otherwise "Type the amount in rupees, like 850."
  - Other → "Send this in the app or to your carrier." Delete the stored file; nothing is kept.
  - A stored file not claimed within 15 min is deleted the next time that driver's session is touched.
  - Wati media URLs are never stored.
- [ ] **Step 1: Write the failing tests** (stage the media with `PUT /__mock/files/:id` using the 1×1 PNG from
  `driver.updates.api.spec.ts`):
  - `pod photo stored on the trip`: image → POD → the trip's POD exists the same way as the app's POD upload (check
    as that spec does); the carrier notice "POD uploaded".
  - `receipt becomes an expense`: image → Receipt → Toll → `850` → a `DriverExpense` type `TOLL`, amount 850, with a
    receipt, pending carrier approval.
  - `bad amount reprompts`: `eight fifty` → the reprompt copy; no expense.
  - `other is not stored`: image → Other → no new POD, expense or file under the upload dir for that key.
  - `wrong type refused`: staged `text/plain` bytes → "Send a photo or a PDF."; nothing stored.
  - `too large refused`: a staged 6 MB buffer → the over 5 MB copy.
  - `other driver cannot attach to the trip`: driver B sends `SH-<A's trip>` then a photo → refused.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5: Commit** `POD and receipt photos from WhatsApp`.

### Task 8: Transcript capture, setup doc, team, full regression

**Files:**
- Create: `e2e/tests/whatsapp.capture.ts` (capture project): replays the Task 6/7 happy path against the mock and
  renders the conversation from `/__mock/requests` plus the sent events as a chat-style HTML page, screenshotted to
  `e2e/captures/whatsapp/*.png`. The page header reads "Mock Wati: not real WhatsApp".
- Create: `docs/integrations/wati-whatsapp.md` (Leela): env vars; how to create `trip_assigned` (body with 5
  params in order, quick replies Accept and Reject) and the optional `trip_update` (one param `message`); webhook URL
  `https://<backend>/api/webhooks/wati/<WATI_WEBHOOK_TOKEN>`; events `message`, `sentMessageDELIVERED_v2`,
  `sentMessageREAD_v2`, plus the failure events from `GET /api/ext/v3/webhooks/event-types`; the sandbox checklist
  (Step 3); known limits (undocumented payload internals, no signature, English only, no delivery over WhatsApp).
- Modify: `.claude/agents/kiran.md` (owns `backend/src/modules/whatsapp`, `backend/src/lib/wati.ts`), roster and
  charter routing via the `agent-team-setup` skill in grow mode.
- [ ] **Step 1:** `npx playwright test --project=capture whatsapp` → PNGs written.
- [ ] **Step 2:** Full regression: `cd e2e && npm test` → compare with `main`; every failure is either pre-existing
  on `main` (list it) or fixed.
- [ ] **Step 3: Sandbox (user runs, real Wati):** `GET /api/platform/integrations/wati/test` against the live key;
  assign a trip to a driver whose phone is the tester's; observe the template, Accept, Reached pickup, Loaded,
  Reached drop, Delay, a POD photo; check the outbox reaches DELIVERED/READ from real webhooks; record the real
  `buttonReply` and `data` shapes and tighten `webhook.validation.ts` to them. Report what was observed, not what
  was expected.
- [ ] **Step 4: Commit** `WhatsApp setup doc, transcript capture, agent ownership`. Open the PR from
  `feature/wati-whatsapp` to `main`.
