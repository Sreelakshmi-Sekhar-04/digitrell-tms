# Booking: method first, availability right after the route

**Why:** shippers fill the whole form and only then learn nobody runs the route. Goal: choose Contract or Broadcast first,
and see who can carry the load as soon as pickup and drop are chosen, in the web page and the chat alike.
Anti-goals: calling a carrier on the route an "available truck", swapping a carrier silently, sending anything before Confirm.

## Flow

| | Before | After |
|---|---|---|
| Web (one page, titled groups) | 1 route + date, 2 truck + cargo, 3 find a carrier, review | 1 booking method (+ contracts), 2 route (+ availability), 3 shipment details + date, 4 finalize transportation (truck, body, carriers at their rates or quote window, budget), 5 review |
| Chat (five cards) | route, shipment, vehicle, transport, review | method (+ contracts), route (+ availability), shipment, transport (vehicle + carriers), review |

- Web: group 2 appears once a method is chosen (Contract also needs a contract ticked); 3 and 4 once pickup and drop are chosen.
  Values from a draft or a repeated shipment are kept while hidden. The method can be changed until Confirm; nothing typed is lost.
- Chat: the route card no longer moves on by itself; it shows the availability and has Continue.
- Method is never chosen for the user, nor is a contract (the old preselected "recommended" carrier is only marked).

## Terms

A **contract** is the shipper's RateCard with one carrier. "Active" = carrier in the shipper's active list, company
ACTIVE or INVITED (the existing rule), card not expired. Cards starting later are listed as "starts <date>".
Several contracts may be ticked, as today: each is offered its own contract rate, first to accept wins.

## API (read only; no schema change)

`GET /api/bookings/contracts` → `{ contracts: [{ id, carrierId, carrierName, validFrom, validTo, startsLater, expiringSoon, routeCount, truckTypes: string[], routes: [{ origin, destination, truckTypes, rateFrom }] }] }`

`GET /api/bookings/route-availability?mode&pickupAddressId&dropAddressId[&carrierIds=a,b][&pickupDate][&truckType][&bodyType][&weightTonnes]` →

```
{ ready, mode, route: {origin,destination}, date: string, dateChosen: boolean,
  carriers: [{ id, name, selected, onContract, onLane,
     trucks: [{ truckType, capacity: string|null, rate: number|null, transitDays: number|null,
                fleet: 'FREE'|'NONE_FREE'|'NO_TRUCK'|'UNKNOWN', freeCount: number|null, matches: boolean }],
     fleet: best of the matching trucks }],
  otherContracts: same shape (CONTRACT only: contracts covering the route that were not ticked),
  uncovered: [{ id, name, reason }]  (CONTRACT: ticked contracts that do not cover the route / truck / date),
  summary: { carriers, withMatchingTruck, withFreeTruck, freeTrucks, unknownFleet },
  message: string|null,           // "No matching truck availability found for this route." when nobody can be asked
  otherMode: { mode, carriers },  // how many the other method would reach
  alternatives: [{ origin, destination, carriers, truckTypes }],  // own contracts/lanes sharing one end, at most 4
  notes: string[] }               // limits that apply, e.g. body type is not recorded on trucks
```

Chat: `GET /api/assistant/guide/booking-contracts` and `GET /api/assistant/guide/route-availability` take the form's labels
(pickup, drop, weight + weightUnit), resolve them in the company's own addresses and call the same services.

## How availability is worked out (backend only)

1. **Runs the route**: CONTRACT = valid rate card line for the city pair on the day; BROADCAST = those plus carriers linked
   to the shipper's active lane. Same functions and rules as booking (`sourcing.service`), for every truck type at once.
2. **Has the truck type**: active trucks of that type in the carrier's fleet (and, once weight is known, big enough).
3. **Free truck for the date**: of those, not on an unfinished trip (`BUSY`, the assignment rule, trips of every shipper) and every
   required paper valid on the pickup day. A busy truck is never counted, even for a later date: its return is not certain.
4. A carrier with no trucks recorded is `UNKNOWN` ("fleet not recorded, the carrier confirms the truck"), never "available".

Truck type, date, weight narrow the fleet part; they never remove a carrier from the route list, they only mark `matches`.
Body type is not recorded on trucks, so it cannot be checked: said in `notes`. Free trucks are not reserved: the carrier assigns
the truck after accepting. Booking is therefore not blocked when none is free; preview returns the fresh availability of the carriers being asked, and the review shows it. Eligibility and
rates are re-read on preview and create as today.

## Privacy

A shipper sees only, per truck type, a state and a free count for carriers in its own active list on this route. Never plates, drivers, total fleet
size, why a truck is not free, or other shippers' trips, rates or quotes.

## Approaches

- **Chosen:** one availability service beside `sourcing.service`, used by web and chat.
- Extending lane-info: it needs a truck type and is used by other callers; kept for rates at step 4.
- Working it out in the browser from master data: breaks the rule that the backend decides, and leaks fleet data.
