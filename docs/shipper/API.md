# Shipper module — API reference

All endpoints are under `/api`, take and return JSON, and (except where marked) need a signed-in
**shipper** user: `Authorization: Bearer <token>` from `POST /api/auth/login`. Every record is
scoped to the user's company; another company's record answers 404.

**Errors** always look like `{ "error": { "code", "message", "fields"? } }`:

| Status | Meaning |
|---|---|
| 400 | Validation failed: `fields` holds one message per field |
| 401 | Not signed in or session ended |
| 403 | Your role or approval limit doesn't allow it |
| 404 | Not found (or not your company's) |
| 409 | Duplicate, or the record is in the wrong state for this action |
| 429 | Too many failed sign-ins for this email |

Money is in rupees (numbers). Dates are ISO 8601 (UTC); the web app shows India time.

## Sign-in and profile

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → `{ token, user }`. **Public.** 5 failures in 15 min → 429 |
| GET | `/auth/me` | Current user incl. `approvalLimit` |
| POST | `/auth/logout` | Ends the session |
| GET / POST | `/invites/:token` | **Public.** Read invite; `{ password }` sets it and signs in |
| GET / PUT | `/profile/messages` | Email updates: `{ language, quietHours, prefs }` |

## Master data and policies

| Method | Path | Who may write |
|---|---|---|
| GET, POST / PATCH `/:id` | `/addresses` | any shipper user |
| GET, GET `/:id`, POST / PATCH `/:id` | `/carriers` | logistics head. The shipper's carrier master: contact person and mobile, email, city, address, GSTIN, PAN, notes, in use. POST adds a carrier not on DigitRell as *invited*, or lists one already on DigitRell as is (`alreadyOnDigitRell`). Name and owner's mobile can be changed only while the carrier is invited and listed by this shipper alone. A carrier on an active lane can't be set *not in use* |
| GET (`?carrierId=`), GET / PUT / DELETE `/:carrierId` | `/rate-cards` | logistics head. One card per carrier: `{ validFrom, validTo, notes, lines: [{ origin, destination, truckType, rate, detentionPerDay, transitDays }] }`. PUT creates (201) or replaces (200) the card and all its lines; line errors come back as `lines.<n>.<field>`. A reference only: nothing is priced or awarded from it |
| GET, POST / PATCH `/:id` | `/lanes` | logistics head. Lane details, award rule and approved carriers (from the carrier master, in use). No budget: it is entered on each shipment (a `budget` sent here is ignored) |
| GET, POST / PATCH `/:id`, POST `/:id/invite` | `/users` | logistics head (email is required) |
| GET, PUT | `/policies` | logistics head |

## Booking, quotes and award

| Method | Path | Notes |
|---|---|---|
| GET | `/bookings/lane-info` | `pickupAddressId`, `dropAddressId`, `truckType` → `{ lane, carriers: [{ id, name, rate, transitDays }], lastBudget }` (agreed rates from current rate cards, lowest first), or `{ lane: null }` |
| POST | `/bookings/preview` | Validates; returns lane, `budget`, carriers to ask (with their agreed `rate`), close time. Creates nothing |
| POST | `/bookings` | Creates the shipment and the quote requests. `budget` (₹ per trip) is optional, but required on a lane whose award rule is *lowest within budget, automatic* |
| | *Cargo request fields* | For `POST /bookings`, `POST /bookings/preview` and `PATCH /trips/:id`. `materials`: 1–10 items `{ name, packageQty, packageUnit, dimensions? }`; names unique (ignoring case), up to 80 characters. `packageQty`: whole number 1–100000. `packageUnit`: Cartons, Boxes, Cases, Bags, Sacks, Pallets, Drums, Barrels, Bundles, Pieces, Rolls, Reels, Crates or Coils. `dimensions` (per package): `{ length, width, height, unit }`, `unit` is cm, m or ft; all four or none; each above 0, 2 decimals, at most 2000 cm / 20 m / 65 ft. `oversized` (boolean, "Oversized / dimension-sensitive cargo"): when true every material needs dimensions. Total `weight` stays required. Field errors are keyed `materials.<i>.<field>` (`name`, `packageQty`, `packageUnit`, `length`, `width`, `height`, `dimUnit`); list errors are keyed `materials`. Once a carrier is awarded, materials, weight, date and `oversized` can't be edited (cancel and rebook) |
| | *Cargo in responses* | Shipment responses add `materials: [{ name, packageQty, packageUnit, dimensions: {length,width,height,unit} or null }]` in the order given, and `oversized`. `material` stays as the names-only summary, e.g. `"Biscuits, Cooking oil"` |
| GET | `/bookings/recent` | Last 3 different shipments (for *Repeat*) |
| GET | `/trips` | `tab` (all, action, transit, delivered, closed), `q`, `laneId`, `days`, `page` → `{ trips, total, counts }` |
| GET | `/trips/:id` | Everything about one shipment: quotes with scores, recommendation, documents, claims, invoice and checks, exception, cancel/edit rules, activity |
| POST | `/trips/:id/award` | `{ quoteId }`; approval limit applies |
| POST | `/trips/:id/undo-award` | Within 10 minutes |
| POST | `/trips/:id/retender` | `{ reason }`: reject all quotes, ask the same carriers again |
| POST | `/trips/:id/extend` | `{ hours }` (1–24) |
| POST | `/trips/:id/carriers` | `{ carrierIds }`: lane carriers not asked yet |
| PATCH | `/trips/:id` | Edit shipment; returns `{ requoted }` |
| POST | `/trips/:id/cancel` | `{ reason, note? }` |

## Execution, POD, claims and billing

| Method | Path | Notes |
|---|---|---|
| POST | `/trips/:id/pod/accept` | Accept a POD that needed review |
| POST | `/trips/:id/pod/hard-copy` | Original LR received |
| POST | `/trips/:id/claims` | `{ kind: DAMAGE \| SHORTAGE, qty, unitValue, description }` |
| POST | `/trips/:id/claims/:claimId/withdraw` | While raised or disputed |
| POST | `/trips/:id/exception/approve` · `/reject` | Fix billed to the shipper; reject needs `{ reason }` |
| POST | `/trips/:id/invoice/approve` · `/query` · `/pay` | Query needs `{ reason }`; pay needs `{ mode: UPI \| BANK, reference }` |

## Approvals, dashboard, reports and activity

| Method | Path | Notes |
|---|---|---|
| GET | `/approvals` | Pending awards, payments and exception fixes, with reasons |
| POST | `/approvals/:id/approve` · `/reject` | Reject needs `{ reason }` |
| GET | `/insights/dashboard` | Home: setup state, top 3 approvals, active shipments, this month |
| GET | `/insights/ai?refresh=1` | AI-written insights (max 3) over figures computed from your trips: `{ enabled, generatedAt, periodLabel, insights[], error? }`. `enabled:false` when no API key; cached 24h, refresh limited to once per 10 min |
| POST | `/insights/ask` | Answer one of 4 fixed questions. Body `{ questionId: 'today' \| 'at-risk' \| 'over-budget' \| 'carriers' }` (400 otherwise). Returns `{ enabled, generatedAt, answer: { answer, points[], facts[{label,value}], action: { label, target } } \| null, error? }`. Figures computed by fixed rules; cached 10 min per question |
| GET | `/insights/reports?period=month\|last-month\|90d` | KPIs, by lane, carrier scorecard |
| GET | `/insights/reports/trips.csv?period=` | CSV export |
| GET | `/activity` · `/activity/export.csv` | `q`, `who` (all, people, agents), `type` (decisions, money, changes, settings), `days`, `page` |

## Integration endpoints (test and demo tools)

Header `X-Integration-Key: <INTEGRATION_KEY>`. Not used by the web app. Not available in
production (404): real carriers and drivers use `/api/carrier` and `/api/driver`.

| Method | Path | Plays the part of |
|---|---|---|
| POST | `/integration/quotes` | Carrier quote agent: `{ tripNumber, carrierId, amount \| null }` |
| POST | `/integration/trips/:number/truck` | Carrier + documents agent: truck, driver, LR, e-way bill |
| POST | `/integration/trips/:number/events` | Driver / tracking: `REACHED_PICKUP`, `LOADED` (+ `eta`), `LOCATION`, `REACHED_DROP` |
| POST | `/integration/trips/:number/delivered` | Receiver code: `{ goodQty, damagedQty, remarks? }` |
| POST | `/integration/trips/:number/pod` | Driver POD photo: `{ qrMatched, remarks?, photoUrl? }` |
| POST | `/integration/claims/:number/response` | Carrier: `{ accept, note? }` |
| POST | `/integration/trips/:number/invoice` | Carrier billing: `{ number, freight, detention?, claimDeduction?, dueDate? }` |
| POST | `/integration/trips/:number/exceptions` | Driver / exception agent: `{ kind, description, proposal? }` |
| POST | `/integration/exceptions/:id/proposal` · `/resolve` | New fix proposal; fix carried out |
| POST | `/integration/trips/:number/expire-quotes` · `/age-award` | **Test tools, non-production only** |

## Carrier capacity and record on the booking form (December 2026)

Shipper-only. None of this is returned by a carrier endpoint.

| Method | Path | Notes |
|---|---|---|
| PATCH / POST | `/carriers/:id`, `/carriers` | New field `monthlyShipmentLimit`: whole shipments per calendar month (India time) the shipper will give this carrier across all routes. `1`-`100000`; empty or `null` = no limit. Returned on the carrier view. Stored on `ShipperCarrier`. |
| GET | `/bookings/lane-info` | Each `contract.carriers[]` row now has `capacity` and `history` (below). `contract.full[]` also lists carriers at their monthly total. |

`capacity` (null when no limit applies): the headline figures `unit, period, from, to, committed, allocated, remaining, extra, full`
are the limit that runs out first, with `source` = `TOTAL` (monthly total) or `ROUTE` (lane + vehicle commitment). `monthly` and
`route` hold each limit with the same fields (or `null`). `full` is true when either is used up; the monthly total has no "allow extra".
Counting is the same for both: shipments awarded to the carrier by this shipper, not cancelled, pickup date in the period.
Award (`assertCapacityTx`) and the booking preview refuse a full carrier with the same messages.

`history`: `{ shipments, warnings: [{ code, text }] }`, worked out only from this shipper's own trips with the carrier (never other
shippers'). `shipments: 0` = new carrier ("No history with you yet"). Thresholds are constants in
`backend/src/modules/trips/carrier-history.constants.ts`:

| Code | Rule | Warns at |
|---|---|---|
| `CLAIMS` | claims (not withdrawn) in the last 90 days | 1 |
| `BREAKDOWNS` | BREAKDOWN or DELAY exceptions in the last 90 days | 2 |
| `OFFERS_MISSED` | DECLINED or EXPIRED of the last 6 offers | 3 |
| `LATE_PICKUP` | `TRACK_REACHED_PICKUP` later than `reportingAt` + 30 min, of the last 5 measurable | 2 |
| `LATE_DELIVERY` | `deliveredAt` after `promisedEta`, of the last 5 | 2 |
| `SLOW_POD` | POD more than 3 days after delivery (or still missing after 3 days), of the last 5 | 2 |

At most 3 warnings, most serious first (the order above). The assistant card uses the same record: each carrier option has
`left` ("12 of 40 left this month", or the route limit when tighter) and `note`/`warn` (the most serious warning, else
"No history with you yet"). `left` is shown on the card only; it is not sent to the AI model.

Tests: `e2e/tests/carrier-capacity-history.api.spec.ts`, `e2e/tests/booking.carrier-history.ui.spec.ts`.
