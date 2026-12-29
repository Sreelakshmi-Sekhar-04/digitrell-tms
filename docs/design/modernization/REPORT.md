# UI modernization report

Every shipper, carrier, driver, consignee and sign-in screen now uses one design system. Business rules, API contracts, database schema and role permissions are unchanged; the backend gained two optional, backward-compatible additions (section 10).

## 1. Page inventory

| Area | Pages |
|---|---|
| Access | Sign in, invite, driver sign in |
| Shipper | Home (with AI insights), Shipments, Shipment detail (one layout per stage), Book a shipment (with repeat and review), Bulk upload, Approvals, Master data (carriers, rate cards, capacity, lanes, locations, users), Reports, Activity log, Policies, My messages |
| Carrier | Home (with AI insights), Shipments, Shipment detail (offer to billing), Approvals, Carrier management (trucks, drivers, rate cards, users, company profile), Availability, Policies, Reports ("Arrives in phase 7" placeholder, already so before this work) |
| Driver app | My trips, Trip, Earnings, Expenses, Leave, Chat, Profile |
| Consignee | Confirm delivery link |
| Everywhere | AI assistant, notifications, account menu, header search |

`/ai-insights` and `/carrier/ai-insights` lead to Home, where the insights live.

## 2. Problems found in the old UI

- Two stacked bars and a wide menu used the top 66 px of every page; the main action was not in the menu.
- 20 text sizes and two display fonts; headings of 26 to 28 px pushed data down.
- Shipment numbers, amounts and lanes were cut off or wrapped, while secondary text had room.
- Every fact sat in its own bordered card; empty sections took as much room as full ones.
- Tables were cut off on phones.
- Rows did not show the next step, so records had to be opened to learn what to do.
- Going back from a shipment through the breadcrumb lost the lane and date filters.
- Long lists of places, trucks and drivers were plain dropdowns without search.
- Recording a pickup needed the detail page and a typed date and time.
- The Users tab overflowed sideways on tablets; the review step no longer showed the body type; an expired e-way bill had a green chip; `favicon.ico` was missing.

## 3. Design system and direction

See [DESIGN.md](DESIGN.md). In short: quiet, dense and exact. One accent colour (the existing teal) means "you can act here"; every other colour is a status. Inter in seven sizes, 36 px controls with a mouse and 44 px on touch, one set of components for tables, toolbars, forms, searchable pickers, drawers, dialogs, chips, banners, empty states and timelines.

## 4. Screenshots

15 key screens are in [screenshots/](screenshots). `SHOTS_DIR=… npx playwright test --project=capture redesign.capture.ts` recreates all 65.

## 5. Changed files

33 new and 201 changed application files (tests and docs not counted).

### New

| Folder | Files |
|---|---|
| `app` | favicon.ico |
| `components/bookings` | BookingSummary.tsx |
| `components/carrier` | ListTools.tsx, PhoneLink.tsx, SettingsSection.tsx, TripsToUpdate.tsx |
| `components/carrier/road` | EtaQuick.tsx, TripStepDialog.tsx |
| `components/masters` | MasterToolbar.tsx |
| `components/shell` | AuthLayout.tsx, BrandMark.tsx, PhoneNav.tsx, ShipmentSearch.tsx, Sidebar.tsx |
| `components/trips` | BulkApprove.tsx, listAction.ts |
| `components/ui` | Banner.tsx, ComboField.tsx, FactList.tsx, Icon.tsx, Menu.tsx, Pagination.tsx, Segmented.tsx, Timeline.tsx, Toolbar.tsx, useModal.ts, useTableView.ts |
| `constants` | search.constants.ts |
| `hooks` | useApprovalCount.ts, useOpenFromLink.ts, useQuickSearch.ts |
| `types` | search.types.ts |
| `utils` | list-return.utils.ts |

### Changed

