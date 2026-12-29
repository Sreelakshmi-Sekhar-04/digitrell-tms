# Driver app: API contract

Backend and driver screens are built (not yet pushed). A driver chat page exists, but it is a guided list of notices and tap choices over the driver API; the AI assistant for drivers is not built. A driver signs in with a **mobile number and password** and sees and
updates **only their own assigned trips**. SMS and WhatsApp alerts are not built.

## Sign in

0. Adding a driver (`POST /api/carrier/drivers`) also makes their login and one-time link, in the same transaction, and returns `201 { driver, appLogin }`:
   `appLogin` is `{ invitePath, phone }`, or `{ invitePath: null, reason }` when the mobile already belongs to another login (the driver is still saved; the reason never says whose number it is).
   The drawer then shows "Driver added" with the sign-in mobile, the link and Copy until Done. No password is generated; the driver sets it on the link. Existing drivers and seed data get no login until invited.
   An unused login holds **no mobile number** (`User.phone` is unique platform-wide): the number comes from the Driver record when the link is used, so someone else taking it first gives `409` there and the link stays unused. `GET /api/invites/:token` shows the Driver record's current number and needs an active driver.
   `PATCH /api/carrier/drivers/:id` with a changed mobile, or `isActive: false`, ends the unused or reset link and returns `appNotice: { linkStopped, stillSignsInWith }` when the carrier must be told: invite again; a driver who has a password keeps signing in with the old number until a reset link is used.
