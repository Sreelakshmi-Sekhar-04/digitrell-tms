# Roles and permissions

Source of truth: `backend/src/constants/permission.constants.ts`. Guards: `requirePermission(...)`, `requireShipper`, `requireCarrier`, `requireDriver`, `requireConsignee` (`backend/src/middleware/auth.middleware.ts`). The session (`/api/auth/me`) carries the user's `portal` and `permissions`, which the web app uses only to choose screens; the API checks every request.

## Requested roles mapped to existing ones

| Requested role | Role in DigitRell | Workspace |
|---|---|---|
| Super Admin | Not created (see decisions) | — |
| Shipper Admin | `LOGISTICS_HEAD` | Shipper |
| Shipper Logistics Manager | `APPROVER` | Shipper |
| Shipper Operations Executive / Planner | `BOOKING_EXECUTIVE` | Shipper |
| (kept) Accounts payable | `ACCOUNTS_PAYABLE` | Shipper |
| Carrier Admin | `OWNER` | Carrier |
| Carrier Dispatcher | `TRAFFIC_MANAGER` | Carrier |
| (kept) Carrier accounts | `ACCOUNTS` | Carrier |
| Driver | `DRIVER` (new) | Driver portal |
| Consignee | `CONSIGNEE` (new) | Consignee portal |

## Matrix

| Permission | Logistics head | Approver | Booking exec | Accounts payable | Owner | Traffic mgr | Carrier accounts | Driver | Consignee |
|---|---|---|---|---|---|---|---|---|---|
| shipment.view | ✓ | ✓ | ✓ | ✓ | own carrier | own carrier | own carrier | — | own shipments |
| shipment.create / update | ✓ | ✓ | ✓ | ✓ (unchanged) | — | — | — | — | — |
| shipment.assign_consignee | ✓ | ✓ | ✓ | — | — | — | — | — | — |
| consignee.view / create / update | ✓ | ✓ | ✓ | view only | — | — | — | — | — |
| consignee.manage_access (portal logins) | ✓ | ✓ | — | — | — | — | — | — | — |
| driver.view | ✓ | ✓ | ✓ | — | ✓ | ✓ | ✓ | — | — |
| driver.manage (fleet records) | — | — | — | — | — | ✓ | — | — | — |
| driver.manage_access (driver logins) | — | — | — | — | ✓ | ✓ | — | — | — |
| trip.assign_driver | — | — | — | — | ✓ | ✓ | — | — | — |
| trip.update_status | — | — | — | — | ✓ | ✓ | — | assigned trip only | — |
| trip.report_exception | — | — | — | — | ✓ | ✓ | — | assigned trip only | — |
| pod.upload | — | — | — | — | ✓ | ✓ | — | assigned trip only | — |
| consignee.confirm_delivery | — | — | — | — | — | — | — | — | own shipments |
| driver.view_assigned_trips / update_assigned_trip | — | — | — | — | — | — | — | ✓ | — |
| master.manage, policy.manage | ✓ | — | — | — | owner: policy | — | — | — | — |
| user.manage | ✓ | — | — | — | ✓ | — | — | — | — |
| rates.view | ✓ | ✓ | ✓ | ✓ | ✓ | — | ✓ | — | — |

Data scope on top of permissions: shipper users see their company's records; carrier users their carrier's loads, trucks and drivers; a driver only trips where they are the current driver; a consignee only shipments whose consignee is theirs, of the shipper that owns the record.

## Revocation

A deactivated user, a revoked portal login, or a deactivated driver or consignee record loses access on the next request (the session check loads the link every time) and its sessions are deleted.