| Folder | Files |
|---|---|
| `backend/src/modules/trips` | booking-templates.service.ts, trip.service.ts, trip.validation.ts |
| `app/(shipper)/approvals` | page.tsx |
| `app/(shipper)/masters` | page.tsx |
| `app/(shipper)` | page.tsx |
| `app/(shipper)/policies` | page.tsx |
| `app/(shipper)/profile/messages` | page.tsx |
| `app/(shipper)/reports/activity` | page.tsx |
| `app/(shipper)/reports` | page.tsx |
| `app/(shipper)/shipments/[id]` | page.tsx |
| `app/(shipper)/shipments/new` | page.tsx |
| `app/(shipper)/shipments` | page.tsx |
| `app/carrier/approvals` | page.tsx |
| `app/carrier/fleet/availability` | page.tsx |
| `app/carrier/fleet` | page.tsx |
| `app/carrier` | page.tsx |
| `app/carrier/policies` | page.tsx |
| `app/carrier/shipments/[id]` | page.tsx |
| `app/carrier/shipments` | page.tsx |
| `app/deliver/[token]` | page.tsx |
| `app/driver/(app)/earnings` | page.tsx |
| `app/driver/(app)` | layout.tsx |
| `app/driver/login` | page.tsx |
| `app` | globals.css, layout.tsx, not-found.tsx |
| `app/invite/[token]` | page.tsx |
| `app/login` | page.tsx |
| `components/assistant` | AssistantPopup.tsx |
| `components/bookings` | BookingConfirmCard.tsx, BookingFormCard.tsx, BookingGroup.tsx, EwayFields.tsx, HsnInput.tsx, LoadSection.tsx, LocationParty.tsx, MaterialsField.tsx, NoFreeDays.tsx, OfferOrder.tsx, QuickPicks.tsx, RecentBookings.tsx, RouteSection.tsx, TruckSuggestions.tsx, UsualPicks.tsx |
| `components/bulk` | BulkUpload.tsx |
| `components/carrier` | ApprovalCard.tsx, AvailabilityGrid.tsx, BillingPanels.tsx, CarrierHomeCards.tsx, CarrierUsersTab.tsx, DriverAllowanceBox.tsx, DriverDrawer.tsx, DriverLeaveBox.tsx, DriverRequests.tsx, DriversTab.tsx, LrSeriesCard.tsx, ProfileTab.tsx, RateCardsTab.tsx, ReasonsCard.tsx, TruckDrawer.tsx, TrucksTab.tsx |
| `components/carrier/docs` | PapersUpload.tsx |
| `components/carrier/eway` | EwayBillsCard.tsx, EwayDialogs.tsx, EwayGenerateDrawer.tsx |
| `components/carrier/execution` | AssignForm.tsx, AssignedPanel.tsx, DriverAdvanceCard.tsx, LrEwayBlock.tsx, NoSeries.tsx, ReadyExtras.tsx |
| `components/carrier/load` | CounterOfferForm.tsx, InfoPanel.tsx, Kpi.tsx, LoadActivityCard.tsx, LoadDetailsCard.tsx, LoadDocumentsCard.tsx, LoadStepper.tsx, OfferPanel.tsx, QuoteForm.tsx, StatusPanel.tsx |
| `components/carrier/road` | ClaimsList.tsx, DelayReasonFields.tsx, DeliveredPanel.tsx, DeliveryAtDrop.tsx, DeliveryCodeField.tsx, HoldPanel.tsx, LocationField.tsx, PhotoPicker.tsx, ProblemForm.tsx, RoadFacts.tsx, RoadPanel.tsx |
| `components/dashboard` | AiInsightParts.tsx, AiInsightsPage.tsx, AiInsightsPanel.tsx, AiInsightsRail.tsx, DecisionShell.tsx, DecisionsCard.tsx, ExceptionsCard.tsx, Glyph.tsx, HomeDecisions.tsx, HomeKpis.tsx, HomeParts.tsx, RecentActivityCard.tsx, SetupSteps.tsx, Stat.tsx |
| `components/driver` | DriverBottomNav.tsx, DriverChat.tsx, DriverParts.tsx, DriverPopup.tsx, EarningsView.tsx, ExpenseForm.tsx, ExpenseList.tsx, HistoryView.tsx, LeaveView.tsx, ProfileView.tsx, SettlementsView.tsx, TripDetail.tsx, TripList.tsx, TripMoney.tsx, TripPanel.tsx, TripSteps.tsx |
| `components/insights` | AllInsights.tsx, CarrierSections.tsx, InsightCharts.tsx, InsightDrawer.tsx, InsightFeedParts.tsx, IntelligenceParts.tsx, ShipperSections.tsx, carrierActions.tsx, insightActionKit.tsx, shipperActions.tsx |
| `components/masters` | AddressesTab.tsx, CapacityTab.tsx, CarriersTab.tsx, LanesTab.tsx, LocationDrawer.tsx, RateCardsTab.tsx, RateCardsTable.tsx, RateLinesEditor.tsx, Table.tsx, UserFormFields.tsx, UserInviteReady.tsx, UsersTab.tsx |
| `components/shell` | AccountMenu.tsx, AppShell.tsx, DriverShell.tsx, NavIcon.tsx |
| `components/trips` | NoCarrierPanel.tsx, NotificationBell.tsx, OfferList.tsx, OfferPanel.tsx, PartyBlock.tsx, QuoteCompare.tsx, ReasonCard.tsx, ReasonForm.tsx, TripActivityCard.tsx, TripDetailsCard.tsx, TripStepper.tsx, TripTaskPanel.tsx, TripWaitingPanels.tsx |
| `components/trips/panels` | BroadcastNow.tsx, CancelDialog.tsx, CancelledPanel.tsx, ClaimsCard.tsx, DeliveryCodeCard.tsx, DocumentsCard.tsx, EditBookingDrawer.tsx, EwayBillList.tsx, ExtendOffer.tsx, InvoicePanel.tsx, InvoiceTaxCard.tsx, InvoiceTaxDrawer.tsx, OnHoldPanel.tsx, PodAcceptedPanel.tsx, PodReviewPanel.tsx, ReadyPanel.tsx, RefusedPanel.tsx, TransitPanel.tsx |
| `components/ui` | Button.tsx, Card.tsx, Chip.tsx, Choice.tsx, Dialog.tsx, Drawer.tsx, Field.tsx, Tabs.tsx, Toast.tsx |
| `constants` | booking.constants.ts, carrier.constants.ts, nav.constants.ts |
| `lib` | auth.tsx |
| `types` | booking.types.ts, nav.types.ts |
| `utils` | assistant-guide.assign.ts, assistant-notify.ts, assistant-offer.carrier.ts, booking.utils.ts, carrier.utils.ts |
| `(frontend root)` | tailwind.config.js |