1. Owner or traffic manager: `POST /api/carrier/drivers/:id/invite` (driver must be active) returns `201 { invitePath: "/invite/<token>", phone: "+91…", hadLogin }`.
   Share the link (copy button). A second call makes a new link and ends the old one (forgotten password). Re-inviting a driver who already has a password is a **password reset**:
   the old password and open sessions keep working until the driver uses the new link, and nothing about the login changes before that (phone, name and an OFF login follow the Driver record only on accept; an OFF login's link works only while the Driver record is active). Parallel accepts of one link: exactly one wins, the other gets the usual expired/used `404`. Then every old session is deleted in the same transaction as the new password,
   `DRIVER_LOGIN_RESET` is audited (`requestedBy`, `requestedAt`) and the driver's bell gets `DRIVER_PASSWORD_RESET` "Your password was reset by <name>".
   A mobile number already used by another login is `409 "Someone already uses this mobile number."` on both first invite and re-invite.
   Screen: Carrier management > Drivers > open a driver > **Driver app** box (owner and traffic manager): login state chip, "Invite driver to the app" (link and Copy), or "Reset driver password" (confirm: signed out everywhere) when ACTIVE.
   `GET /api/carrier/drivers` rows now carry `login`: `NONE | INVITED | ACTIVE | OFF`.
2. Driver opens `/invite/<token>`: `GET /api/invites/:token` returns `{ invite: { name, phone, companyName, role: "DRIVER" } }`
   (no `email` for a driver); `POST /api/invites/:token { password }` (8+ characters, a letter and a number) returns `{ token, user }` and signs in.
3. Later: `POST /api/auth/login { phone, password }`. Any of `9876543210`, `09876543210`, `+91 98765 43210`, `919876543210` works.
   A number typed into the `email` field also works. A driver cannot sign in with an email, and a phone number signs in only a DRIVER (shipper and carrier users get the same `401`). Wrong details: `401 "Mobile number or password is incorrect."`
   Five wrong attempts lock the account for 15 minutes (`429`, one counter per account however the number is typed; the message says "this mobile number" for phone sign-in).
   An unknown or unusable account is still checked against a dummy hash, so response time does not reveal which accounts exist.
   Pages: drivers sign in at `/driver/login` (mobile number and password; shippers and carriers use `/login`, which links to it). Signed-out or expired visits to `/driver/*` and a driver's sign out go to `/driver/login`; a signed-in driver opening either login page goes to `/driver`. Invite links (`/invite/<token>`) end on `/driver`.
4. The user is `{ id, name, role: "DRIVER", roles: ["DRIVER"], companyType: "CARRIER", driverId, … }`. Send the user to `/driver` screens when `role === "DRIVER"`.
5. Access ends at once (`401` on the next call, and no sign-in) when the driver is deactivated, or the login is switched off.
   A driver whose trip is taken away gets `404` for it.

A DRIVER gets `403` on every `/api/carrier/*`, `/api/assistant/*` and shipper route. Allowed: `/api/driver/*`, `/api/notifications*`, `/api/auth/me`, `/api/auth/logout`,
`/api/vehicle-types`. Driver chat actions are not built yet (the assistant mount refuses drivers).

## Telling the driver about an assignment

- A notice needs a login (an invited driver's waits for them). On the driver's **first join** (not a password reset), `DRIVER_ASSIGNED` is made for each of their open trips (assigned to on hold, not delivered) that has none yet; it never fails the join.
- Carrier chat, after assigning (one tap, confirm card, or seen from the page): if the driver's login is not `ACTIVE`, the message says so and offers **Invite driver to the app** (owner and traffic manager). The link shows with Copy and is kept on screen only: not in the message text, the saved chat, the AI or the audit log. After a refresh the chat offers a new link.

## Trips

`GET /api/driver/trips` returns `{ trips: [{ id, number, status, label, group, pickupCity, dropCity, pickupDate, reportingAt, truckNumber }] }`.
`group` is `current` (on the road, ready, on hold), `upcoming` (assigned) or `recent` (delivered in the last 7 days).
`label`: Assigned, Ready for pickup, On the road, On hold, Delivered, Done.

`GET /api/driver/trips/:id` returns `{ trip }` with exactly these fields (and nothing about money, the shipper, notes, quotes or other drivers):
`id, number, status, label, pickup, drop` (each `{ name, city, address, contactName, contactPhone, hours }`), `pickupDate` (YYYY-MM-DD), `reportingAt, pickupEta, expectedDeliveryAt` (the shipper’s delivery time, read only), `eta` (latest arrival reported)
(ISO), `material, materials[{ name, quantity, unit }], weightKg, oversized, receiverContact, truckNumber, lrNumber, ewayBillNumber`,
`steps { reachedPickup, reachedDrop }`, `allowed { reachedPickup, loaded, reachedDrop, delivered, problem, pod }` (show only the buttons that are true),
`acknowledgedAt`. Not yours, or not found: `404 "That shipment is not assigned to you."`. The driver check is repeated inside each update's own transaction (trip row locked), so a reassignment between the check and the write gives `404`, not a write.

## Updates (each audited with the driver as actor; each tells the carrier and the shipper)

| Call | Body | Notes |
|---|---|---|
| `POST /driver/trips/:id/ack` | none | once per assignment; carrier gets `DRIVER_ACKNOWLEDGED`; returns `{ ok, acknowledgedAt }` |
| `POST /driver/trips/:id/events` | `{ type: REACHED_PICKUP\|LOADED\|LOCATION\|REACHED_DROP, location?, eta? }` | `eta` (ISO) is optional: a new arrival time, never the shipper’s delivery time; later than that needs `reason { category, note? }` (`422 REASON_REQUIRED`); order enforced, `409 OUT_OF_ORDER / ALREADY_RECORDED / WRONG_STATE`; `LOCATION` needs `location` |
| `POST /driver/trips/:id/delivered` | `{ goodQty, damagedQty, remarks? }` | needs Reached drop first |
| `POST /driver/trips/:id/problem` | `{ kind: DELAY\|BREAKDOWN\|ACCIDENT\|OTHER, description }` | description max 200, shown to the shipper (label it so); a plain delay moves the ETA only, anything else puts the trip on hold for the carrier to fix; `201` |
| `POST /driver/trips/:id/pod` | multipart `photo` (JPG, PNG, WebP or PDF, 5 MB), `remarks?` | photo required; nothing reads the photo, so the POD is recorded with `qrMatched: false` and always waits for the shipper's review (never accepted by rule) |

Errors use the usual `{ error: { code, message, fields? } }`.

## Notifications (bell: `GET /api/notifications`; drivers see only their own)

To the driver, only when they have a login, never failing the action:

| kind | title |
|---|---|
| `DRIVER_ASSIGNED` | `SH-24190 assigned: Chennai → Bengaluru, Sat 19 Dec 9:00, TN 09 AB 1234` (date only when no time is set) |
| `DRIVER_UNASSIGNED` | `You're off SH-24190` |
| `TRIP_RESCHEDULED` | `SH-24190 rescheduled: Sat 19 Dec 11:00` |
| `TRIP_CANCELLED` | `SH-24190 was cancelled` |
| `DRIVER_PASSWORD_RESET` | `Your password was reset by Vijay Kumar` (no trip) |
| `LR_ISSUED` | `SH-24190 LR issued: KRL-000123` |
| `REACHED_PICKUP` / `IN_TRANSIT` / `REACHED_DROP` | `SH-24190 reached pickup` / `loaded, on the road` / `reached drop` (carrier's updates only) |
| `ETA_UPDATED` | `SH-24190 new ETA Sat 19 Dec 9:00` (a location update that moves the ETA; a location alone says nothing) |
| `TRIP_DELAYED` / `TRIP_ON_HOLD` | `SH-24190 delay reported` / `on hold: breakdown` (body = the problem) |
| `FIX_PROPOSED` / `FIX_APPROVED` / `FIX_REJECTED` | `SH-24190 fix proposed: <label>` / `go ahead with the fix: <label>` / `wait for your transporter, the plan is changing` (neutral: nothing about who was asked to pay) |
| `TRIP_RESUMED` | `SH-24190 resumed: back on the road` (not sent on a swap to another driver: off + assigned instead) |
| `DELIVERY_DECISION` | `SH-24190 deliver to the consignee again` / return / hold (no note) |
| `DELIVERED` / `POD_UPLOADED` | `SH-24190 marked delivered` / `POD uploaded` |
| `DRIVER_EXPENSE_DECIDED`, `DRIVER_LEAVE_DECIDED`, `DRIVER_UPI_DECIDED`, `DRIVER_SETTLED` | the driver's own requests and pay |

Problem descriptions and fix labels are typed text the driver reads; the carrier's forms say to leave out amounts. Notices are sent only while the trip is still that driver's ("You're off" excepted). The chat's one-tap invite sends `{ onlyIfNotJoined: true }` to the invite route, which answers `409 ALREADY_JOINED` instead of making a password-reset link. A driver is never told of their own update (the shared services skip the notice when the call comes from the driver app), and no trip notice carries freight, extra cost, who pays, invoice or claim amounts. All of these show in the driver chat. Listing trips (`GET /driver/trips`, so opening the chat) also writes a missing `DRIVER_ASSIGNED` for each open trip, once.

To the carrier company (its owner, traffic manager, accounts; never to drivers):

| kind | title |
|---|---|
| `DRIVER_ACKNOWLEDGED` | `SH-24190 Ravi has seen the assignment` |
| `DRIVER_UPDATE` | `SH-24190 Ravi: reached pickup` / `loaded, on the road` / `reached drop` / `delivered` / `delay reported` (body = the reason) / `POD uploaded` |

The shipper gets the same notices as when the carrier records these steps (`REACHED_PICKUP`, `IN_TRANSIT`, `REACHED_DROP`, `DELIVERED`, `TRIP_DELAYED`, `TRIP_ON_HOLD`, `POD_UPLOADED`).
Driver advances are never shown to a driver.

## Screens

Phone-first, in `frontend/src/app/driver/` with `components/driver/`, `components/shell/DriverShell.tsx`, `hooks/useDriverTrip.ts` and `utils/driver.api.ts`. The shell has no carrier or shipper menu: the driver's name, the bell, sign out and two tabs.

| Page | What the driver can do |
|---|---|
| `/driver/login` | Sign in with mobile number and password |
| `/driver` (My trips) | See the current trip first, then upcoming and recent |
| `/driver/trips/:id` | See pickup and drop (call, open in maps), times, material, weight, truck, LR and e-way bill, receiver. Acknowledge, then tap only the allowed steps: reached pickup, loaded, reached drop, delivered (good and damaged quantity), report a problem, upload the POD photo. A trip that is not theirs shows a not-assigned screen |
| Trip chat (round button on every driver page; `/driver/chat` redirects to the list) | A list of chats: General, then one per trip (current, upcoming, and finished ones with messages). See "Trip chats" below |
| `/driver/leave` (Calendar + Leave) | A month calendar above the leave list (no new tab: the bottom bar already has five). Each day is Assigned (red, a trip from pickup to expected arrival, or to delivery once delivered; a trip still on the road past its due day is held through today only and marked Late), On leave (grey hatched, approved), Leave requested (dashed, pending) or Free; today is ringed. Tap a day for its trips (link to the trip) or leave reason and status. Data: `GET /api/driver/calendar?month=YYYY-MM` returns `{ month, trips[{id,number,route,from,to,delivered,late}], leaves[] }` for the signed-in driver only (`driver-calendar.service.ts`, same day rule as the carrier availability grid). Assignment is stricter: a truck or driver on an undelivered IN_TRANSIT or ON_HOLD trip cannot be assigned to another load on any date (`busyDuring(..., { strict: true })` in `fleet/occupancy.ts`; picker shows "On SH-x (late, on the road)", the chat suggestion skips them, a forced assign gets 409 "… is still on SH-x (not delivered yet)"); the grid, booking check and this calendar keep the relaxed rule |

**Trip chats.** Each row shows number, route, last message, time, unread count, status and "Needs action" (a step or an acknowledgement is waiting). A trip's chat has Back, Documents, only its own messages, its step buttons, and its own text/voice box, draft and scroll position; the list has no box. Typed words act on that trip only; naming another trip does nothing and offers to open it. In General, a typed update with more than one active trip asks which trip first. Notices land in their trip's chat and count as read when it is open. A trip handed to another driver stays readable if it has messages, with no steps. The open chat, drafts and messages survive a refresh (sessionStorage, per user, cleared on sign-out). No backend change.

Tests: `e2e/tests/driver.app.ui.spec.ts`, `driver.calendar.api.spec.ts`, `driver.login.api.spec.ts`, `driver.login.ui.spec.ts`, `driver.chats.ui.spec.ts`, `driver.chats.phone.spec.ts` (counts not recorded here).

## Notes

- Schema: `User.driverId` (optional, unique, links to `Driver`); migration `20261218120000_driver_login`.
- Demo: Kaveri's Murugan V (`+91 98000 00108`, on the road) and Bala T (`+91 90000 10101`, assigned) sign in with `Demo@123` after `npm run seed:demo`.
- The driver's AI chat assistant (assistant actions for the driver) is a later step: the assistant mount is carrier-only and refuses drivers.
- SMS and WhatsApp alerts are not built.
