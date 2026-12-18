# Driver chat by link: design

Status: approved in conversation, 18 Dec 2026.

## Why

Drivers have no login and will not install an app. Today the carrier enters every driver step by hand.
The carrier sends the driver a link; a chat opens in the phone browser and the driver updates the trip there.

## Goals

- The driver records reached pickup, loaded, location, reached drop, quantity delivered, problems and the POD photo.
- Updates reach the carrier and shipper at once, through the same services and checks the carrier screens use.
- No running cost: no paid messaging and no AI calls.

## Non-goals (first version)

Automatic WhatsApp or SMS sending, free typing, voice, driver expenses, background location tracking.

## What must not happen

- The driver sees prices, budgets, margins, quotes or any other trip.
- A link keeps working after the trip is finished, the driver is changed or the carrier cancels it.
- The carrier gets stuck because a driver does not use the link: every step can still be entered by the carrier.

## Approaches

1. **Link to a button chat in our web app (picked).** Free, no login, reuses the existing trip steps. The carrier
   sends the link from their own WhatsApp, and location is shared only when the driver taps.
2. **WhatsApp bot.** Most familiar for drivers, but needs a paid business account and approvals. An earlier bot was
   removed from scope. It can be added later on top of the same steps.
3. **Driver login or app.** Strongest identity, but drivers would have to sign in or install something. Ruled out by
   the requirement.

## Behaviour

**Carrier.** Once the truck and driver are assigned and the LR is issued, the load page shows "Send link to driver".
It opens WhatsApp with the message and link filled in, with "Copy link" as the alternative. The carrier can cancel
the link or make a new one; a new link ends the old one.

**Driver.** The page opens in the driver's saved language and can be switched. It shows shipment number, route,
addresses, contacts and the LR. Only the next step is offered:

1. Reached pickup
2. Loaded (asks expected arrival at the drop if none is recorded)
3. Reached drop
4. Quantity delivered: good, damaged, remarks
5. Photo of the signed LR (POD)

"Share location" is offered while on the road, "Report a problem" wherever the trip rules already allow it.

**Quantity.** The driver or the carrier can enter it. The first one saved is the record. The other then sees it as
already recorded, and the driver's chat moves on to the POD photo.

**Problem alerts** (added 18 Dec 2026). When a driver reports a breakdown, accident, delay or other problem, the
carrier's users get an alert in the app's notification bell that opens the shipment.

**Attribution.** Steps from the link are shown as "by driver" in the trip history.

**Link rules.** One link covers one trip and one driver. The token is long and random, and only its hash is stored.
The link ends when the POD is sent, the driver changes, the trip is cancelled, the carrier cancels it, or its
expiry date passes. An ended link shows a plain message to call the carrier. Requests are rate limited.

**Privacy.** A short notice explains what is recorded before the first update. Location is read only on a tap.

## Constraints

- Hosting must be public https, or phones cannot open the link or share location.
- Anyone holding the link can use it until it ends.
- Work is split by owner: schema, carrier side, driver page, tests, security review.

## Left to the builder

Expiry length, exact wording, languages in the first release, and recovery from a weak connection (a failed step
must be retryable without being recorded twice).
