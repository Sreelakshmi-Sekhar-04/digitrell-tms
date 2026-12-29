# DigitRell platform admin

The area DigitRell's own staff use to onboard, manage and maintain shipper and carrier customers (BRD §3.6).
Owner: Neha. Reviews: Ravi (schema, middleware), Sam (access, anything staff can see of a customer).

## Rules

- Staff are not tenant users. They have their own tables (`PlatformUser`, `PlatformSession`) and their own token.
  A staff token is refused on every tenant route; a tenant token is refused on every `/api/platform` route.
- Two roles: `PLATFORM_ADMIN` (can change customer accounts) and `SUPPORT` (read-only).
- No sign-in-as / impersonation. Support gets read-only views, each one audited with a reason (stage 2).
- Nothing under `/api/platform` approves, awards, accepts, pays or decides anything for a customer, except onboarding a carrier (first login).
- Staff never set a customer's password: a reset ends the user's sessions and sends a set-password link to their own email.
- Every staff write is in `AuditLog` with `actorType = 'PLATFORM'`, the staff id as `actor`, the `companyId`, and before/after.
- LR and invoice numbers can never go down or be reused.

## What exists (stage 1)

Backend (`backend/src/modules/platform`):

| Route | Who | What |
| --- | --- | --- |
| `POST /api/platform/auth/login` | anyone | Staff sign-in. Password must be 12+ characters; 5 wrong in a row locks the account for 15 minutes (stored on the account). |
| `GET /api/platform/auth/me` | staff | The signed-in staff member. |
| `POST /api/platform/auth/logout` | staff | Ends the session. |
| `POST /api/platform/accounts/:id/suspend` | PLATFORM_ADMIN | Body `{ reason }`. Company status `SUSPENDED`; all its users' sessions end; they cannot sign in; a suspended carrier is never offered loads (offer filters allow only ACTIVE and INVITED). |
| `POST /api/platform/accounts/:id/reactivate` | PLATFORM_ADMIN | Back to the status it had before (ACTIVE or INVITED). |

Sessions: only the SHA-256 of the token is stored. A session ends 8 hours after sign-in or after 30 idle minutes.
The token travels as the `dtms_admin` cookie only (HttpOnly, SameSite=Strict, path `/api/platform`, Secure in production); it is never in the
response body and never in browser storage. CORS for `/api/platform` is credentialed for the web origins in `CORS_ORIGINS` only.

### Creating the first platform admin

In production there is no seed login. Run once, on the server:

```
cd backend && npm run platform:create-admin
```

It asks for the email, name and a password of 12+ characters (with a letter and a number; typed hidden, never logged) and
refuses an email that already exists. Further staff are added from the Staff page (stage 3). The dev seed logins below exist
for local development and tests only; `seed-staff.ts` does not create them in production unless `SEED_STAFF=1` is set.

### What a suspended company sees

- Its users cannot sign in (they get the same message as a wrong password, so a suspension is not revealed to someone guessing) and every open session ends at once.
- Invite links to the company stop working until it is reactivated.
- A suspended carrier is never offered or asked for a load. Shipments already waiting on its offer are not cancelled or
  decided: the shipper gets a bell and chat notice on each one ("<carrier> is suspended ... Please choose another carrier")
  and picks another carrier itself.
- Reactivating returns the company to the status it had before (ACTIVE or INVITED); users sign in again with their own passwords.

Frontend: `/admin/login` and the staff console at `/admin` (Accounts, People, Audit, Masters, Staff, Health, all
placeholders for now). The staff token lives under its own localStorage key (`dtms.admin.token`) and never mixes
with the tenant session or the live-update channel. `/admin` pages send a Content-Security-Policy (`next.config.js`).

Tests: `e2e/tests/admin.auth.api.spec.ts`, `e2e/tests/admin.suspend.api.spec.ts`.

## What exists (stage 2: customer accounts)

| Route | Who | What |
| --- | --- | --- |
| `GET /api/platform/companies?type=&status=&q=` | staff | Shippers and carriers with users, drivers, trucks, shipments this month, last activity, setup progress and the computed state (ONBOARDING, LIVE or SUSPENDED). `status` also takes INVITED, ACTIVE, ONBOARDING, LIVE, SUSPENDED. |
| `POST /api/platform/companies` | PLATFORM_ADMIN | Creates a SHIPPER or CARRIER (name, GSTIN, PAN, address, contact mobile) and its first admin (LOGISTICS_HEAD for a shipper, OWNER for a carrier) through the normal invite-token flow. Company shows INVITED until the admin sets a password. Duplicate GSTIN or email: 409. |
| `GET /api/platform/companies/:id` | staff | Profile, checklist, users (no passwords, tokens; phones masked), LR and invoice series, and how many shipments are waiting on the carrier (the suspend notice impact). |
| `PATCH /api/platform/companies/:id` | PLATFORM_ADMIN | Profile fields only. A `status` key is refused: status changes only by suspend or reactivate. |
| `POST /api/platform/companies/:id/resend-invite` | PLATFORM_ADMIN | New one-time link for the first admin (or `userId`) who has not joined; the old link stops working. |
| `PUT /api/platform/companies/:id/lr-series`, `/invoice-series` | PLATFORM_ADMIN | Carriers only. Prefix and next number. The next number can only go up; it must be above every number already issued; the prefix is fixed once any LR or invoice is issued. The write is conditional, so a number issued in parallel is never overtaken. |
| `POST /api/platform/companies/:id/suspend` and `/reactivate` | PLATFORM_ADMIN | Same as the stage 1 `/accounts/:id/...` routes. |

