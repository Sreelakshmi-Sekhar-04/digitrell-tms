# UI modernization: design system and direction

Applies to the shipper desk, carrier desk, driver app, consignee page and the login/invite pages. Colours, fonts and sizes live in `frontend/tailwind.config.js`; components in `frontend/src/components/ui`. Do not write hex values or one-off sizes in screens.

## Direction

Quiet, dense, exact. The product is a working desk used all day, so the data is the loudest thing on the page and chrome recedes. One accent colour (teal) means "you can act here" or "you are here"; every other colour is a status. No gradients, no decorative icons in tinted tiles, no motion except short state changes.

What changes against the previous look:

| Area | Before | Now |
|---|---|---|
| Shell | Two stacked bars: 66 px header over a 224 px menu | Full-height 240 px sidebar holding brand, company, primary action and grouped menu; a slim 56 px top bar with search and account |
| Type | Space Grotesk headings at 26–28 px, 20 different sizes | Inter everywhere, tight tracking on headings, 6 sizes |
| Controls | 44 px on every screen | 36 px (sm 30 px) with a mouse, 44 px on touch and phones |
| Tables | Tall rows, wrapped numbers, tables cut off on phones | 44–52 px rows, sticky header, numbers right-aligned and never wrapped, cards on phones |
| Cards | Every fact in its own bordered card | One surface per topic, sections divided by lines; empty cards collapse to one line |
| Detail pages | Everything stacked full width | Task and history on the left, facts and documents in a right rail |

## Tokens

- **Accent:** `brand` #0E6B7A, `brand-dark` (hover, links), `brand-tint` (selected), `brand-soft` (highlighted area).
- **Neutral:** `ink`, `ink-soft`, `ink-muted` for text; `canvas` page, `surface` white, `subtle` #F8FAF9 (table head, footers), `hover` #F1F5F4; `line`, `line-strong` (inputs), `line-faint` (row dividers).
- **Status:** `tone.*` pairs. neutral = not started or over, action = someone must act, progress = moving, success = done, danger = wrong or stopped, billing = money. Each pair has a `-line` border and a `-ink` text for banners.
- **Type scale** (`text-…`): `2xs` 11/16, `xs` 12/16, `sm` 13/20 (default body and table text), `base` 14/20 (form values, lead text), `lg` 16/24 (section titles, 600), `xl` 20/28 (page titles, 650), `2xl` 24/32 (key numbers, 650). Input text on phones is 16 px so iOS does not zoom. Numbers use tabular figures.
- **Spacing:** 4 px grid. Page gutter 24 px (16 px phone). 16 px between blocks, 16 px inside cards, 12 px between fields.
- **Radius:** controls 8 px, cards 12 px, dialogs 14 px. **Shadow:** `card` (hairline) at rest, `float` for menus, drawers and dialogs only.

## Components

- **PageHeader:** title 20 px, one-line description, actions on the right. One primary action per page.
- **Button:** primary, secondary, danger, ghost; `md` and `sm`. The label says what happens (Save lane, Award to Kaveri). Loading keeps the width.
- **Field:** label above, help or error below, required marked with an asterisk, "(optional)" otherwise. Errors name the fix.
- **ComboField:** searchable single select for lists that can exceed about 8 items (locations, trucks, drivers, carriers, lanes). Type to filter, arrows and Enter to pick, Esc to close.
- **DataTable:** sticky header, optional sort per column, row click, a row-actions cell, card layout under 768 px.
- **Toolbar:** one row above a table: search, filters, result count, then "Clear filters" once something is on.
- **Tabs:** underlined, with counts; scroll sideways on phones instead of wrapping.
- **Chip:** status word plus dot. **Banner:** info, action, success or danger message with an optional button.
- **Drawer** (add/edit), **Dialog** (irreversible steps only), **Menu** (row and account actions), **Toast** (what happened, what is next).
- **EmptyState:** what lives here, why it is empty, the next action.
- **FactList:** label/value pairs in one or two columns for detail rails.

## Rules for screens

1. The first line of a page answers where am I; the first control answers what do I do here.
2. A row shows its own next action. Opening a record is never required just to find out what to do.
3. Never truncate the thing that identifies a record (number, lane, who, amount). Shorten the secondary text instead.
4. An empty section is one muted line, not a card.
5. Filters live in the address bar and survive opening a record and coming back.
6. Confirm only what cannot be undone. Everything else happens at once and says so.
7. Existing accessible names, labels, test ids, API calls, validation and role checks stay as they are unless this document says otherwise.
8. Everything works from the keyboard, focus is always visible, and no page scrolls sideways at 390 px.
