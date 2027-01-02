# OrbitParts: a guide for reviewers

Start here if you're new to this code, especially if you're an outside reviewer or an AI agent
other than Claude. It tells you what the app is, who uses it, how the pages fit together and
where the code lives. The detailed engineering notes (rules, helpers, gotchas, hosting) are in
[`CLAUDE.md`](../CLAUDE.md): despite its name, it applies to every contributor and every agent.

## What it is

OrbitParts (the repo and code say **OrbitBOM**) is FRC team 1690 Orbit's own web app. It tracks
the robot's **BOM** (bill of materials) from Onshape, every part through **manufacturing** ("To
Fab"), **ordering** of bought parts (COTS), the shop **inventory**, **CAD review** in a 3D viewer,
and **assembly** guides. It is modelled on FRCBOM (a commercial FRC BOM tool) and linked to the
team's Onshape CAD.

- **Live site:** https://orbitparts.duckdns.org. Google sign-in; new people must be approved by an
  admin.
- **Users:** high-school students and mentors on one FRC team. Most use phones in a noisy
  workshop (gloves, bad light, quick taps). CAD students and mentors use laptops. The screens
  are English; many members' names are in Hebrew, so text must handle both directions.
- **Owner:** Harel (student, solo developer with AI help). Everything must stay on **free tiers**.
- **Claude integration:** each member can drive the app from their own Claude through an MCP
  server (`/api/mcp/<token>`), with preview → confirm → apply for writes.

## Stack

Next.js 16 (App Router; `src/proxy.ts` instead of middleware; this version differs from older
Next: see `AGENTS.md`), React 19, Tailwind 4, Drizzle ORM + node-postgres on Postgres
on our own server, Supabase Free for Google sign-in, Cloudflare R2 for files (3D meshes, drawings, photos), three.js for
3D, vitest. Hosted on one Oracle Cloud Always Free ARM VM (1 OCPU, 6 GB) behind Caddy, deployed by
GitHub Actions, or by hand when Actions minutes run out (see `CLAUDE.md`).

## Words the app uses