Every write is one transaction with its audit row (`actorType PLATFORM`, `companyId`, before and after): `COMPANY_CREATED`,
`COMPANY_PROFILE_UPDATED`, `INVITE_RESENT`, `LR_SERIES_SET`, `INVOICE_SERIES_SET`, `COMPANY_SUSPENDED`, `COMPANY_REACTIVATED`.

**The setup checklist is computed, never stored.** Shipper: admin invited, admin has set a password, approval policy set.
Carrier: the same two, LR series set, invoice series set, quote policy set. All done = Live; otherwise Onboarding.

**Staff invite links.** Link is `/admin/invite/<token>`. The database stores only the SHA-256 of the token (like sessions). Staff invites issued before this change hold a plain token and will not match: re-send them. A role change ends the target's staff sessions.

**Invite links.** No email sender exists yet. Outside production the create and resend responses carry the link so staff can pass it on
(the page shows and copies it). In production the link is withheld on purpose: a staff member holding it could set the customer's
password. Production onboarding needs the email sender (open item for Ravi and Meena).

Frontend: `/admin/accounts` (filters, search, chips), `/admin/accounts/new`, `/admin/accounts/[id]` (Setup, Users, Status tabs).
Guard test: `admin.accounts.api.spec.ts` scans the platform router and fails on any route that approves, awards, accepts, pays or decides.
Tests: `e2e/tests/admin.accounts.api.spec.ts`, `e2e/tests/admin.accounts.ui.spec.ts`.

## Carriers a shipper added (approval)

A shipper adding a carrier creates a carrier company with status INVITED and no login. That state is **derived, not stored**:
type CARRIER, status INVITED, no users other than drivers. The accounts list shows it as "Waiting for approval" (filter
`status=WAITING_APPROVAL`, count in `waitingApproval`); the account page shows the names of the shippers that added it.

`POST /api/platform/companies/:id/approve` (PLATFORM_ADMIN). Body: `name` and `phone` (both must be sent, so the note never vouches for a value staff did not see; `phone` may be blank), `adminName`, `adminEmail`, optional `adminPhone`,
`verificationNote` (required,
how staff verified the carrier; saved as the audit reason), and profile fields `gstin`, `pan`, `address` (an omitted one keeps the company's value; a GSTIN is required).
If another company has the same name (ignoring case) it answers 409 with `fields.duplicateName`; send `confirmDuplicateName: true` to continue (the matched ids are kept in the audit row).
`POST /api/platform/companies` warns the same way. If a match is a carrier waiting for approval, the message says to approve that one instead, and `fields.waitingCompanyId` gives its id (the form links to it).
Shipper-recorded GSTIN and PAN are in the account's `approval` for platform admins only, per shipper; a disputed value is flagged and not prefilled.
It creates the first OWNER on the **same company** through the invite flow, audited `COMPANY_APPROVED`, and returns the same
shape as create (201). The login is the owner's email plus the one-time set-password link; staff never set a password, and the
link is shown only under `PLATFORM_SHOW_INVITE_LINKS=1` outside production. 409: already has a login, suspended, not a carrier,
or a GSTIN, email or mobile clash. This is onboarding, not a customer decision: it is the one exception in the router guard test.
Tests: `e2e/tests/admin.approve.api.spec.ts`, `e2e/tests/admin.approve.ui.spec.ts`.

## Dev logins

From `backend/prisma/seed.ts` (local development and tests only):

| Email | Password | Role |
| --- | --- | --- |
| admin@digitrell.test | Platform@1234 | PLATFORM_ADMIN |
| support@digitrell.test | Platform@1234 | SUPPORT |

## Stage plan

1. **Foundation (done, in review):** staff identity and sessions, `requirePlatform`, company suspension, audit actor type and company, admin login and shell.
2. **Accounts (done, in review):** create a shipper or carrier company with its first admin (invite), suspend/reactivate from the UI,
   LR and invoice number series (never lower).
   **People (next):** people search across companies with masked personal data
   (resend invite, deactivate, unlock, set-password link), read-only support views of a company's shipments, audit log and chat
   history, each needing a reason and writing a `SUPPORT_VIEW` audit row.
3. **Maintain:** platform audit page, health page, central masters (truck and body types), staff management (invite, role, switch off).

Each stage stops for Ravi and Sam to review before the next starts.

## Stage 3: people and read-only support views (built, reviewed by Sam)

- `GET /api/platform/people?q=` (staff of either role): users and fleet drivers across companies. Phones are masked to the last four digits and match only when typed in full. Actions, platform admin only, each with a required reason and an audit row: `POST /people/:id/resend-invite | reset-link | unlock | deactivate | reactivate`. A company's last active top-role admin (logistics head, owner) cannot be deactivated. A reset link ends the person's sessions and never sets a password. Drivers are managed by their carrier (staff can only unlock).
- `GET /api/platform/support/:companyId/shipments | shipments/:tripId | audit | chats | chats/:conversationId?reason=`: GET only, a reason on every request, one `SUPPORT_VIEW` audit row each. Built from the same mappers the company's own screens use (shipper trip summary, carrier load summary, the company's Activity log); chat shows user and assistant turns only. The support service contains no write call.
- Invite and reset links are shown to staff only when `PLATFORM_SHOW_INVITE_LINKS=1` and not production. The staff cookie is Secure unless `PLATFORM_INSECURE_COOKIE=1` (not honoured in production).
- Invite acceptance flips an INVITED company to ACTIVE (`COMPANY_ACTIVATED` audit row). `Company.gstin` is unique in the database.
- Unlock clears the API's in-memory failed-sign-in counters (`clearLoginFailures` in auth.service); with more than one API instance that needs a shared store.

