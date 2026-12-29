# Demo data

A fictional shipper for demos, manual testing and screenshots. Everything in it is made up: company
and people names, `.test` email addresses, phone numbers starting `+91 90000`, truck numbers, LR,
e-way bill, invoice and payment references.

Each demo shipment lists one material with a package unit by product (Bags, Cartons or Cases). Check `backend/prisma/demo/data.ts` for whether quantities and dimensions are seeded.

## Load, reset, remove

```bash
cd backend
npm run demo:load     # adds the demo company once; running it again does nothing
npm run demo:reset    # removes it and loads it again, with dates relative to today
npm run demo:remove   # removes it
```

- Runs against the database in `backend/.env` (`DATABASE_URL`).
- Refuses to run when `NODE_ENV=production`, and nothing loads it automatically. The one exception is
  the separate e2e test database, which gets it on every test run.
- Touches only its own company, its users and its five carriers. A company with the same name but
  other users is left alone. A carrier that some other shipper now uses is kept.
- Use reset to refresh the dates: "on the road" or "waiting for quotes" shipments are only current on the
  day you load them.
- If a load stops half-way, run `npm run demo:reset`.

Code: `backend/prisma/demo/data.ts` (the dataset) and `backend/prisma/demo/index.ts` (the loader).

## Sign in

All passwords are `Demo@123`.

