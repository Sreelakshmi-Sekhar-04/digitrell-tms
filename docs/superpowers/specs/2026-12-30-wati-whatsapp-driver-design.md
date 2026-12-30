# Wati WhatsApp for drivers: design

Date: 2026-12-30. Branch `feature/wati-whatsapp`, its own PR.

## Intent

Most carrier drivers have no DigitRell app login (schema: "Drivers work on WhatsApp only"). Today they never see
assignment notices and cannot update trips themselves. This connects the TMS to Wati WhatsApp API v3 so a driver can
get the trip on WhatsApp, accept or reject it, send Reached pickup / Loaded / Reached drop, report a delay or
breakdown, and send photos. Every action updates the real trip through the services the driver app already uses.

## Goals

- A backend Wati client, configured only by `WATI_API_KEY` and `WATI_BASE_URL` (existing names, never renamed).
- An admin-only connection test (`GET /api/ext/v3/channels`).
- Outbound: an assignment notice with Accept / Reject, and a confirmation after each step.
- Inbound webhook: text, button replies, media, and delivery/read/failed statuses; deduplicated and logged.
- Driver actions over WhatsApp: accept, reject, Reached pickup, Loaded, Reached drop, delay, breakdown, photo/document.
- Playwright API tests against a mocked Wati.

## Non-goals

- Marking a trip delivered over WhatsApp. It needs the consignee's 6-digit code; it stays in the driver app or with
  the carrier.
- Advances, settlements, leave and UPI over WhatsApp.
- Any UI change, apart from the existing notices the carrier already sees.
- A separate WhatsApp trip store. Trips live only in `Trip`.
- Loading and unloading evidence photos (user decision: later). Only POD and expense receipts are accepted.

## Anti-goals (a failure even if it works)

- Any trip detail sent to, or any trip changed by, a phone number that is not the trip's assigned active driver.
- Different trip rules on WhatsApp than in the driver app (a copied state machine).
- The API key in logs, responses, the frontend or the repo.
- An action applied twice because Wati redelivered a webhook.
- Saying a WhatsApp message was delivered on the strength of an HTTP 200 or a mock.

## Constraints found

- Wati v3: `{WATI_BASE_URL}/api/ext/v3/...` with no tenant id in the path, `Authorization: Bearer <key>`. HTTP 200 can
  still carry `success:false`. 429 responses: honour `Retry-After`. No v3 rate limit is published.
- Documented endpoints used (verified on docs.wati.io):
  - `GET /api/ext/v3/channels` for the connection test.
  - `POST /api/ext/v3/messageTemplates/send` with `template_name`, `broadcast_name`, `recipients[{phone_number,
    local_message_id, custom_params[{name,value}]}]` and `channel`.
  - `POST /api/ext/v3/conversations/messages/interactive` with `target` and `type: "buttons"` and
    `button_message{body, buttons[{text}]}` (at most 3 buttons; button text 1–20 characters). Session window only.
  - `POST /api/ext/v3/conversations/messages/text` with `target` and `text`. Session window only.
  - `GET /api/ext/v3/messageTemplates?page_number&page_size` to check that the templates exist and are approved.
  - `GET /api/ext/v3/conversations/messages/file/{message_id}` (binary) to fetch incoming media.
- Webhooks: subscribed in Wati (dashboard or `POST /api/ext/v3/webhooks`). The inbound event is `message` with `id`,
  `whatsappMessageId`, `waId`, `type`, `text`, `data`, `buttonReply`, `interactiveButtonReply`, `listReply`,
  `timestamp`. Status events: `sentMessageDELIVERED_v2`, `sentMessageREAD_v2`, and the template / session failure
  events. The inner shape of `buttonReply`, `interactiveButtonReply` and `data`, and the exact failure event names, are
  **not documented**: the parser reads them defensively (see Open items).
- Wati documents **no webhook signature, secret or auth header**, no retry policy, and warns of repeat and out-of-order
  delivery.
- Business-initiated messages need an approved template. Templates are created and approved in the user's Wati
  account; code cannot do that.
- Existing driver functions (`backend/src/modules/driver/driver.service.ts`: `recordStep`, `problem`,
  `uploadDriverPod`, `acknowledge`; `driver-money` for expenses) take a `DriverCtx` that needs a login `userId`.
  `Driver.phone` is unique. `Trip.driverId` links the assigned driver.

## Approaches considered

1. **Adapter over the existing driver services (picked).** A `whatsapp` module turns each inbound message into a call
   to the same `driver.service` functions the app uses, with the driver identified by phone. Trip rules, audits and
   carrier notices are reused as they are. It needs one change: `DriverCtx` accepts a driver without a login.
2. **Call the trip services directly from the webhook.** Fewer layers, but it copies the driver app's ownership checks
   and carrier notices, and the two paths drift.
3. **Call the driver HTTP API with a service token per driver.** No changes to the services, but it mints tokens for
   drivers who never signed up and loops HTTP calls inside the backend.