### Stage 3 review fixes (Sam)

- Chat view: messages go through the assistant's own `toMessageView` (no internal `[form asked...]` or `[quick:...]` tails), then any mobile number is cut to its last four digits.
- People search: email matches in full, or by the start of the part before the `@` (3+ characters). Names still match anywhere. Every search writes a `PEOPLE_SEARCH` audit row (query text and result count only; a query that looks like an email or phone is stored as `[email or phone]`).
- The last-admin guard counts only people who can sign in (a password is set). A carrier's support audit view is built from its own loads (`myTrips`), not by shipper id.
- Every `/api/platform` response carries `Cache-Control: no-store`. The error log prints the path only, so a support reason in a query string is not logged.
- **A reset link does not end the old password.** The person's sessions end and the link is sent to their own email, but the old password keeps working until they set a new one. This is intended: someone who forgot nothing is not locked out by a stray reset. If a password is thought to be stolen, deactivate the person, then reactivate after they reset.
- **Before deploying migration `20261223090000` (unique GSTIN) in any environment**, check for duplicates, case-insensitively: `SELECT upper(gstin), count(*) FROM "Company" WHERE gstin IS NOT NULL GROUP BY 1 HAVING count(*) > 1;` Fix every row it returns first, or the migration fails.

## Before going live

- Set `NODE_ENV=production` on every live host. Without it the test tools (`/api/integration`) and development defaults are open.
- Choose an email sender: production withholds invite and reset links, so nobody can join until links can be emailed.
- Keep `/admin/invite/<token>` page addresses out of web server and proxy access logs.
- If the API sits behind a proxy, set Express `trust proxy` for it. It is not set today, so all staff would share one sign-in limit.

## Stage 4: masters, audit, health, staff (built; Sam signed off 23 Dec 2026)

- **Masters** (`/admin/masters`): truck types and body types are database tables (`TruckType`, `BodyType`), not constants, so platform admins add, edit and switch them off here (`GET /masters` for both roles; `POST|PATCH|DELETE /masters/truck-types|body-types`, reason required, audited as `MASTER_*`). Records store the type NAME, so a truck type's name never changes (label does), a body type is renamed only while unused, and a type any record uses can be switched off but never deleted (409 with the count). Switch off first: deleting either kind, or renaming a body type, is refused (409) while it is still offered; this narrows the gap between the usage check and the write. A truck type cannot be named ANY (lanes use it for every truck). A truck keeps a switched-off type on edit, but no truck can be moved onto one. Nothing was moved from code into the database.
- **Audit** (`/admin/audit`, `GET /audit`, both roles): staff actions only (`actorType PLATFORM`), filter by staff, company, action and date (IST). Keys that look like tokens, passwords, links or URLs are dropped and mobile numbers are masked in each row's data.
- **Health** (`/admin/health`, `GET /health`, both roles): API and database up, latest migration, companies by status, active sessions, trips created today, unread notifications, staff sign-in lockouts in 24 h. Customer sign-in failures live in API memory and are not stored, so they are not counted. No environment values. Last seed/demo info is not shown (nothing stores it).
- **Staff** (`/admin/staff`, platform admins only): invite (link shown only under the dev opt-in, same as company invites), resend, change role, switch off, reactivate, unlock; each needs a reason and is audited (`STAFF_*`). You cannot switch yourself off, and the last working platform admin cannot be demoted or switched off. A new staff member opens `/admin/invite/<token>` and chooses their own password (12+ characters, a letter and a number); the link works once. The page sends the token in the body (`POST /api/platform/auth/invite` with `{ token, password }`), so it is not in the API's logged path. Switching someone off kills their invite; if they never joined, resend after reactivating.
- **Production limit:** there is no email sender and the invite link is withheld, so an invited staff member cannot join. `platform:create-admin` also refuses an email that has already been invited, so do not invite someone you mean to create that way.
