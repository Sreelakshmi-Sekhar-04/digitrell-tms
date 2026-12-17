# Click-driven AI assistant for carriers

The guided (click-first) chat built for shippers in PR #28 now also serves carrier users. It is the **same chat**
(`AssistantPopup`, `MessageBubble`, `GuideBlock`, `AssistantForm`, `ActionCard`, `useAssistantChat`,
`useAssistantGuide`): the workspace picks the menu and the steps, and the user's carrier roles pick the options.
Every change is prepared by the **same carrier action the AI already uses** (`backend/src/modules/assistant/actions/carrier/*`)
and only happens when the user presses Confirm on its card.

## 1. Carrier activities found in the app

Roles (`backend/src/constants/carrier.constants.ts`): **Owner**, **Traffic manager**, **Accounts**. There is no
separate "Dispatcher" role; the traffic manager does dispatch work (assign trucks, run trips).

| Area | Activity | Who (API rule) | Where |
|---|---|---|---|
| Home | Numbers (open requests, free trucks, unbilled, unpaid, margin), active shipments, approvals | All (approvals: owner) | `/carrier`, `GET /carrier/home` |
| Shipments | Tabs All / Needs action / In transit / Delivered and billed / Closed, search | All | `/carrier/shipments`, `GET /carrier/loads` |
| Quote requests | Accept at contract rate, pass, send a quote (broadcast) | Owner, traffic manager | `POST /carrier/loads/:id/accept|decline|quote` |
| Truck assignment | Assign or change truck and driver (papers and availability checked; owner override on the page) | Owner, traffic manager | `POST /carrier/loads/:id/assign` |
| LR | Issue, reissue, print the LR | Owner, traffic manager | `POST /carrier/loads/:id/lr` |
| On the road | Reached pickup, Loaded (ETA), location update, Reached drop, Mark delivered | Owner, traffic manager | `POST /carrier/loads/:id/events|delivered` |
| Problems | Report (breakdown, accident, delay, other), propose a fix, resume | Owner, traffic manager | `POST /carrier/loads/:id/exceptions`, `/exceptions/:id/*` |
| POD and claims | Upload signed POD (photo + LR number), accept or dispute claims | Owner, traffic manager | `POST /carrier/loads/:id/pod`, `/claims/:id/respond` |
| Billing | Send invoice (detention optional), payment reminder | Owner, accounts | `POST /carrier/loads/:id/invoice|invoice/remind` |
| Approvals | Invoices above the limit (owner), driver advances above the limit (owner, accounts) | As stated | `/carrier/approvals` |
| Driver advances | Give, cancel, reverse; trip money | Owner, traffic manager, accounts | `/carrier/loads/:id/money|advances` |
| Fleet | Trucks and drivers, papers, UPI maker-checker | View: all; edit: traffic manager | `/carrier/fleet`, `/carrier/trucks|drivers` |
| Setup | Rate cards, company profile, LR series, policies, users | Owner | `/carrier/fleet` tabs, `/carrier/policies` |
| Insights | AI insights | All | `/carrier/ai-insights` |
| Reports | Margin, billing ageing, shipper scorecard | n/a | `/carrier/reports` says "coming in phase 7" |

## 2. Integrated into the assistant (by clicks)

Main menu (`CARRIER_GUIDE_MENU`), filtered by role:

| Option | Owner | Traffic mgr | Accounts | What the chat does | Ends with |
|---|---|---|---|---|---|
| Quote requests | ✓ | ✓ | ✓ (view only) | Open offers as cards; filter chips From / To / Truck from the list itself; details with contract rate and answer-by | **Accept at ₹…** (`ACCEPT_OFFER`), **Pass** with a reason chip (`DECLINE_OFFER`) |
| Assign truck and driver | ✓ | ✓ | – | Won shipments → the load's own truck list (type match, papers, on trip) → free drivers (usual driver first); busy or blocked ones are shown but can't be picked | Card (`ASSIGN_TRUCK`) |
| Update shipment status | ✓ | ✓ | – | Ready and in-transit shipments; only the **next valid step** for the stage (same rules as the load page's Road panel) | Reached pickup, Loaded (ETA picker), Update location, Reached drop, Mark delivered (`ADD_TRIP_EVENT`, `MARK_DELIVERED`) |
| View shipments | ✓ | ✓ | ✓ | Shipments tabs with live counts, search, typed `SH-…` numbers | Shipment card with milestones and the actions its stage and the user's roles allow |
| Submit POD | ✓ | ✓ | – | Delivered shipments without a POD; attach the photo with the paperclip, enter the LR number on the copy | Card (`UPLOAD_POD`) showing whether it matches the issued LR |
| Problems and exceptions | ✓ | ✓ | ✓ (view) | Shipments on hold with the problem, its status and the fix; **Report a new problem** → on-the-road shipments | Category chips + remarks → card (`REPORT_PROBLEM`) |
| Billing and payments | ✓ | – | ✓ | To invoice, Invoiced, Paid and closed (counts); invoice lines on the shipment card | **Send invoice** (detention optional, `SEND_INVOICE`), **Send payment reminder** when overdue |
| Approvals | ✓ | – | ✓ | Items waiting for this user | **Approve invoice** (owner only, `APPROVE_CARRIER_INVOICE`) |
| Fleet availability | ✓ | ✓ | ✓ | Ready trucks and free drivers, then the lists with status | Link to Carrier management |
| Performance | ✓ | ✓ | ✓ | On track / at risk / delayed, open requests, trucks free tomorrow; to-invoice and unpaid for owner and accounts; margin for the owner | Links to Home and AI insights |
| Other | ✓ | ✓ | ✓ | The carrier's typed-question starters + text box (existing AI) | Existing AI answers |

Also on a shipment card: **Accept claim / Dispute claim** (`RESPOND_CLAIM`) for claims waiting for an answer, and
**Driver advances** (read only: paid, pending, still available and the list).

Every reply has **Open shipment details** (the existing `/carrier/shipments/:id` page) or the matching page link,
plus Back and Main menu. After a card, a `← SH-…` chip goes back to the shipment to see its new state and next step.

## 3. Not integrated, and why

| Activity | Why |
|---|---|
| Send a quote (broadcast requests) | The assistant has no quote action and its rules say it cannot quote. The card offers Pass and **Open shipment details** to quote on the page. |
| Issue / reissue / print the LR | No assistant action; LR series and print live on the page. The card's Next step says "Issue the LR" with the page link. |
| Propose a fix, resume after a problem | The AI can prepare these (typed), but a click flow (swap truck, cost, who pays, shipper approval) was not added in this change; done on the page. |
| Reject an invoice in approvals | Typed (AI) or the Approvals page; only Approve is a click. |
| Give, cancel or reverse a driver advance; advance approvals | No assistant action; maker-checker and verified-UPI rules stay on the page. The chat shows advances read only. |
| Fleet edits, papers, UPI changes | No assistant action (the assistant must not edit the fleet). |
| Rate cards, profile, LR series, policies, users | Owner setup screens, not chat tasks. |
| Manage expenses | The app has no carrier expense entry; trip cost comes from the rate card. Driver advances are the nearest and are shown read only. |
| Carrier performance report / scorecard | Reports are "coming in phase 7"; the chat shows the Home numbers instead. |
| "Available shipments" marketplace | Carriers only see requests sent to them (Quote requests); there is no open load board. |
| Photos with an exception | Reporting a problem has no attachment in the app. |

## 4. How it works

```
Carrier taps an option ─► GuideIntent (frontend/src/utils/assistant-guide.carrier.ts)
   reads: GET /carrier/loads, /carrier/loads/:id, /carrier/trucks, /carrier/drivers,
          /carrier/approvals, /carrier/home, /carrier/loads/:id/money   (existing, company-scoped)
   change: POST /api/assistant/guide/action { kind, args, said, attachmentIds?, conversationId? }
             └─ the carrier action's own prepare() (role check + same rules as the screen) → card
          POST /api/assistant/actions/:id/confirm  (existing: stale check, role check again, audit)
```

`POST /api/assistant/guide/action` (`backend/src/modules/assistant/assistant.guide-action.ts`):

- Only the signed-in company type's own actions (carrier: `CARRIER_ACTIONS`; a shipper gets 400).
- Only the action's own parameters are kept (`tool.parameters.properties`); anything else (e.g. an amount) is dropped.
- A role the action does not allow is a **403** and nothing is stored; a rule the shipment does not meet (wrong
  stage, papers, missing detail, not this carrier's shipment) is answered in the chat with the action's words.
- The tap and the reply are saved in the conversation (Past chats), with the same per-user limits as a message.

## 5. Roles and permissions

- **Menu and options:** `CARRIER_CAN` in `frontend/src/constants/assistant.constants.ts` mirrors the API's roles
  (`load.routes.ts`): answer, assign and run = owner or traffic manager; bill = owner or accounts; approve = owner
  or accounts; owner-only invoice approval. Accounts sees no Accept, Pass, Assign, status or POD options.
- **Backend:** every action's `prepare()` and `confirm()` call `needRole` with the same roles as the screens, so a
  hidden button cannot be bypassed by calling the API (tested: accounts → 403 on accept, assign, report; traffic
  manager → 403 on owner approval and on invoices).
- **Isolation:** every lookup is by the signed-in carrier (`myTrips(companyId)`); another carrier's shipment is
  "No shipment … found for your company" and its page is 404. A card can be confirmed only by the user who
  prepared it (others get 404).
- **Money:** contract rate and freight as the load page shows them; invoice amounts in the chat only for owner and
  accounts; margin only for the owner; trip margin from the advances screen is never shown in the chat.

## 6. Files

New
- `backend/src/modules/assistant/assistant.guide-action.ts`: guided action endpoint logic.
- `frontend/src/utils/assistant-guide.carrier.ts`: carrier steps, role-aware options, small action forms.
- `e2e/tests/carrier-assistant.guided.{api,ui,phone,tablet}.spec.ts`
- `docs/assistant/CARRIER-GUIDED-CHAT.md`, screenshots `docs/assistant/screenshots/30-48`.

Changed
- `backend/src/modules/assistant/assistant.controller.ts`, `assistant.routes.ts`: `POST /guide/action`.
- `frontend/src/components/assistant/AssistantPopup.tsx`: guided chat for both workspaces; carrier menu by role;
  typed `SH-…` opens the shipment; guided action forms (POD photo from the composer).
- `frontend/src/hooks/useAssistantGuide.ts`: workspace and user passed in; `cPrepare` and `submitAction`.
- `frontend/src/utils/assistant-guide.utils.ts`: routes carrier steps; carrier "Other" starters.
- `frontend/src/types/assistant.types.ts`: carrier intents, `GuideAction`, record and detail tones.
- `frontend/src/constants/assistant.constants.ts`: `CARRIER_CAN`, `CARRIER_GUIDE_MENU`.
- `frontend/src/components/assistant/GuideBlock.tsx` (load search, chip tones), `AssistantForm.tsx` ("Other…" only
  hidden on the booking form), `SuggestionChips.tsx` (icons for the carrier options).
- `e2e/tests/assistant.guided.ui.spec.ts`: the carrier test now expects the carrier menu (it asserted the old typed starters).
- `e2e/tests/trips.helpers.ts`, `e2e/tests/lr.helpers.ts`: `20ft SXL` → `32ft SXL` (the same two lines as open PR #23;
  the old type no longer exists, so every carrier trip helper failed).

Reused unchanged: carrier actions and their role checks, `savePendingAction`/`confirmAction`, attachments, carrier
load/fleet/home/approvals APIs, `ActionCard`, `MessageBubble`, `AssistantForm`, `GuideBlock`, `StarterCards`.

## 7. Test results (Playwright)

New specs, all passing: `carrier-assistant.guided.api.spec.ts` (8: accept, assign with master data and a busy
driver refused, status order enforced, report a problem, POD with an attachment, roles 403, isolation and other
users' cards and conversations 404, bad requests 400), `carrier-assistant.guided.ui.spec.ts` (10: menus per role,
accounts view-only, quote request accept, assign, status update, problem, POD, shipments/fleet/performance with
real data and page links, billing, shipper menu unchanged), `.phone` (1) and `.tablet` (1).

Full suite (api, ui, ui-phone, ui-tablet) on the same machine:

| Run | Passed | Failed | Skipped |
|---|---|---|---|
| `main` (baseline) | 369 | 136 | 18 |
| this branch | 449 | 77 | 18 |

No test that passes on `main` fails on this branch (compared by test name). The 59 fewer failures come from the
truck type fix in the two e2e helpers (same lines as PR #23). The remaining 77 fail on `main` too.

Screenshots: `docs/assistant/screenshots/30-48` (desktop 30-45, phone 46-47, tablet 48).

## 8. Shipper side

The shipper menu, steps, booking form and fallback are unchanged (the shipper path never reaches the carrier steps;
`POST /guide/action` refuses shipper users). The shipper guided specs still pass (see the test results).