Reject has no counterpart in the driver app. **Decision (user): alert only, carrier only.** The driver stays
assigned. The carrier gets an urgent notice and an audit entry on the trip, then reassigns with the existing flow.
The shipper sees nothing. No trip exception is written: `reportExceptionTx` allows only IN_TRANSIT trips, sets the trip
ON_HOLD, and exceptions are visible to the shipper. No assignment rule changes.

## Design

### Configuration (`backend/src/config/env.ts`)
- `watiApiKey`, `watiBaseUrl` from `WATI_API_KEY`, `WATI_BASE_URL`. `watiConfigured()` checks that both are set and that
  the URL is https with no path. Missing values: sending is skipped and recorded as `NOT_CONFIGURED`; the app still
  starts. In production the webhook refuses all requests while unconfigured.
- New: `WATI_WEBHOOK_TOKEN` (a long random secret, required to enable the webhook), and the template names
  `WATI_TPL_TRIP_ASSIGNED` (default `trip_assigned`) and `WATI_CHANNEL` (optional; null means the default channel).

### Wati client (`backend/src/lib/wati.ts`)
- `fetch` with an 8-second `AbortSignal.timeout`, a Bearer header, and JSON. It returns
  `{ ok, status, error, data }` and never throws to business code.
- Retries: only GETs (channels, templates, media) and only on 429 / 5xx / timeout, up to 2 times, honouring
  `Retry-After` (capped at 10 s). Sends are **never retried automatically**, because a resend could deliver the
  message twice. `local_message_id` is set to our outbox row id so that a later manual resend can be matched.
- Logs record only the method, path, status and duration. The key, phone numbers and message text are never logged
  (phone numbers are masked as `+91******1234`).

### Connection test
- `GET /api/platform/integrations/wati/test`, for platform staff only (the existing platform auth). Returns
  `{ configured, ok, httpStatus, error, channels[{id,name,phone,isDefault}] }`, with no credentials. The response
  says "connection only, not message delivery".

### Data (one migration, reviewed by Ravi)
- `WhatsAppEvent`: `id`, `waEventKey` (unique: `whatsappMessageId`, or `id` + `eventType` for status events),
  `eventType`, `direction` (IN/OUT), `driverId?`, `carrierId?`, `tripId?`, `status`
  (RECEIVED/PROCESSED/IGNORED/FAILED), `outcome` (a short code), `phoneMasked`, `createdAt`, `processedAt`. The raw
  payload is not stored (it holds message text and names). This is the dedupe key and the processing log.
- `WhatsAppOutbox`: one row per send. `kind`, `driverId`, `tripId`, `template?`, `watiMessageId?`, `state`
  (QUEUED/ACCEPTED/DELIVERED/READ/FAILED/NOT_CONFIGURED), `error?`. Delivery states move only on status webhooks:
  ACCEPTED means "Wati took it", not "delivered".
- `WhatsAppSession` (one per driver): `driverId` (unique), `lastInboundAt` (used for the 24-hour session window),
  `activeTripId?`, `pending?` (e.g. `AWAIT_PHOTO_KIND` with the stored file id, expiring after 15 minutes).

### Driver identity and safety
- `waId` is normalised to E.164 digits and matched against `Driver.phone`, normalised the same way; the driver must be
  `isActive`. No match means one generic reply ("This number isn't registered with a carrier on DigitRell"), sent at
  most once a day per number, with no trip data and nothing processed.
- Each action loads the trip with `ownTrip` (it must be `trip.carrierId == driver.carrierId` and
  `trip.driverId == driver.id`), and the existing services check the status transition. Their errors become short
  WhatsApp replies ("This trip is already loaded").
- Tenant isolation comes from the driver's `carrierId`. Shipper data the app does not already show drivers is never
  sent.
- `DriverCtx.userId` becomes optional with an `actor` label. Audit rows from WhatsApp use the actor
  `whatsapp:driver:<driverId>`, `actorType` USER, and `data.channel = 'WHATSAPP'`. `ackState` keys on the driver, not
  the user, so an acknowledgement on WhatsApp and in the app counts once.

### Outbound flow
- Assignment: `whatsapp.notifyAssigned(trip)` is called (fire-and-forget, recorded in the outbox) from the same call
  sites as `tellDriverAssigned` (`backend/src/modules/notifications/driver-notice.ts`), **not inside it**, because
  that function returns early for drivers with no app login. Every active driver with a phone gets it, login or not
  (the app notice is unchanged). Idempotence key: driver + trip + truck number, checked in `WhatsAppOutbox`. A driver
  or truck swap sends again; no backfill for trips assigned before go-live (`tellOpenTrips` does not send WhatsApp).
  It sends the approved template
  `trip_assigned` with params `trip_number`, `route`, `reporting_time`, `truck_number`, `pickup_address`, and quick
  reply buttons **Accept** and **Reject** defined on the template in Wati. It sends once per key above.
