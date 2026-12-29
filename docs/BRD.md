Agent-Driven TMS: Business Requirements
Nov 18, 2026 · @Someone
This document sets out the business requirements for DigitRell's light transport management system for domestic road freight. Agents do the operational work. People approve the decisions that cost money or carry risk. Everyone works through WhatsApp, SMS or email, with a web app behind it. The scope is functional only.
1. Overview
A shipper needs goods moved by truck. It sends the request on WhatsApp, by email or from its ERP. Agents ask the shipper's carriers for quotes and compare them. The shipper approves the winner with one tap.
The winning carrier moves the load with its own truck, or asks its vendors for rates. Agents compare the vendor rates, and the carrier approves one. The truck, driver and documents are then confirmed.
The driver reports progress in the driver app. At delivery, the receiver confirms by code and the driver sends a photo of the signed LR. That photo is the proof of delivery (POD).
The POD starts the money moving back up the chain. The carrier invoices the shipper and pays the vendor its balance. The shipper pays the carrier. The trip closes.
At every step that costs money or carries risk, an agent prepares the decision and a person approves it.
The chain in one line: Shipper → Carrier → Vendor (if hired) → Driver → Consignee, then POD → invoice → payments back the other way.
2. Scope
In scope
• Domestic road freight, full truck load, in India first and a US pilot
• Own, attached and hired (vendor) trucks
• Quotes from several carriers, and rates from several vendors
• Agents for booking, tendering, bid comparison, sourcing, documents, tracking, POD, billing and settlement
• Human approval for every decision above set limits
• WhatsApp, SMS and email for all external users; a web app for desk users
• Links to the customer's ERP for orders, invoices and payments
Out of scope for now
• Warehouse management (WMS)
• Part load and multi-drop trips
• Ocean, air and cross-border freight
• Route optimisation and load consolidation
• Continuous GPS hardware sold by DigitRell
3. Personas
There are two business personas, the shipper and the carrier. Either can be the paying customer. A carrier that hires a vendor truck acts as the shipper towards that vendor. Drivers and consignees take part but do not buy. Each person logs in with a user ID or email on the web, and is recognised by phone number on WhatsApp and SMS.
3.1 Shipper
The company with goods to move. Roles: booking executive, logistics head (approver), accounts payable.
Feature
Actions
Booking
Send a request by WhatsApp text, voice note, slip photo, email, portal or ERP. Confirm or correct what the agent read. Repeat a past booking.
Carrier quotes
See quotes side by side with each carrier's record. Approve, change or reject the recommended award.
Carriers
Invite carriers, approve the carrier list per lane, set budgets per lane.
Trip visibility
See status, ETA, truck and driver. Get alerts for delays and exceptions.
Documents
Receive LR, POD and invoice. Download them from the portal.
Delivery
Set the POD rule (digital, hard copy or both). Review shortage and damage claims.
Payment
Approve and pay invoices by UPI or bank transfer in India, ACH in the US.
Policies
Set approval limits and the autonomy level for its agents.
Reports
Spend against budget, on-time delivery, POD speed, carrier scorecards.
3.2 Carrier
The transport company that takes the load. Roles: owner (approver), dispatcher, LR clerk, accounts.
Feature
Actions
Quote requests
Receive requests from shippers. Approve or change the agent's quote.
Truck assignment
Assign an own or attached truck, or let the agent ask vendors. Approve the vendor award and any counter-offer.
Vendors and fleet
Add vehicles, drivers and vendors. Set vendor trust tiers. Override a compliance block, with a reason.
Documents
Approve LR, e-way bill and e-invoice data where the agent flags a gap.
Execution
Watch the trip board. Approve fixes for exceptions, such as a truck swap.
Money
Approve vendor advances above the limit, customer invoices and vendor balance releases.
Policies
Set rate cards, margin floor, advance limits per trust tier, autonomy levels.
Reports
Margin per trip and lane, vendor scorecards, POD and billing ageing.
3.3 Vendor
The truck owner hired by a carrier. Works on WhatsApp, with an optional web portal.
Feature
Actions
Rate requests
Receive loads. Quote a rate, counter, or pass.
Truck details
Choose a saved truck and driver, or send RC and licence photos.
Advances
Request an advance after loading. See its status.
Payments
See the trip rate, advance, deductions and balance. Get payment confirmations.
3.4 Driver
Uses the driver app. Signs in with phone number and password, from an invite link the carrier sends. Sees and updates only their own trips. Alerts arrive in the app bell; SMS and WhatsApp alerts are later. Details: docs/carrier/driver-app.md.
Feature
Actions
Trip
See the trip, pickup and drop details, and the LR. Acknowledge the assignment.
Status
See the expected delivery time the shipper set. Tap Reached pickup, Loaded, Reached drop, Delivered (good and damaged quantity). Only the steps allowed now are shown.
Problems
Report a delay, breakdown, accident or other problem with a short description.
POD
Upload a photo of the signed LR. It always waits for the shipper's review.
Delivery code
Resend the receiver's delivery code at drop.
Expenses
Add diesel, toll and loading bills with a receipt photo and amount. Only expenses the carrier approves count.
Earnings
See the allowance earned per trip, settlements and history.
Leave and schedule
Ask for leave, which the carrier approves. See assigned trips and leave on a month calendar.
Profile
See own details, upload a licence photo, ask to change the UPI ID (the carrier approves it).
3.5 Consignee
The receiver of the goods. Needs no login.
Feature
Actions
Arrival
Get the ETA and a one-time code.
Confirmation
Confirm the quantity received, or report shortage or damage, with photos.
3.6 Platform admin (DigitRell)
Feature
Actions
Accounts
Set up customer accounts, number series and message templates.
Support
View agent logs and help users. Cannot approve customer decisions.
Staff area
DigitRell staff have their own logins, separate from customers. There is no sign-in-as. Support is read-only, and every staff change is logged. Suspending a company ends its sessions and tells shippers with offers waiting on it. Staff never approve, award, accept or pay for a customer. Details: docs/admin/README.md.
4. Agents
Each agent has one job. It starts on a trigger, does its steps, stops at an approval gate when one applies, and hands over to the next agent. A coordinator agent keeps the trip status and moves work between agents.
Every approval request shows the recommendation, the reasons, the alternatives and three choices: Approve, Change, Reject. If nobody answers in time, the agent reminds the next approver. It never commits money because of a timeout.
4.1 Intake agent
Starts when: a shipper sends a request by WhatsApp, voice note, photo, email, portal or ERP.
1.  Reads the request and pulls out pickup, drop, date, material, weight and truck type.
2.  Matches the shipper, addresses and lane from the masters.
3.  Asks the shipper, with buttons, for anything missing or unclear.
4.  Shows the shipper a summary to confirm.
5.  Creates the booking.
Person approves: the shipper confirms the summary. The shipper's desk reviews it only when the agent is unsure.
Hands over to: tender agent.
4.2 Tender agent (shipper side)
Starts when: a booking is confirmed.
1.  Picks the carriers approved for this lane and truck type.
2.  Sends each carrier the quote request with a closing time (2 hours by default).
3.  Reminds carriers who have not replied.
4.  Closes the request at the deadline, or early once all carriers reply.
Person approves: the carrier list, the first time a lane is used.
Hands over to: quote agent at each carrier, then bid evaluation agent.
4.3 Quote agent (carrier side)
Starts when: a carrier receives a quote request.
1.  Finds the rate card price for the shipper, lane and truck type.
2.  Checks recent rates on the lane and truck availability.
3.  Prepares a quote.
4.  Sends the quote once approved, or at once if it is inside the rate-card band and the carrier allows that.
Person approves: any quote outside the rate-card band.
Hands over to: tender agent.
4.4 Bid evaluation agent
Starts when: a quote request closes. The same agent compares vendor rates for a carrier.
1.  Puts all bids on the same basis (per trip or per ton).
2.  Scores each bid on price, on-time record, POD speed and acceptance rate.
3.  Checks each bid against budget, or against the margin floor for vendors.
4.  Recommends a winner and a runner-up, with reasons.
5.  Records the award and tells the losing bidders.
Person approves: the award. It can be automatic only when the top bid is within budget and above the set score.
Hands over to: truck sourcing agent at the winning carrier.
4.5 Truck sourcing agent (carrier side)
Starts when: a carrier wins a load.
1.  Looks for a free own or attached truck on the date.
2.  If one is free, proposes it to the dispatcher.
3.  If none is free, sends a rate request to vendors on the lane, with a closing time.
4.  Collects rates. Makes at most one counter-offer, within the margin floor.
5.  Collects truck and driver details from the vendors who quote.
6.  Hands the replies to the bid evaluation agent.
Person approves: the truck or vendor award, and any counter-offer.
Hands over to: compliance agent.
4.6 Compliance agent
Starts when: a truck and driver are proposed.
1.  Checks RC, insurance, permit, fitness and licence (Vahan and Sarathi in India; MC, DOT and insurance in the US).
2.  Checks the vendor's trust tier and history.
3.  Passes or blocks the assignment, with reasons.
4.  Watches document expiry and warns before it happens.
Person approves: an override of a block, by a named person with a reason.
Hands over to: documents agent.
4.7 Documents agent
Starts when: a truck is confirmed.
1.  Issues the LR number from the carrier's own series and creates the PDF with a QR code.
2.  Creates or attaches the e-way bill (India) or BOL (US).
3.  Sends the documents to the shipper, carrier, vendor and driver.
4.  Warns before an e-way bill expires and extends it when allowed.
Person approves: nothing, unless data is missing.
Hands over to: tracking agent.
4.8 Tracking agent
Starts when: documents are issued.
1.  Shows the driver the trip in the driver app, with buttons for the steps allowed now. (SMS or WhatsApp alerts: later.)
2.  Records each status the driver taps: reached pickup, loaded, reached drop.
3.  Keeps the shipper’s expected delivery time, set at booking (suggested from the route’s transit days when not given). The driver or carrier never changes it; they report a new arrival time, with a reason, when late. On-time is measured against the shipper’s time.
4.  Sends ETAs and updates to the shipper and consignee.
5.  Raises an exception if a status is late or the ETA slips.
Person approves: nothing.
Hands over to: exception agent when something goes wrong; POD agent at the drop.
4.9 Exception agent
Starts when: the driver reports a problem, or the tracking agent sees a delay.
1.  Collects details and photos from the driver.
2.  Proposes a fix: wait, repair, swap truck or transship.
3.  Drafts the message to the shipper.
4.  Carries out the approved fix and updates the trip.
Person approves: the fix. A simple delay notice can go without approval.
Hands over to: tracking agent.
4.10 POD agent
Starts when: the truck reaches the drop.
1.  Sends the consignee a one-time code to confirm quantity and condition.
2.  Takes the driver's photo of the signed LR from the driver app.
3.  Checks the photo is clear and matches the LR by its QR code. (Later: today every POD goes to shipper review.)
4.  Reads quantity and damage remarks, and opens a claim if they differ.
5.  Tracks the hard copy by courier when the shipper requires it.
Person approves: claims, and any POD the agent cannot read.
Hands over to: billing and settlement agent.
4.11 Billing and settlement agent
Starts when: a vendor asks for an advance, and again when the POD is accepted.
1.  Approves vendor advances within the trust-tier limit, or sends them for approval.
2.  Checks the shipper's POD rule to decide when the trip is ready to bill.
3.  Prepares the customer invoice with LR and POD, and sends it once approved.
4.  Checks the vendor's charges against the agreed rate and the POD.
5.  Proposes the vendor balance (rate minus advance and deductions).
6.  Sends payment reminders with a pay link.
7.  Records payments and posts invoices and payments to the ERP.
8.  Closes the trip.
Person approves: invoices, advances above the limit, balance releases above the limit, and any charge mismatch.
Hands over to: coordinator, to close the trip.
4.12 Coordinator
Starts when: a booking is created, and runs until the trip closes.
1.  Keeps the trip status.
2.  Starts the right agent at each stage.
3.  Runs timers and deadlines.
4.  Sends approval requests to the right person and follows up.
5.  Keeps the log of every agent action and every human decision.
5. End-to-end flow: from order to settlement
One shipment moves through 20 steps. Steps 7 to 10 differ depending on whether the carrier uses its own truck or hires a vendor. Everything else is the same.
#
Step
Done by
Person approves
Trip status after
1
Shipper sends the request
Shipper
—
Request received
2
Request read and booking confirmed
Intake agent
Shipper confirms
Booked
3
Quote request sent to carriers
Tender agent
Carrier list (new lane only)
Quotes requested
4
Carriers quote
Quote agent
Carrier, if outside rate band
Quotes received
5
Quotes compared and award recommended
Bid evaluation agent
Shipper approves award
Awarded
6
Losing carriers told; winning carrier starts sourcing
Tender agent, coordinator
—
Sourcing truck
7
Own truck: free truck proposed. Hired: rate request sent to vendors
Truck sourcing agent
—
Sourcing truck
8
Hired only: vendors quote and name truck and driver
Vendor, truck sourcing agent
Carrier approves any counter-offer
Vendor rates received
9
Hired only: vendor rates compared and award recommended
Bid evaluation agent
Carrier approves vendor award
Vendor awarded
10
Truck confirmed (own or hired)
Dispatcher or agent
Carrier, for own truck
Truck confirmed
11
Documents checked
Compliance agent
Override only, if blocked
Cleared
12
LR and e-way bill (or BOL) issued and shared
Documents agent
—
Ready for pickup
13
Driver reports loaded
Driver, tracking agent
—
In transit
14
Hired only: vendor advance requested and paid
Vendor, billing agent
Carrier, above limit
In transit
15
Tracking, ETAs and exceptions
Tracking and exception agents
Carrier approves fixes
In transit
16
Truck reaches drop; consignee confirms by code
Tracking and POD agents
Claims, if any
Delivered
17
POD photo checked and matched to LR
POD agent
Unclear PODs only
POD received
18
Invoice sent to shipper when POD rule is met
Billing agent
Carrier approves invoice
Invoiced
19
Hired only: vendor balance released
Billing agent
Carrier, above limit
Vendor settled
20
Shipper pays; payments posted to ERP; trip closed
Shipper, billing agent
Shipper approves payment
Closed
Direct versus via vendor