| Person | Email | Role |
|---|---|---|
| Lakshmi Menon | lakshmi.menon@vasudhafoods.test | Logistics head, approves up to ₹2,50,000 |
| Deepa Iyer | deepa.iyer@vasudhafoods.test | Approver, up to ₹60,000 |
| Suresh Babu | suresh.babu@vasudhafoods.test | Accounts payable, up to ₹1,50,000 |
| Arjun Reddy | arjun.reddy@vasudhafoods.test | Booking executive (books, can't approve) |
| Farhan Sheikh | farhan.sheikh@vasudhafoods.test | Invited, has not set a password yet |

## What is in it

**Vasudha Agro Foods Pvt Ltd** ships packaged foods from Chennai, Bengaluru and Mumbai.

- **Addresses:**
  - Sriperumbudur Plant
  - Whitefield DC
  - Bhiwandi Warehouse
  - Hinjewadi DC
  - Kompally DC
  - Coimbatore Depot
- **Lanes:**

  | Lane | Truck | Budget | Award rule | Carriers |
  |---|---|---|---|---|
  | Chennai → Bengaluru | 32ft MXL | ₹45,000 | ask me | 4 |
  | Mumbai → Pune | 32ft SXL | ₹16,000 | auto-award the lowest quote | 2 |
  | Chennai → Hyderabad | 32ft SXL | ₹52,000 | ask me | 3 |
  | Bengaluru → Coimbatore | 19ft | ₹21,000 | ask me | 2 |
- **Carriers, each with a track record:**
  - Thirumala Roadways
  - Godavari Freight Lines
  - Nilgiri Logistics
  - Shivam Transport Co
  - Konkan Cargo Movers
- **Policy:** payments above ₹75,000 need approval; quote window 2 hours; POD rule digital.

**31 shipments over the last 12 weeks.**

| Stage | Shipments | Scenarios |
|---|---|---|
| Closed (paid) | 16 | See the list below |
| Cancelled | 2 | One before award (order on hold); one after award (wrong drop point) |
| Invoiced | 3 | Two waiting for payment approval (one has a detention charge that fails a check); one queried for wrong freight |
| POD received | 1 | Waiting for the carrier's invoice |
| Delivered | 1 | Damaged cartons; POD needs review; claim raised, waiting for the carrier |
| On the road | 2 | One with a delay notice and a later ETA; one on time |
| On hold | 1 | Breakdown; the fix costs the shipper ₹4,500 and waits in Approvals |
| Ready for pickup | 1 | Truck and driver confirmed |
| Awarded | 1 | Waiting for the carrier's truck |
| Quotes received | 2 | One with every quote over budget (needs a decision); one still open |
| Quotes requested | 1 | Booked half an hour before the data was loaded |

The 16 closed shipments include:
- late deliveries
- a damage claim the carrier accepted and deducted from the invoice
- a shortage claim the carrier disputed
- a breakdown repaired on the road
- a detention charge
- a re-tender after every quote came in over budget
- shipments the Mumbai → Pune lane rule awarded by itself

People's actions (awards, approvals, payments) fall in office hours, India time.

**Approvals inbox:** 2 carrier awards, 2 payments and 1 exception fix waiting.

## How it is built

Shipments are not written straight into tables. The loader starts the API in-process and drives each shipment
through the same endpoints the app and the carrier stand-ins use:
- booking, quotes and award
- truck, tracking and delivery
- POD, claims and invoices
- approval and payment

Each step runs on a past date. A settable clock makes the app stamp it then, and the rows the step
wrote are moved back to that time. So statuses, scores, approvals, invoice checks and the activity log
are exactly what the app itself produces. A change to a business rule shows up in the demo data on the
next `demo:reset`.

## Dev "click-through" data: Sunrise Foods and Kaveri Roadlines

A second, richer layer for local development only (not used by the e2e suites, which start from `seed.ts`
and the Vasudha demo). Code: `backend/prisma/seed-demo.ts`. It refuses to run when `NODE_ENV=production`.

### Full reset of the dev database, in order

Stop nothing; just make sure no script holds the database open. From `backend/`:

```bash
npx prisma migrate reset --force --skip-seed   # drops and re-creates the schema from the migrations
npm run seed                                   # users, masters, base fleet, rate cards (Sunrise, Kaveri...)
npm run demo:load                              # optional: the Vasudha company
npm run seed:demo                              # fleets for all four carriers + 60 days of Sunrise trips
```

`npm run seed:demo` alone is re-run safe: it deletes its own `DEMO-` trips and leaves, then rebuilds them with dates
relative to today (India time). Run it again when the dates feel stale.

### What it contains

- **Fleets** for Kaveri (10 trucks, 10 drivers), NorthStar (6/6), Deccan (4/4) and Sai Ganesh (2/2, deliberately small).
  Truck numbers look like `TN09BX4471`, phones are fictional `+91 90000…`. Licence classes fit the trucks (19ft: LGV or higher;
  32ft: HGV or EHV). Each truck has a usual driver.
- **DEMO-only spare trucks and drivers** per carrier, so the demo trips have free trucks to use: plates `TN09DM…` (Kaveri),
  `KA01DM…` (NorthStar), `TS09DM…` (Deccan), `MH14DM…` (Sai Ganesh); driver phones `+9190000900xx`. `seed:demo` never touches
  trips that are not its own `DEMO-` trips.
- **Contract capacity** (Sunrise): monthly shipment totals Kaveri 40, NorthStar 12, Deccan 10, Sai Ganesh 8, plus a Kaveri
  Chennai → Bengaluru 32ft MXL lane commitment of 28 a month.
- **Compliance mix:** `TN09ZZ0007` has expired insurance (Blocked); a few papers and licences expire within 30 days
  (TN09BX4471, MH12QW8841, KA01NS1003, Bala T, Naveen P, Yogesh W); Selvam P and Imran Q have expired licences.
- **Driver leave:** Karthik R (now, a few days), NorthStar's Vikram H and Kaveri's Bala T next week.
- **Driver app logins:** Kaveri's Murugan V (`+91 98000 00108`, on the road now) and Bala T (`+91 90000 10101`, assigned, picks up tomorrow)
  sign in at the login page with the phone number and `Demo@123`. They see only their own trips.
- **Lanes and contract rates:** Chennai → Bengaluru 32ft MXL (Kaveri 42,500, Deccan 43,800, NorthStar 45,200, Sai 46,500),
  Pune → Hyderabad 32ft SXL (Kaveri, NorthStar, Deccan) and Chennai → Bengaluru 19ft (NorthStar 17,800, Kaveri 18,500; Sai
  has no contract line and quotes on a broadcast).
- **Trips:** about 60 over the last 56 days (paid, approved, invoiced, queried, POD, claim) and 17 over the next week
  (on hold, in transit, ready, assigned, won). All Pune → Hyderabad 32ft SXL trucks are taken on the pickup day 6 days ahead:
  booking that route and day is refused with the nearest free days.
- **Open decisions:** 3 load offers (two for Kaveri, one for NorthStar), 1 broadcast with 3 quotes to award, 1 load won and
  waiting for a truck, 2 invoices to approve, 1 invoice waiting for the owner's approval, 1 queried invoice, 1 open claim,
  1 driver advance waiting for the owner, 1 breakdown with a swap proposal waiting for the shipper.
- **Notifications** older than 2 days, and routine ones (offer accepted, POD accepted, paid...), are already read; only
  those asking for a decision stay unread.

### Sign in

| Who | Email | Password |
|---|---|---|
| Sunrise Foods, logistics head | anita@sunrisefoods.test | `Shipper@123` |
| Kaveri owner | vijay@kaveri.test | `Carrier@123` |
| Kaveri traffic manager | divya@kaveri.test | `Carrier@123` |
| Kaveri accounts | suresh@kaveri.test | `Carrier@123` |
| NorthStar owner | arjun@northstar.test | `Carrier@123` |
| Deccan owner (created by seed:demo) | ramesh@deccan.test | `Carrier@123` |
| Sai Ganesh owner (created by seed:demo) | ganesh@saiganesh.test | `Carrier@123` |
| Driver Murugan V (Kaveri) | phone `+919800000108` | `Demo@123` |
| Driver Bala T (Kaveri) | phone `+919000010101` | `Demo@123` |
| Platform admin (staff, dev only) | admin@digitrell.test | `Platform@1234` |
| Platform support, read-only (staff, dev only) | support@digitrell.test | `Platform@1234` |

Staff accounts come from `npm run seed`, not `seed:demo`, and are for development only.