| Word | Meaning |
|------|---------|
| Robot / project | One season's robot (e.g. "Blitzer"). Has systems. Its **kind** (`robots.kind`): Robot A (the competition robot; only one with spares), Robot B, Practice, **Project** (no systems shown: its parts sit in one hidden system, `src/lib/projects.ts`), or **Prototypes** (a season's prototypes: each system is a prototype of its own; **main assemblies**, set in its settings, combine some into big prototypes, and the whole 3D view puts the others beside them; no phases). Its **phase** (`robots.phase`, set in its settings): CAD (manufacturing boxes dimmed), FAB, Assembly and Playing (an Assembly box replaces Factory Fab and 3D Printing). `src/config/robotKinds.ts`. |
| System | A subsystem (drivetrain, intake…) linked to an Onshape assembly. |
| Final / Basepart | A system's two Onshape models. **Final** = the assembly the BOM comes from. **Basepart** = an earlier Part Studio / assembly used only for 3D and comments. |
| Part | A BOM row: made in-house, or **COTS** (bought). Has quantity, material, machines (process 1/2), counters of how many are done, and a **status**. |
| Status | Computed by `computeStatus` (`src/lib/status.ts`) from the stored status and the done counters. In-house: Not Started → Released → Gcoded → In Process 1 → Released P2+ → Post Processing → Ready for QA → In Stock (+ Reproduction, Secondary Production). **In Robot** is shown over In Stock once every copy is counted into the robot (`parts.in_robot`, `src/lib/assembly/inRobot.ts`); it can only go to Reproduction or back to In Stock. COTS: Not Started → Released → In Order List → Seen → In Route → Arrived → In Stock. Lists in `src/config/statuses.ts`, `src/config/cots.ts`. |
| Release | CAD marks a part ready to make. Its CAD version is locked (`fabLock`), so later CAD edits show as "Changed". |
| To Fab | Making parts. Three areas: **Shop Fab** (own machines: laser, CNC, lathe…), **3D Printing** (team printers), **Factory Fab** (partner factories, e.g. Zivudim). Machines in `src/config/machines.ts`. |
| Batch | A group of parts cut together on one machine, from one material (Auto Layout nests them on a sheet; exports DXF, STEP, G-code). |
| Orders (COTS) | Bought parts: the **Released** list → **Order List** → arrives → shelf. Order History per vendor. |
| Inventory | The shop's shelf: items in categories (COTS & Motion, Raw Stock, Hardware, Electrical, Tools…), with stock counts, places, conditions, season needs. Sheets are counted in pieces (¾ of a sheet). |
| Raw stock | Plates, tubes and shafts that in-house parts are cut from. A part's material *is* an inventory item. |
| Place / Shop map | Where an item lives: a zone on the workshop floor plan, or a spot (drawer, shelf, bin) in a zone's photo. The map never shows place names, on purpose. |
| Version | A committed snapshot of a system's BOM, or of its CAD ("V12", "V12 v1"); made through Check → Commit. |
| CAD page | The whole robot in 3D with comments pinned to parts, a version tree, Design check (weight, frame perimeter, interference…). |
| Assembly page | Step-by-step build guide, with pictures and ticks: the robot's own steps, each system's, and each sub-assembly's (the team makes sub-assemblies on the page). |
| QA checklist | What CAD checks before approving a part's QA: the team's lines for its type (plate, tube, turned, print, bought; Settings → QA checklists), its drawing's thickness, tolerances and fits, and its own lines, some suggested by Claude. Done beside the drawing, where the checked sizes are coloured. Every line must pass; a fail says how many pieces failed: those are made again (Reproduction, or Secondary Production when all failed) or ordered again. |
| In Robot | How many copies of a part are built in (`parts.in_robot`): counted by ticking an assembly step, or in the Assembly page's Parts list. |
| Spare (Robot A) | An admin sets how many spares a part needs (`parts.spare_qty`); once it is in stock its card offers **Fabricate spare?**, which releases a spare copy (a manual part with `spare_of`, `src/lib/parts/spares.ts`) wearing a SPARE tag. |
| To Review / AI review | Changes made automatically (by "Suggest setup" or a member's Claude) waiting for a person to approve. |
| AI logs | Every change a member's Claude made, with Revert. |
| Recent actions | The member's own recent edits, with Undo / Revert. Ctrl+Z works too. |
| Recently deleted | Deleted robots, systems, parts and items, kept 30 days (Settings). |
| Onshape panel | A small page that runs *inside* Onshape (`/onshape/panel`) to link and sync systems. |

## Who can do what

Every member has a **mode** (`src/components/shell/mode.ts`):

- **Edit**: admins; everything, including settings and deletes. Admins can also preview the app
  as CAD or Build.
- **CAD Team**: design side: release parts, sync from Onshape, drawings, merges, assembly steps,
  Design check.
- **Build Team**: shop side: statuses, counters, materials, stock, batches.
- **none**: read-only (approved, but no team yet).

The capabilities (`work`, `draw`, `review`, `sync`, `classify`, `shape`, `instruct`, `check`,
`manage`) are checked by **every** server action, route and MCP tool on the server, not just
hidden in the UI.

## Pages

| URL | What it's for | Main users |
|-----|---------------|------------|
| `/` | Home: big cards. Build Team: Shop Fab, BOM, Inventory; CAD Team: BOM, CAD, Inventory; admins: BOM, Inventory, Orders, CAD | everyone |
| `/robots/<id>` | Robot dashboard: To Fab counts, status breakdown, 3D status view, systems | everyone |
| `/robots/<id>/systems/<id>` | A system's BOM: cards / list / table / Kanban, part window, bulk edit, Update from Onshape | CAD, Build |
| `/robots/<id>/fab` | Shop Fab: parts and batches by machine; count parts made; Auto Layout | Build |
| `/robots/<id>/printing`, `/printing/<printer>` | 3D Printing: Bambu (each batch linked to its printer: H2D, P2S…) and Markforged; a pack's plates are made by Claude (`/print-builds`) and saved on its card, ready to slice | Build |
| `/robots/<id>/factory`, `/factory/<factory>` | Factory Fab per partner factory | Build, mentors |
| `/s/<code>` | What a sticker's QR code opens: is the part still the right version, its status, drawing, Open part | everyone |
| `/robots/<id>/cad-review` | CAD page: 3D, comments, versions, Design check (`?system=` isolates one system) | CAD, mentors |
| `/robots/<id>/assembly` | Assembly guide | Build |
| `/robots/<id>/wiring` | The robot's wiring: 3D, steps, cut lists, channel map, weight (made by a Claude session, only on a robot that has one) | Build |
| `/robots/<id>/issues` | Issues: what broke and why, each a job with an owner, and the season's Lessons (only a robot in the Playing phase) | Build, CAD, mentors |
| `/robots/<id>/review` | To Review (automatic changes to approve) | CAD |
| `/robots/<id>/inventory` | What this robot draws from the shelf; raw-stock planner | Build, mentors |
| `/cots`, `/cots/<list>`, `/cots/history` | Orders: Released, Order List, Order History | ordering lead |
| `/inventory` (+ `/c/<category>`, `/condition/<id>`, `/location/<id>`) | Inventory: cards / list / table, add box, Scan, map | everyone |
| `/inventory/lending` (+ `/pick`) | Lent items: parts lent to other teams or taken for another use, a card per lend, Return per item, Lend to team picks from the shelf | everyone (lending: work) |
| `/pit` (+ `/<event>`) | What's packed for a competition: spares (with a check of their version against the robot's) and tools, ticks, photos, a printed list | everyone (ticks and lines: work; events: admins) |
| `/ai-logs` | Changes made by members' Claude | admins |
| `/members`, `/profile`, `/settings` | Team and project requests, own profile (MCP token, Onshape connect), app settings (categories, places, map, backups, recently deleted) | admins / everyone |
| `/onshape/panel` (+ `/comments`, `/geometry`, `/insert`, `/links`, `/changes`, `/robot`, `/names`, `/live`) | Runs inside Onshape: the panel, and the extension's strip (`/live`), a comment beside its pin (`/live/comment`) and window | CAD |
| `/extension` | The Chrome extension for Onshape: download and how to load it | CAD |
| `/login`, `/pending`, `/invite/<token>` | Sign-in, waiting for approval, invites | new people |
| `/dev/viewer`, `/dev/shop-map`, `/dev/assembly`, `/dev/wiring`, `/dev/label-printer` | Sandboxes (local dev only; 404 in production) | developers |

