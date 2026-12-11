# Driver and consignee portals with role-based access: plan and design

Status: implemented on branch `claude/project-thread-tkkaga`. Role matrix: [RBAC.md](RBAC.md).

## 1. What already existed (Phase 1 analysis)

| Area | Existing | Reused as |
|---|---|---|
| Login | `User` in a `Company` (SHIPPER or CARRIER), bearer sessions, invite links (`/invite/:token`) | Driver and consignee logins are `User` rows in the owning company with role `DRIVER` or `CONSIGNEE` and a link to their master record; same login, sessions and invite flow |
| Roles | Shipper: `LOGISTICS_HEAD`, `APPROVER`, `ACCOUNTS_PAYABLE`, `BOOKING_EXECUTIVE`. Carrier: `OWNER`, `TRAFFIC_MANAGER`, `ACCOUNTS` (several per user). Checks were `requireShipper` / `requireCarrier` (company type) plus per-route role lists | Kept. Mapped to the requested roles and given granular permissions in one map (`backend/src/constants/permission.constants.ts`) |
| Shipment / trip | `Trip` is the shipment (`SH-…`); one truck journey per shipment ("trip" is not modelled separately) | Unchanged. Driver and consignee screens read and act on `Trip` |
| Status flow | `AWARDED → TRUCK_CONFIRMED (truck + driver) → READY_FOR_PICKUP (LR) → IN_TRANSIT (LOADED) → DELIVERED → POD_RECEIVED → INVOICED → CLOSED`, plus `ON_HOLD`, `CANCELLED`. Driver steps `REACHED_PICKUP`, `LOADED`, `LOCATION`, `REACHED_DROP` are audit events | **No new status.** Driver steps map onto the same events through the carrier's own services (`carrier/execution/on-road.service.ts`) |
| Driver | `Driver` master under a carrier (licence, UPI maker-checker), assigned with a truck on the trip (`Trip.driverId`), busy-check against overlapping live trips | Same record. Added optional email, a login link and assignment history |
| Receiver | Drop `Address` (location) and free-text `Trip.receiverContact` | New `Consignee` master for the receiving party; the drop address stays the delivery location |
| Exceptions | `TripException` (BREAKDOWN, ACCIDENT, DELAY, OTHER) while in transit; delay = notice, else `ON_HOLD` and the carrier proposes a fix | Driver reports go through the same service; extra fields record that the driver raised it, the detailed reason, the place and a photo |
| POD | Carrier uploads the signed LR photo; clean + matching LR is accepted by rule | Driver upload uses the same service with the trip's LR number |
| Notifications | In-app bell rows per user (`Notification`); no outside messaging (the WhatsApp bot was removed) | Driver and consignee get their own bell rows. **No external messaging added** (none exists in the app) |
| Audit | `AuditLog` (actor, action, data, trip) | Every new action is audited; timelines are built from it |

## 2. Conflicts found and how they are handled

1. `requireShipper` / `requireCarrier` checked only the company type, and the shipper assistant, the bell fan-out (`notifyShipper`) and the user lists took every user of a company. A consignee or driver login inside the company would have reached all of them. Fixed: guards now check the user's **portal** (derived from the role), the assistant checks the portal, and user lists and bell fan-out exclude portal roles (`INTERNAL_USER`).
2. Exceptions could be reported only in transit. A driver also needs "pickup not ready" before departure: recorded as a notice (no status change) and sent to the carrier and shipper bells.
3. "Loading started", "Loading completed" and "Acknowledge" have no status. They are timestamped audit events only, so no status is added or changed.
4. The driver's "Delivered" was already the receiver's quantities. The consignee's own receipt is now a separate `DeliveryConfirmation` and never changes the trip status.
5. Several e2e helpers still used the retired truck type `20ft SXL` (87 API tests failed on `main` for this). The shared helpers now use the seeded `32ft SXL` lane.

## 3. Data changes (migration `20261211090000_driver_consignee_portals`, additive only)

- `Consignee` (shipper master): system ID `CN-1001…`, name, contact, email, mobile, alternate, address lines, city, state, country, PIN, delivery notes, default drop address, active flag. Duplicates refused per shipper by normalised name (unique key), email or mobile.
- `Trip.consigneeId`: the shipment's receiving party. Changes are audited (`CONSIGNEE_ASSIGNED / CHANGED / REMOVED`, with reason).
- `User.driverId` (unique) and `User.consigneeId`: portal logins linked to master records.
- `Driver.email`.
- `DriverAssignment`: one row per driver on a trip (assigned by, when, acknowledged, ended and why). Back-filled for live trips.
- `DeliveryConfirmation`: the consignee's receipt (accepted / with discrepancy / rejected, received time, quantities, remarks, reason).
- `TripException.source`, `reason`, `location`, `reportedById`.
- Photos: `FileUpload` rows with `ownerType = TRIP_FILE` (driver issue photos, consignee receipt photos).

## 4. API

| Who | Endpoints |
|---|---|
| Shipper | `GET/POST /api/consignees`, `GET/PATCH /api/consignees/:id`, `POST /api/consignees/:id/access`, `DELETE /api/consignees/:id/access/:userId`, `PUT /api/trips/:id/consignee`, `POST /api/bookings` takes `consigneeId`; trip detail shows consignee, receipt and driver history |
| Carrier | `POST/DELETE /api/carrier/drivers/:id/access`; driver email on create/edit; load detail shows driver history, consignee and receipt |
| Driver | `GET /api/driver/home`, `GET /api/driver/trips?tab=current|history`, `GET /api/driver/trips/:id`, `POST /api/driver/trips/:id/steps`, `POST /api/driver/trips/:id/pod`, `POST /api/driver/trips/:id/issues`, `GET /api/driver/profile` |
| Consignee | `GET /api/consignee/home`, `GET /api/consignee/shipments?tab=incoming|history`, `GET /api/consignee/shipments/:id`, `POST …/ready`, `POST …/receipt`, `POST …/files`, `GET /api/consignee/profile` |

Every portal route checks the record: a driver works only on trips where they are the current driver of their carrier; a consignee sees only shipments whose consignee is theirs, of the shipper that owns the record. Anything else is a 404. Responses are built field by field (`driver-portal.mapper.ts`, `consignee-portal.mapper.ts`), so freight, budget, quotes, invoices, claims and internal notes never reach them.

## 5. Driver workflow

`Acknowledge (optional) → Arrived at pickup → Loading started → Loading completed → Departed (ETA) → Location updates → Arrived at delivery → Delivered (quantities) → POD photo`. Arrived at pickup needs the LR (status `READY_FOR_PICKUP`); the order is enforced. Problems can be reported at any point with an optional photo and place.

## 6. Consignee workflow

`See expected deliveries → (optional) Ready to receive → truck arrives / driver marks delivered → Confirm receipt: received in full, with shortage or damage (counts and remarks), or reject with a reason → add photos`. A discrepancy or rejection alerts the shipper and carrier; the shipper raises a claim from the shipment as before.

## 7. Open business decisions

See the PR description, section "Needs your decision".
