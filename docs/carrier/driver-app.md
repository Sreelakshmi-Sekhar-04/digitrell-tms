# Driver app: API contract

Backend and driver screens are built (not yet pushed). A driver chat page exists, but it is a guided list of notices and tap choices over the driver API; the AI assistant for drivers is not built. A driver signs in with a **mobile number and password** and sees and
updates **only their own assigned trips**. SMS and WhatsApp alerts are not built.

## Sign in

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

## Trips

`GET /api/driver/trips` returns `{ trips: [{ id, number, status, label, group, pickupCity, dropCity, pickupDate, reportingAt, truckNumber }] }`.
`group` is `current` (on the road, ready, on hold), `upcoming` (assigned) or `recent` (delivered in the last 7 days).
`label`: Assigned, Ready for pickup, On the road, On hold, Delivered, Done.

`GET /api/driver/trips/:id` returns `{ trip }` with exactly these fields (and nothing about money, the shipper, notes, quotes or other drivers):
`id, number, status, label, pickup, drop` (each `{ name, city, address, contactName, contactPhone, hours }`), `pickupDate` (YYYY-MM-DD), `reportingAt, pickupEta, eta`
(ISO), `material, materials[{ name, quantity, unit }], weightKg, oversized, receiverContact, truckNumber, lrNumber, ewayBillNumber`,
`steps { reachedPickup, reachedDrop }`, `allowed { reachedPickup, loaded, reachedDrop, delivered, problem, pod }` (show only the buttons that are true),
`acknowledgedAt`. Not yours, or not found: `404 "That shipment is not assigned to you."`. The driver check is repeated inside each update's own transaction (trip row locked), so a reassignment between the check and the write gives `404`, not a write.

## Updates (each audited with the driver as actor; each tells the carrier and the shipper)

| Call | Body | Notes |
|---|---|---|
| `POST /driver/trips/:id/ack` | none | once per assignment; carrier gets `DRIVER_ACKNOWLEDGED`; returns `{ ok, acknowledgedAt }` |
| `POST /driver/trips/:id/events` | `{ type: REACHED_PICKUP\|LOADED\|LOCATION\|REACHED_DROP, location?, eta? }` | `LOADED` needs `eta` (ISO) unless the trip has one; order enforced, `409 OUT_OF_ORDER / ALREADY_RECORDED / WRONG_STATE`; `LOCATION` needs `location` |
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
| `/driver/trips/:id` | See pickup and drop (call, open in maps), times, material, weight, truck, LR and e-way bill, receiver. Acknowledge, then tap only the allowed steps: reached pickup, loaded (asks the ETA), reached drop, delivered (good and damaged quantity), report a problem, upload the POD photo. A trip that is not theirs shows a not-assigned screen |
| `/driver/chat` | Notices as chat messages (Acknowledge, View) and tap choices for the allowed updates on the current trip |

Tests: `e2e/tests/driver.app.ui.spec.ts`, `driver.login.api.spec.ts`, `driver.login.ui.spec.ts` (counts not recorded here).

## Notes

- Schema: `User.driverId` (optional, unique, links to `Driver`); migration `20261218120000_driver_login`.
- Demo: Kaveri's Murugan V (`+91 98000 00108`, on the road) and Bala T (`+91 90000 10101`, assigned) sign in with `Demo@123` after `npm run seed:demo`.
- The driver's AI chat assistant (assistant actions for the driver) is a later step: the assistant mount is carrier-only and refuses drivers.
- SMS and WhatsApp alerts are not built.