Some old URLs only redirect (`/reviews`, `/robots/<id>/main`, `/systems/<id>/cad-review`).

## Where the code lives

```
src/app/(app)/        pages behind sign-in, and their server actions (*-actions.ts, actions.ts)
src/app/api/          route handlers (GET reads, uploads, 3D model, cron, MCP, Onshape)
src/app/onshape/      the Onshape panel and connect flow
src/components/       UI by area: bom, fab, inventory, cots, review (CAD page), viewer (3D),
                      check (Design check), versions, assembly, map, shell (nav, modes), ui (primitives)
src/lib/              server logic by area: parts (edits, undo), inventory (stock moves),
                      onshape (API client + budget), sync, versions, model (3D builds), check,
                      reviews, mcp, data (page loaders + cache), storage (R2, backups), auth/mode
src/config/           fixed lists: statuses, machines, materials, Onshape budget, API limits
src/db/schema.ts      the whole database schema (Drizzle); drizzle/ holds the migrations
deploy/               server setup, release, backup scripts; .github/workflows/deploy.yml
plan/                 design notes per feature (historical: the code wins when they disagree)
docs/                 runbook (operations), setup, this guide
```

The shared helpers every change must go through (part edits, stock moves, deletes, Onshape calls,
versions) are listed in `CLAUDE.md` → "Where to make a change".

## Constraints that shape the design

- **Free tiers:** Supabase (sign-in only since 2026-12-24; its 5 GB of traffic a month ran out once
  with the database there, so whole-table reads are cached in server memory), Onshape API calls (25,000 a year shared by the team, so every call is counted and
  each day's share follows the FRC season), R2 storage, Serper/Gemini daily caps.
- **One small server:** heavy work (3D meshes, nesting, pictures) runs in the user's browser.
- **FRCBOM parity:** BOM, inventory and Onshape behaviour copy FRCBOM on purpose; don't
  redesign them.
- **Phones first** for shop pages: 36–40 px touch targets, readable in light and dark themes.

## Audits

- `plan/audit-2026-12-20.md`: the latest review: where the 25 Nov audit's top 20 stand, what's new
  since, page-by-page suggestions, Harel's open decisions, and (§5) the current work brief.
- `plan/audit-2026-11-25.md`: full audit of every area (219 entries), ranked "20 to build next".
- `plan/audit-2026-11-14.md`: the first full code and live-site audit, with a status section saying
  what has been fixed since (most of it) and what's still open.
- `docs/external-audit-prompt.md`: the brief given to outside AI reviewers.
