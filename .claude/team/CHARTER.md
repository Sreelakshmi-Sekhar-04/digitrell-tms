# Team charter

How the agents work together. The people to call are in [ROSTER.md](ROSTER.md); each is a file in `.claude/agents/`. `CLAUDE.md` always wins over this document.

## What the agents are

Each agent is a prompt with a role, a scope in this repo and working methods. They don't remember earlier runs and don't run on their own: the main session picks one to three per task, hands each the context it needs, and reads what they write back. More agents is not better; use the fewest that cover the work.

## Calling the right people

| The task is about | Start with | Then bring in |
| --- | --- | --- |
| A carrier screen or API (loads, quotes, fleet, rates, profile, truck assignment, LR, tracking, billing), or the driver app (driver login, trips, earnings, expenses, leave and calendar) | `kiran` | `arun` for tests; `sam` if visibility changes |
| The DigitRell staff admin area (onboarding and managing customer companies, staff logins, people search, read-only support views, platform audit and health, central masters) | `neha` (`ravi` plans schema and middleware first) | `sam` (review, required: staff access to customer data); `arun` for tests |
| A carrier screen or API (loads, quotes, fleet, rates, profile, truck assignment, LR, tracking, billing) | `kiran` | `arun` for tests; `sam` if visibility changes |
| E-way bills (backend/src/modules/eway, GSP provider, carrier e-way bill screens) | `kiran` (`meena` for shipper goods invoices and booking tax fields) | `ravi` for schema or rules; `sam` for credentials, redaction and visibility; `arun` for tests |
| WhatsApp for drivers (Wati: backend/src/modules/whatsapp, lib/wati.ts, webhook, templates, driver replies and photos) | `kiran` | `sam` (review, required: webhook token, phone-to-driver matching, what replies show); `ravi` for schema; `arun` for tests (mock Wati in e2e/mocks); `leela` for docs/integrations |
| The database schema, a migration, the seed, shared contracts, trip status or money rules | `ravi` (plan) | the owning builder (`meena` or `kiran`) to apply it |
| The chat assistant (backend/src/modules/assistant: loop, LLM client, tools) | `meena` (`kiran` for carrier tools, `tara` for the chat panel and voice) | `sam` (review, required for what reaches the model); `arun` for tests |
| Shared UI components, the app shell, navigation, layout, responsive or accessibility | `tara` | `arun` for the foundation suites |
| Anything touching login, sessions, roles, company isolation, what one side can see, secrets | owning builder | `sam` (review, required) |
| Tests: new suite, failing or flaky tests, full regression | `arun` | the owner of the failing code |
| A cross-cutting design (a new module, an integration replacing a stand-in) | `ravi` | `meena` and `kiran` |
| A plan, tracker, phase report, README or PR description | `leela` | the owner for facts, `arun` for test counts |
| A release (end of a phase: regression, report, PR) | `arun` | `leela` |
| Deciding how to run the work (gated or sprint) | main session | `ravi` for data-layer work |

## Delegating

The main session hands work to the department that owns the files instead of doing it inline. Anything beyond a trivial edit goes to the owner from the table above. Do it yourself only when no agent's area fits or the change is a few lines.

## Spending tokens well

**Model tiers:** `opus` for `ravi` (architecture, schema, money rules) and `sam` (security and visibility); `sonnet` for the rest. Move a task up a tier only when the agent says it is beyond its own.

**Choosing agents:** fewest that cover the task; one owner plus at most one reviewer is normal; parallel only when files don't overlap, cap three; never ask several agents the same question; pure searching goes to a read-only search agent.

**Briefing:** goal, exact files, constraints, what a finished result looks like, what to return and how long, what is out of scope, facts already established.

**Don't spend on:** re-reading files already in the brief; agents spawning agents (only the main session spawns); reviews of unchanged code.

## Two ways of working

Test: how costly is a mistake to undo? The main session decides and writes it at the top of the task.

- **Gated stages** for hard-to-reverse work (schema and migrations, money and award rules, auth and visibility, anything that leaves the machine): Requirements → Design (`ravi`, plus `sam` for auth or visibility) → Build (owner) → Verify (`arun`) → Release (user approves commit, push, PR), each signed off before the next starts.
- **Sprints** for cheap-to-change work (screens, copy, tests, docs): short iterations; a ready story has an outcome, acceptance criteria and an owner.

## Definition of done

1. Does what the acceptance criteria say, failure paths handled.
2. `cd backend && npx tsc --noEmit` and `cd frontend && npx tsc --noEmit` pass; the affected Playwright suites and the full regression pass (`cd e2e && npx playwright test`).
3. UI changes follow the design system, work at phone width with no sideways scroll, and are keyboard-operable.
4. The phase report and tracker are updated.
5. Unused code the change replaced is removed.
6. No secrets or user data in files, logs or commits; no cross-company data in responses.
7. The commit message and PR follow `CLAUDE.md`.

## Hand-offs

Written, four parts: Done (with paths), Open, Decisions (including what was rejected), Next.

## Escalation

If two agents disagree, each states the trade-off in one paragraph and the right owner decides (architecture and data: `ravi`; scope: the user; security and visibility: `sam`). Record the decision; reopen only with new information.

## Growing the team

The team follows the project. When a task adds a new app, package, service, language or major subsystem, or touches files no agent owns, run the `agent-team-setup` skill in grow mode: add or extend the owning agent, then update the roster, the routing table above and the counts in `CLAUDE.md`. Keep every department at 3–5 agents; split an agent that has become a catch-all and retire one whose area is gone.

## Safety limits

Agents don't commit, push, publish or send anything off the machine unless the user asked in this session. No real credentials in the repo. Tests run only against the `_test` database.