- Unassigned, cancelled and rescheduled notices: if the session is open, plain session text; otherwise an optional
  template (`trip_update`) when configured, else skipped and recorded.
- After each driver action: a session text confirmation, plus an interactive buttons message offering the next valid
  step (e.g. after Accept: **Reached pickup**, **Report problem**). WhatsApp allows at most 3 buttons.

### Inbound flow (`POST /api/webhooks/wati/:token`)
1. The token is compared in constant time with `WATI_WEBHOOK_TOKEN`; a mismatch gets 404. The route is mounted before
   auth, with its own 256 KB JSON limit and a rate limit per IP.
2. The body is validated with a Zod schema of the documented fields (unknown fields pass through to the parser). An
   invalid body is answered 200, logged as IGNORED, and not retried.
3. Insert `WhatsAppEvent` by `waEventKey`; a unique conflict means a duplicate and gets 200 with nothing done.
4. Respond 200 right away, then process (in-process async; failures are marked FAILED with an outcome code).
5. Status events update `WhatsAppOutbox.state` by `watiMessageId`; out-of-order events never move a state backward.
6. `message` events: identify the driver, then route by the button text or id (the text matched case-insensitively
   against a fixed list), or by keywords in plain text (`accept`, `reject`, `pickup`, `loaded`, `drop`, `delay`,
   `breakdown`, `help`). The active trip is the session's `activeTripId`, else the driver's only active trip. With
   more than one, they get a list message to choose. Anything unrecognised gets a help menu.

### Actions → existing services
| WhatsApp | Service |
|---|---|
| Accept | `acknowledge` |
| Reject | new `declineAssignment`: audit `DRIVER_DECLINED` on the trip, carrier urgent notice (new kind `DRIVER_DECLINED`); no status change, no exception, nothing shown to the shipper |
| Reached pickup / Loaded / Reached drop | `recordStep` with `REACHED_PICKUP` / `LOADED` / `REACHED_DROP` |
| Delay / Breakdown | `problem` with `DELAY` / `BREAKDOWN`; the driver's next text message becomes the description (pending state); with no reply in 15 minutes it records "Reported on WhatsApp" |
| Photo / document | fetch via the media endpoint, check the type (jpeg, png, webp, pdf) and size (≤ 5 MB, the `POD_MAX_FILE` limit), then ask with buttons "POD / Receipt / Other": POD → `uploadDriverPod`; Receipt → list message for the type (Diesel, Toll, Food, Other → existing `DriverExpense.type` values), then the amount as text, then the existing driver expense with the receipt; Other → "Send this in the app or to your carrier", nothing stored |

Media is stored only through `lib/storage` (private disk) and is served only by the existing authenticated routes. Wati
media URLs are never stored.

## Tests (Arun, `e2e/tests/whatsapp.api.spec.ts`)
- A mock Wati server started by the test (it records requests and can return 200 / 429 / 500 / slow responses), with
  `WATI_BASE_URL` pointed at it in the test env.
- These cover the 13 items in the brief: config validation, connection ok/fail, outbound template payload, webhook
  token rejection, duplicate event, unknown number, accept, reject (carrier notice and exception, status unchanged),
  valid and invalid step order, another driver's trip refused, photo upload stored, timeout and 429 handled, plus the
  existing driver and trip suites rerun for regression.
- Screenshots of the driver workflow: the mock records the conversation and the test renders it as an HTML transcript
  for the capture project. This is labelled as a mock, not real WhatsApp.

## Rollout (phases, each tested before the next)
1. Config, client, connection test, data tables, webhook with dedupe and log.
2. Outbound assignment template and confirmations.
3. Inbound driver actions, then media.
4. Sandbox run by the user with a real Wati number and an approved template. Results are reported as observed.

## User setup required (not code)
- Create and get approval for the template `trip_assigned` (body params as above, quick replies Accept and Reject),
  and optionally `trip_update`.
- Set `WATI_WEBHOOK_TOKEN`, and subscribe the webhook URL `https://<backend>/api/webhooks/wati/<token>` to `message`,
  `sentMessageDELIVERED_v2`, `sentMessageREAD_v2` and the failure events.
- The backend must be reachable over public HTTPS (a tunnel for the sandbox).

## Left to the builder
- File layout inside `backend/src/modules/whatsapp`, and the reply wording (short, plain English; `Driver.language`
  is noted but only English ships).
- Exact Zod shapes for `buttonReply`, `interactiveButtonReply` and `data`, settled from a real sandbox payload.
  Until then the parser reads `text`, `title`, `payload` and `id` when present.

## Open items
- Undocumented payload internals (button reply, media `data`) and the exact failure event names: confirm from the
  first sandbox events and the `GET /api/ext/v3/webhooks/event-types` response.
- Agent team: a new `whatsapp` module has no owner. Run `agent-team-setup` in grow mode and assign it (probably Kiran,
  since drivers belong to carriers).
