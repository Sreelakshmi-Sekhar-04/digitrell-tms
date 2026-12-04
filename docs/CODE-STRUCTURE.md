# Code structure and conventions

How DigitRell TMS code is organised. Follow this for every new file.

## Glossary

User-facing words and the code names behind them. Code names are unchanged for now.

| Term (UI and docs) | Meaning | Code name |
|---|---|---|
| Shipment | The record, number `SH-…` | model `Trip`, module `trips`, API `/api/trips` |
| Book (a shipment) | The create action, not a noun for the record | `bookings` API and screens |
| Quote request | What carriers receive before award | status `QUOTES_REQUESTED` |
| Cargo | The material and weight being moved (once sometimes called "load") | booking and cargo fields |
| Trip | A truck's physical journey, as in "start trip". A future multi-truck split will give one shipment many trips | not modelled yet |

UI routes: shipper `/shipments`, `/shipments/:id`, `/shipments/new`; carrier `/carrier/shipments`, `/carrier/shipments/:id`. The old `/trips`, `/bookings/new` and `/carrier/loads` redirect.

The code-level rename (`Trip` to `Shipment`) is deferred to its own PR.

## Backend (`backend/src`)

```
app.ts                 Express setup only: CORS, security headers, JSON, /health, mount /api, error handler
server.ts              Starts the server
config/env.ts          Every environment variable, read once (never use process.env elsewhere)
routes/                Which URL goes to which module
  index.ts             Mounts the groups below under /api, plus the 404
  public.routes.ts     No login: /auth, /invites
  shipper.routes.ts    requireAuth + requireShipper
  carrier.routes.ts    requireAuth + requireCarrier
middleware/            auth.middleware, error.middleware, security-headers.middleware, upload.middleware
errors/http-error.ts   HttpError + badRequest / unauthorized / forbidden / notFound / conflict
validation/validator.ts  Field validator that collects every field error into one 400
constants/             App-wide constants, one file per area (trip, master, carrier, time)
types/                 App-wide types (AuthUser, Actor, Express request augmentation, DocState)
utils/                 Small pure helpers used in many places (format, date, request, number, carrier, async-handler)
lib/                   Infrastructure clients: prisma, storage, password, audit
modules/<feature>/     One folder per feature (see below)
```

### Inside a module

| File | Holds | Never holds |
|---|---|---|
| `x.routes.ts` | `router.get('/path', guard, controller.fn)`, one line per endpoint | logic, database calls |
| `x.controller.ts` | Read the request (`companyOf`, `actorOf`, `bodyOf`), validate, call the service, send the reply | database calls, business rules |
| `x.service.ts` | Business rules and database calls; throws `HttpError`s | `req` / `res` |
| `x.validation.ts` | `parseX(body)` functions built on `Validator`, returning typed input | database calls |
| `x.mapper.ts` | `toXView(row)`: database row → API response shape | database calls |
| `x.constants.ts` | Constants used only by this module | |
| `x.types.ts` | Types used only by this module | |

Only create the files a module needs.

### Rules
- **File names:** kebab-case, singular resource name + role suffix, e.g. `rate-card.service.ts`, `load.controller.ts`.
- **One source of truth:** money and date formatting (`inr`, `isoDate`, `istToday`, …), India time (`IST_OFFSET_MS`) and request helpers live in `utils/` and `constants/`. Don't write local copies.
- **Errors:** throw `badRequest`, `notFound`, `conflict`, `forbidden` or `new HttpError(status, CODE, message)`. Don't call `res.status(4xx)` by hand. `asyncHandler` sends everything to `error.middleware`.
- **Imports go one way:** routes → controller → service → lib / utils / constants. A module never imports from another module's `*.routes.ts` or `*.controller.ts`; share code through its `*.service.ts`, `*.constants.ts` or `*.types.ts`.
- **Size:** aim for files under 300 lines and functions under 60. Split by resource when a file grows.
- **Formatting:** Prettier with `printWidth: 120` (`npm run format`).

## Frontend (`frontend/src`)

```
app/                   Next.js pages: layout and composition only
components/ui/         Shared UI kit (Button, Field, Chip, Card, Tabs, Drawer, Dialog, Toast)
components/shell/      App shell and navigation
components/<area>/     Feature components: trips, masters, carrier
hooks/                 Reusable React hooks (useApi, useDrawerForm, …)
lib/                   API client (api.ts) and session provider (auth.tsx)
types/                 API response shapes, one file per area (trip, carrier, master, auth, nav)
constants/             Labels, option lists and status-to-UI maps, one file per area
utils/                 Pure helpers: format (rupees, prettyDate), date (timeIST, ago), carrier, trip, nav, auth
```

### Rules
- Types, constants and helpers never live inside a page or component file when anything else uses them.
- Component files are PascalCase (`ReadyPanel.tsx`, `AssignForm.tsx`); everything else is kebab or camel with a role suffix (`format.utils.ts`, `trip.types.ts`).
- A page over ~200 lines is split into components in `components/<area>/`.
- Import with the `@/` alias, never long `../../` chains.