## 6. Workflow improvements

- Header search lists matching shipments while typing and opens one directly (Ctrl K). Carriers can also search trucks by number and drivers by mobile.
- Shipment rows show the next step and its button. The row menu has "Repeat this shipment".
- "Select all" and one confirmation approve several items. Each item is still approved by the same server call with the same limits. Invoices with a failed check are left out of "Select all" and show the failed check in the dialog.
- Booking: choosing the pickup opens the delivery list; a route used before fills its last reporting time; a known material fills empty quantity, unit and weight; when only one contracted carrier is eligible it is ticked, with the reason shown. All of it stays editable and appears in the review step.
- Carrier Home and Shipments have "Update trip" for Reached pickup, Loaded and Reached drop, with one-tap arrival times.
- The breadcrumb returns to the list with its tab, search, filters, sorting and page.
- Searchable pickers replace long dropdowns.

## 7. Clicks before and after

Measured by the same Playwright script on both versions, from a signed-in Home to the finished task. A dropdown choice counts as 2 clicks and a typed field as 1.

Clicks / typed fields / page loads:

| Workflow | Before | After |
|---|---|---|
| Shipper: open a shipment by number (header search) | 2 / 1 / 2 + 1 key | **2 / 1 / 1** |
| Shipper: repeat an older shipment to a filled booking form | 2 / 0 / 1 | 2 / 0 / 1 |
| Shipper: book a Contract shipment from an empty form | 16 / 3 / 2 | **15 / 3 / 2** |
| Shipper: same booking using the "Your usual" route and goods pills (needs history) | 8 / 0 / 2 | **7 / 0 / 2** |
| Shipper: approve 3 waiting approvals | 3 / 0 / 0 | 3 / 0 / 0 |
| Shipper: award the best quote of a Broadcast shipment | 3 / 0 / 1 | 3 / 0 / 1 |
| Shipper: review and accept a POD that needs review | 2 / 0 / 1 | 2 / 0 / 1 |
| Shipper: open a carrier's rate card for edit | 3 / 0 / 1 | 3 / 0 / 1 |
| Shipper: open a record from a filtered list and return to it | 2 / 0 / 2 | 2 / 0 / 2 (now keeps the filters) |
| Carrier: accept a quote request | 2 / 0 / 1 | 2 / 0 / 1 |
| Carrier: assign truck and driver to a won shipment | 2 / 0 / 1 | 2 / 0 / 1 |
| Carrier: mark Reached pickup then Loaded with ETA | 5 / 1 / 2 | **4 / 0 / 0** |
| Carrier: open a truck for edit | 2 / 0 / 1 | 2 / 0 / 1 |

