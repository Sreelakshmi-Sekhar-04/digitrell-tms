# Assistant five-step booking Implementation Plan

**Goal:** Book a shipment in the assistant in five interactions.
**Architecture:** The backend adds a carrier-options endpoint by address label over the existing `laneInfo`, plus body type and richer form metadata. The frontend gets a dedicated guided booking component; `AssistantForm` stays for AI and carrier forms. Confirm is untouched.
**Spec:** `docs/superpowers/specs/2026-12-16-assistant-booking-5-steps-design.md`

## Global Constraints

- No schema change, no hardcoded master data, no change to rates, statuses, `/bookings` APIs or the booking page.
- Only shippers; only the signed-in company's addresses, rates and carriers.
- No commits. Type scale and button looks come from `assistant.styles.ts`.
- Do not touch `backend/package-lock.json` or `backend/prisma/migrations/20261211054559_tms` (user's own pending changes).

## Interfaces

`GET /api/assistant/guide/booking-form` -> `{ form, recent }`; fields gain
- `recentOptions?: string[]` on pickup and drop (up to 3, newest first, a subset of `options`)
- `optionHints?: Record<string, string>` on truckType (option -> capacity text such as "15–18 T")
- an optional `bodyType` choice field (BodyType master), first of the optional fields
- `recent[].values` gain `weight`, `weightUnit: 'tonnes'`, `bodyType` when known

`GET /api/assistant/guide/booking-carriers?pickup&drop&truckType&pickupDate&budget` (labels as in the form) ->
```ts
{ ready: boolean; message: string | null;           // message: why nothing can be offered
  modes: { mode: 'CONTRACT' | 'BROADCAST'; label: string }[];   // label = MODE_LABEL value, what is submitted
  carriers: { id: string; option: string; name: string; rate: number; transitDays: number | null; onTimePct: number | null;
              recommended: boolean; reason: string | null; overBudget: boolean }[];  // option = "Name — ₹rate", what is submitted
  broadcast: { count: number; notJoined: number };
  defaultWindowHours: number }
```
Unknown or incomplete values -> `ready: false` with empty lists, status 200. Non-shipper -> 403.

`POST /api/assistant/guide/booking` accepts `bodyType`; `carriers` = chosen options joined with ", " (or "All carriers").

## Review Focus

- A carrier whose name is part of another's ("ABC", "ABC Logistics"): only the ticked one is offered the load.
- Many ticked carriers: the 200-character value cap must not drop any.
- Route changed after carriers were ticked, with a slow response for the old route: old carriers never shown or sent.
- Reporting time already past after choosing Today: asked again, with a message.
- Confirm fails after the server may have booked (lost response), then Try again: one shipment, and the card shows it.

## Tasks

- [x] **1. Backend (meena)**: interfaces above; `bodyType` through `prepare_booking`, its fallback form and the summary line "Body type". API tests in `e2e/tests/assistant.guided.api.spec.ts`.
- [x] **2. Chat cards (tara)**: `components/assistant/booking/*`, hook and card wiring. `npx tsc --noEmit` clean.
- [ ] **3. Tests (arun)**: the seven scenarios in `e2e/tests/assistant.booking-steps.ui.spec.ts`; update older guided specs whose steps changed; screenshots 40-49; regression against the baseline.
- [x] **4. Visibility review (sam)**: the new endpoint and form metadata.
- [x] **5. Docs**: results and limits in `docs/assistant/GUIDED-CHAT.md`.
