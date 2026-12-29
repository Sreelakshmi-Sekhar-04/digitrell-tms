# DigitRell TMS

Transport management system for domestic road freight: shippers book trucks and award loads, carriers quote, assign trucks and bill. Express 4 + TypeScript + Prisma 5 (PostgreSQL) in `backend/`, Next.js 14 + Tailwind in `frontend/`, Playwright in `e2e/`. Code layout and conventions: `docs/CODE-STRUCTURE.md`. Requirements: `docs/BRD.md`; module plans: `docs/shipper/`, `docs/carrier/`; UI design: `docs/design/ui-prototype`.

## Team agents

`.claude/agents/` holds 8 specialist agents in 2 departments, each named (`ravi`, `meena`, `kiran`, `neha`, `tara`, `arun`, `sam`, `leela`).
Who they are is in `.claude/team/ROSTER.md`; how they work together is in
`.claude/team/CHARTER.md`.

**Delegate by default.** Any task beyond a trivial edit goes to the agent whose
department owns the files (routing table in the charter), not done inline in the
main session. Use the fewest agents that cover a task. Brief them with exact files
and ask for short answers. They never commit unless asked.

**Keep the team current.** When a task adds a new app, package, service, language
or major subsystem, or touches files no agent owns, run the `agent-team-setup`
skill in grow mode before finishing: add or update the owning agent, then the
roster, routing table and counts.