Four of the 13 routes got shorter. Nine did not: they already took two or three clicks. Booking from an empty form is still the longest task, because every required field stays required; repeating a shipment or using a usual route is the short way.

## 8. Playwright results

| Run | Passed | Failed | Skipped |
|---|---|---|---|
| Original code, before any change | 729 | 121 | 18 |
| Redesigned code | 856 | 13 | 18 |

- The 121 original failures were mostly tests left behind by earlier changes (the 21 December chat redesign, e-way bills, new wording). They were updated to the current behaviour. No test was skipped or deleted to get there; the 18 skipped were already skipped.
- 19 new tests cover bulk approval, search, sorting, list return, booking defaults and trip updates.
- The redesigned figures come from the last full run (855 passed, 14 failed) plus one chat scrolling fix made after it. That fix was confirmed by re-running all chat suites, not by another full run.
- Accessibility (axe, WCAG 2 A and AA rules) at 1440 and 390 px, and sideways scrolling at 1440, 1024, 768 and 390 px: no findings on 30 shipper, carrier and sign-in pages after fixes. Driver app pages, open drawers and dialogs were not part of that sweep.

## 9. Not preserved or not tested

- **Failing tests that need a product decision.** All 13 are about booking through the AI chat; 11 of them also failed on the original code.
  - Eleven protect steps of the older chat booking (truck cards, Back, step validations) that the 21 December chat redesign removed, before this work.
  - One: after a person unticks a carrier, a later date change ticks a newly eligible carrier by itself.
  - One: a route change drops a carrier from the chat card without naming it.
- **Deliberate small changes.** On Approvals the button "Change" is now "Open". Enter in the carrier header search opens the filtered Shipments list; before, it went to carrier Home. The "+ New location" buttons moved into the picker's list.
- **Not tested.** Real integrations: tracking, e-way bill and the AI model ran against the project's own stand-ins. Real phones: phone and tablet sizes were emulated in Chrome. Firefox and Safari were not run.
- **Open follow-ups.** Driver search loads the company's driver list in the browser; a small search endpoint would be leaner. After a shipper changes the pickup date, the carrier's bell can still list the old quote request.

## 10. APIs, business rules and permissions

- No endpoint, field or status was removed or renamed. No migration; `schema.prisma` is untouched.
- Two additions, both optional: `GET /trips` accepts `sort` (booked, pickup, status, amount) and `dir`, because sorting must cover all pages, not the loaded one; `GET /bookings/suggestions` returns `lastTime` for a route.
- Role checks stay on the server and were not edited. A read-only security review of the diff found no permission bypass and no cross-company data; its findings on bulk approval and on lists remembered after sign-out are fixed.
- All API tests that are not skipped pass. The skipped ones include the shipper-issued LR suite, which was already switched off.
