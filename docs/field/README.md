# Driver and consignee apps

Two mobile-first apps sit beside the shipper and carrier desks. They reuse the existing trips, drivers, status model,
audit log, files and notifications. No second trip, booking or driver system is created.

| App | Who | Where | Menu |
|---|---|---|---|
| Driver app | A carrier driver (`Driver` master record linked to a login) | `/driver` | Home, My trips, Trip history, Notifications, Profile |
| Consignee app | A receiver (`Consignee` master record of a shipper, login optional) | `/consignee` | Home, Incoming, Delivery history, Notifications, Profile |

Screenshots of both apps are in [screenshots](screenshots).

## Roles and permissions

The roles in the spec map onto roles that already exist. Only `DRIVER` and `CONSIGNEE` are new. There is no Super Admin,
because the app has no platform tenant: each company's admin manages its own users.

| Spec role | Role in the app | Company |
|---|---|---|
| Shipper Admin | `LOGISTICS_HEAD` | Shipper |
| Logistics Manager | `APPROVER` | Shipper |
| Operations Executive | `BOOKING_EXECUTIVE` (`ACCOUNTS_PAYABLE` gets the same desk access) | Shipper |
| Carrier Admin | `OWNER` | Carrier |
| Dispatcher | `TRAFFIC_MANAGER` | Carrier |
| Driver | `DRIVER` (new) | Carrier |
| Consignee | `CONSIGNEE` (new) | Shipper |

The source of truth is `backend/src/constants/permission.constants.ts`. The session returns the list as `user.permissions`.

| Permission | Logistics head | Approver / Booking exec / AP | Consignee | Owner | Traffic manager | Carrier accounts | Driver |
|---|---|---|---|---|---|---|---|
| shipment.view, shipment.create, shipment.update | ✓ | ✓ | | | | | |
| shipment.assign_consignee | ✓ | ✓ | | | | | |
| consignee.view, consignee.create, consignee.update | ✓ | ✓ | | | | | |
| trip.view | ✓ | ✓ | | ✓ | ✓ | ✓ | |
| trip.assign_driver, trip.update_status, driver.manage | | | | ✓ | ✓ | | |
| trip.report_exception, pod.upload | | | | ✓ | ✓ | | ✓ |
| driver.view_assigned_trips, driver.update_assigned_trip | | | | | | | ✓ |
| consignee.view_assigned_shipments, consignee.confirm_delivery | | | ✓ | | | | |
| user.manage (desk users, consignee logins) | ✓ | | | ✓ | | | |

How it is enforced:

- `requirePermission(...)` guards every new route and the main existing ones: bookings, trips, carrier loads, assignment,
  events, delivery, POD, exceptions and driver logins.
- `requireDriver` lets in only a carrier user with role DRIVER who is linked to an active driver. `requireConsignee` lets
  in only a shipper user with role CONSIGNEE whose consignee is active and has its login enabled. Both set the data scope
  (`req.driverId` / `req.consigneeId`). Every query then filters on that scope plus the company, so an id from another
  scope returns 404.
- Portal users are refused by `requireShipper`, `requireCarrier` and the assistant. They never appear in user lists,
  user edits or approver pickers, and never get amount-bearing desk notifications.
- `requireAuth` reads `isActive` on every request. Revoking a login, deactivating the driver or deactivating the
  consignee sets the user inactive and deletes their sessions, so access ends at once.

## Workflows

**Driver:** acknowledge → arrived at pickup → loading started → loading completed → departed (the existing `LOADED`
event, so the trip goes IN_TRANSIT) → location updates → arrived at delivery (`REACHED_DROP`) → delivered (the existing
`markDelivered`) → POD photo (the existing `uploadPod`).

- Steps must follow the order above. Loading started and completed are audit-only steps (`TRACK_LOADING_*`).
- Timestamps come from the audit log.
- Problem reports (breakdown, delay, accident, pickup not ready, delivery location unavailable, cargo issue, other) are
  `TripException` rows with `source = DRIVER`. Each has a description, time, location and optional photo or PDF, and
  does not change the trip status. They are kept out of the carrier-exception flow.
- Both desks see the reports. The carrier's owner or traffic manager acknowledges them.

**Consignee:** mark ready (with an optional note for the driver), then confirm receipt.

- Receipt confirmation is separate from the driver's delivery. It records the time, quantity received, shortage and
  damage (remarks required), up to 6 photos, and accept or reject (reason required). It is confirmed once only.
- Everything is audited (`CONSIGNEE_READY`, `CONSIGNEE_CONFIRMED`) and shown on the shipper's shipment page.

**Consignee master** (Master data → Consignees):

- Only the name and mobile are required. A code is generated (`CN-1001`, …).
- A duplicate name (ignoring case and punctuation), email or phone in the same company is refused with 409.
- The booking form has a searchable consignee field with inline create. Changing the consignee on a shipment needs a
  reason before delivery, is audited (`CONSIGNEE_REASSIGNED`) and notifies the old and new consignee.

**Driver assignment** reuses the carrier assignment:

- Active and compliance checks apply, and the busy rule prevents overlapping trips.
- The history is audited with the previous driver.
- The new driver gets `TRIP_ASSIGNED`, the replaced driver gets `TRIP_UNASSIGNED`, and the driver is told when the LR
  is issued.

## Database

Migration `20261211090000_driver_consignee_portals`:

- New tables `Consignee` and `ConsigneeReceipt`.
- `Driver.userId` (unique).
- `Trip.consigneeId`.
- `TripException` gains `source`, `reportedById`, `location` and `occurredAt`.
- Sequence `consignee_code_seq`.

## Seeded logins

| Login | Password | Who |
|---|---|---|
| ramesh@kaveri.test | Driver@123 | Ramesh K, Kaveri Roadlines |
| harish@northstar.test | Driver@123 | Harish B, NorthStar |
| receiving@medchal.test | Consignee@123 | Medchal DC Receiving (Sunrise Foods) |
| stores@kochipaints.test | Consignee@123 | Kochi Paint Mart (Coastal Paints) |
