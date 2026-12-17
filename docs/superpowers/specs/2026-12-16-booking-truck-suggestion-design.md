# Booking: method, route, suggested trucks, matching details (approved 2026-12-16)

**Why:** after Contract, step 1 lists every carrier with a contract before the route is known. The user wants each step to
follow from the ones before it. Applies to the AI assistant and the Book a shipment page. Supersedes the step order of
[2026-12-16-booking-method-first-availability-design.md](2026-12-16-booking-method-first-availability-design.md); its
availability rules, privacy rules and API stay. No backend, rate or status change.

| Step | Asked | Shown |
|---|---|---|
| 1 Method | Contract or Broadcast | Only the two choices. No carrier or contract list |
| 2 Route | Pickup, drop | Nothing else |
| 3 Truck type | One suggested truck; optional body type | Only types available for the method and route (`suggestTrucks`), with capacity, carriers, free trucks, and "from ₹rate" for Contract |
| 4 Details | Material, packages, weight, pickup date, reporting time; Contract: tick carriers; Broadcast: quote window; optional budget, reference, delivery order, receiver, notes | Contract: only carriers with a rate for this route, truck and date. Broadcast: how many carriers are asked |
| 5 Review | Confirm, edit, cancel | As today |

Rules
- Step 3 availability is for today until a pickup date is chosen, and says so. Once the date (or weight) is chosen in step 4 it is
  checked again; when the chosen truck's state changed, step 4 says so. It informs, never blocks.
- A suggested type with none free today stays selectable and says "None free today".
- No suggestion: a clear message with Change route and Switch to the other method (only when that reaches someone).
- Carriers are ticked in step 4. None is ticked for the user; the recommended one is marked. At least one is required.
- Changing the method or route: material, packages, weight, date and other typed details stay. The truck is kept only if still
  suggested, ticks only if the carrier is still listed; otherwise they are cleared and the user is told.
- Repeat a recent shipment never picks the method; its truck is kept only if suggested for the method and route.

Known limit: step 3 looks at contracts valid today, so one that starts later is not suggested until it starts.
