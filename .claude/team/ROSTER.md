# Team roster

7 agents in 2 departments. Each agent is a file in `.claude/agents/`. How they work together: [CHARTER.md](CHARTER.md).

## Product build

| Agent | Role | Model | Owns |
| --- | --- | --- | --- |
| `ravi` | Backend architect (reviews, does not edit) | opus | `backend/prisma/` schema, migrations, `seed.ts`; `backend/src/constants`, `types`, `lib`, `errors`, `validation`, `utils`, `config`, `routes`, `middleware`; `modules/integration` and placeholder modules; status and money rules |
| `meena` | Shipper owner | sonnet | shipper backend modules (`trips`, `masters`, `users`, `policies`, `approvals`, `insights`, `activity`, `auth`, `notifications`, `tender`, `billing`, `documents`, `assistant`, `consignees`, `consignee-portal`); `frontend/src/app/(shipper)`, `app/consignee`, `components/consignee`, login, invite; `components/trips`, `masters`, `bookings`, `dashboard`; `lib/trips.ts`, `lib/masters.ts`; `backend/prisma/demo` |
| `kiran` | Carrier owner | sonnet | `backend/src/modules/carrier`, `driver-portal`; `frontend/src/app/carrier`, `app/driver`, `components/carrier`, `components/driver`, `types|constants|utils/carrier.*`; `backend/prisma/seed-demo.ts`; `docs/carrier` content |
| `tara` | Frontend and design system | sonnet | `frontend/src/components/ui`, `components/shell`; `lib/api`, `auth`, `hooks/useApi`, `constants/nav`; root layout, not-found, global CSS, Tailwind and Next config; `docs/design` |

## Quality and delivery

| Agent | Role | Model | Owns |
| --- | --- | --- | --- |
| `arun` | Test engineer | sonnet | `e2e/` (config, setup, helpers, every spec) |
| `sam` | Security and data-visibility reviewer (reviews, does not edit) | opus | auth, sessions, invites, role checks, company isolation, visibility rules, audit log, secrets, CORS and headers |
| `leela` | Docs and release writer | sonnet | `docs/` (BRD, modules, plans, trackers, phase reports), `README.md`, PR text, release notes |