Carrier's own or attached truck
Carrier hires a vendor
Truck found by
Fleet list
Rate request to vendors
Extra approvals
Truck choice
Vendor award, counter-offers, advance and balance above limits
Money flows
Shipper pays carrier
Shipper pays carrier; carrier pays vendor advance and balance
Who the driver works for
The carrier
The vendor
Margin
Freight minus trip costs
Freight minus vendor rate and costs
Trip statuses
Request received → Booked → Quotes requested → Quotes received → Awarded → Sourcing truck → (Vendor rates received → Vendor awarded) → Truck confirmed → Cleared → Ready for pickup → In transit → Delivered → POD received → Invoiced → (Vendor settled) → Closed.
A trip can also move to On hold (exception being handled) or Cancelled (with a reason) from any status before Delivered.
6. Business rules
Approvals and autonomy
• Each customer sets an autonomy level for each agent: 0 = suggest only, 1 = act after approval, 2 = act alone within limits. In the first release, awards are always at level 1, except lanes where the shipper has set lowest-rate auto-award.
• No agent awards a first trip to a new carrier or vendor on its own.
• No agent commits money above the customer's limit or budget on its own.
• A compliance block can only be overridden by a named person, with a reason.
• Money amounts are calculated by fixed rules, not by the AI.
• Every agent action and human decision is logged with who, when and why.
Bids
• Each carrier sees only its own quote. Each vendor sees only its own rate.
• Losing bidders are told automatically once the award is made.
• A request with no replies by the deadline goes back to the requester with options: extend, widen the list, or cancel.
Documents
• LR numbers come from the carrier's own series. Numbers are never reused; cancelled numbers are marked void.
• Every paper copy carries a QR code linking it to the trip.
POD and billing
• Each shipper sets a POD rule: digital accepted, hard copy required, or both.
• A trip is ready to bill only when its POD rule is met.
• The vendor balance is the agreed rate minus the advance and any deductions. It is released when the carrier's release rule is met.
• Vendor advance limits depend on the vendor's trust tier.
Visibility
• The shipper never sees the vendor's name, rate, advance or the carrier's margin, unless the carrier allows it.
• The vendor never sees the shipper's price.
• The driver sees only the route, contacts and documents for the trip, and only their own trips.
Truck and driver availability
• A trip holds its truck and driver from pickup to its due date.
• A late trip still on the road shows as busy only through today on calendars and booking, so later days can be offered.
• Assigning a truck or driver is refused while they are still on any undelivered trip.
Contract capacity
• A shipper can set a monthly shipment total per carrier, and a commitment per lane. Whichever runs out first applies.
• Booking shows "X of Y left this month" for each carrier.
• Carrier warnings come only from the shipper's own last 180 days: claims, breakdowns or delays, expired or declined offers, late pickup, late delivery and late POD. On-time is shown as a real figure, such as "80% on time (4 of 5)".
• "Suggested" is the cheapest carrier with no warnings. A carrier with warnings is suggested only if it is at least 15% cheaper.
Assistant chat
• Chat and the web app show the same data live. Chat messages are grouped by shipment and by day, and documents can be opened or downloaded in chat.
Messaging
• Every message names the trip and the shipper, because one person may work on trips for several companies.
• Each person has a saved language and channel.
• An unclear reply gets a follow-up question with buttons. The agent never guesses.
7. Decisions for the first release
Question
Decision
When must a person approve an award?
Always. Every carrier and vendor award needs a one-tap approval.
Can a lane award automatically by rule?
Yes, one exception. A shipper can set an approved lane to award the lowest bid within budget automatically. Setting that rule counts as the shipper's approval.
How many counter-offers may the truck sourcing agent make?
One, within the margin floor. Then the dispatcher decides.
How long does a quote request stay open?
2 hours by default. The requester can change it on each request.
Which ERP connector comes first?
Tally.
Is continuous tracking needed?
No. Status buttons in the driver app and a location the driver can share. (A no-app tracking link and WhatsApp buttons: later.) SIM, FASTag and GPS tracking come in v2.