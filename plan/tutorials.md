# Tutorials (Help) section: plan (2026-12-01, Harel's go the same day)

Decisions (Harel, 2026-12-01): videos in R2 under `tutorials/`, uploaded with
`npm run tutorials:upload` (OK'd). Steps inside Onshape itself are recorded by a different Claude
account through the Claude in Chrome extension: we write one ready-to-paste prompt per Onshape
clip (`scripts/tutorials/onshape-prompts/<slug>.md`: what to open, what to click, at what pace,
how to record, what file to save), Harel runs them there and drops the clips in
`scripts/tutorials/clips/` for the same upload.

Harel's ask: a Tutorials section at the bottom of the left panel with full, detailed tutorials for
every page and feature, grouped by category, simple and easy to navigate; a "?" in the top bar that
opens the tutorial for whatever the user is on as a popup (tap the popup → the full tutorial page);
a "Pages & features" section in the global search that takes you to a page / feature; search that
finds tutorials from plain questions ("syncing system in onshape"); screen-recorded videos of the
app being used, made by us, not by hand.

## Shape

- **No database, no migrations, no Supabase egress.** Tutorials are code (`src/content/tutorials/`),
  the search index is built from them and runs in the browser. Only the videos live outside the
  repo (R2, see Videos).
- **Pages:** `/tutorials` (search box on top, category cards, "Start here" path),
  `/tutorials/<category>`, `/tutorials/<category>/<slug>`. A tutorial page: title, one-line "what
  it's for", who can do it (mode chips: everyone / Build / CAD / admin, from `mode.ts` wording),
  numbered steps each with a short looping video (or a still), tips and "if it goes wrong",
  related tutorials, "Open this page" (jumps to the feature, with the current robot), prev / next.
  Category sidebar on PC, a category menu on phones. Phone-first like the shop pages.
- **Left panel:** "Tutorials" (icon `help`) in the bottom block, above Members.
- **"?" in the top bar** (same square as Undo / Redo, beside them; `?` key too, when not typing):
  `helpTopic(pathname, search)` maps every route (`/robots/<id>/fab?machine=…`, `/inventory/c/…`,
  `/cots/order-list`, …) to a tutorial; an open window can claim it while it's open
  (`useHelpTopic("part-window")` in the part window, item window, Commit window, Auto Layout…).
  It opens a floating `Dialog`: the tutorial's summary, its first video, the step titles. A tap
  anywhere on it opens the full tutorial page (scrolled to the step it was about).
- **Search:** the dropdown gets two sections above BOM / Inventory: **Pages & features** (≤ 4: pages
  and actions like "Add an inventory item", "Auto Layout", "Order list"; Enter / tap goes there,
  with the current robot; hidden when the member's mode can't use it) and **Tutorials** (≤ 3,
  with the matching step: tap → that step). They answer at once (no fetch), while BOM / Inventory
  still come from `/api/search`. The placeholder becomes "Search parts, inventory, help…".
  Matching: words lower-cased and stemmed (syncing → sync), a synonyms table (sync ≈ update ≈ pull
  ≈ link; fab ≈ make ≈ manufacture; COTS ≈ buy ≈ order; shelf ≈ inventory ≈ stock…), weights
  title > keywords > step titles > body, a typo allowance for words ≥ 5 letters. Unit tests pin
  real questions to answers ("syncing system in onshape" → "Link and sync a system from Onshape",
  "how do i cut parts on the laser" → Shop Fab, "where is the m5 screw" → Shop map, …).
- **Content format** (typed, so every tutorial looks the same and tests can check them):

  ```ts
  export default tutorial({
    slug: "sync-system", category: "onshape", title: "Link and sync a system from Onshape",
    summary: "…one sentence…", who: ["cad", "admin"], keywords: ["onshape", "update bom", …],
    pages: ["/onshape/panel"], open: (ctx) => …,        // where "Open this page" goes
    steps: [{ title: "…", body: "…short paragraphs, **bold** for buttons…", video: "sync-system/1" }, …],
    tips: […], troubleshoot: [{ problem: "…", fix: "…" }], related: ["update-cad", …],
  });
  ```

  Tests: every app route has a help topic, every `related` / video / page exists, every category
  has tutorials, the search answers above.

## Categories and tutorials (~50; final list may move a little)

Built (2026-12-01): 9 categories (Onshape and the CAD page are separate), `src/content/tutorials/<category>/`
one file per tutorial + the category's `index.ts`; framework in `src/lib/tutorials/` (types, search,
topics, help), `src/components/tutorials/`, pages `src/app/(app)/tutorials/`, clips route
`src/app/api/tutorials/video/`. Examples to copy: `onshape/sync-system.ts`, `fab/shop-fab-batches.ts`.

1. **Getting started:** the app in 2 minutes (layout: left panel, robots panel, top bar), signing
   in and modes (Edit / CAD / Build / read-only), search and Ctrl K, undo / Recent actions,
   install on a phone and offline, keyboard shortcuts, statuses explained.
2. **Robots, systems and the BOM:** robot dashboard, a system's BOM (cards / list / table / Kanban,
   group cards, Type filter), the part window, changing status and counters, bulk edit and box
   select, materials, To Review, BOM versions (Check → Commit, Update BOM).
3. **Onshape and CAD:** connect Onshape (Profile), the Onshape panel: link and sync a system,
   Basepart vs Final, sketches, Insert parts, Update CAD; the CAD page: 3D controls (views,
   section, measure, hide / isolate, Shift+Y, quality), comments and Design Reviews, the version
   tree and Compare, Design check, drawings.
4. **Making parts (To Fab):** Shop Fab and machines, releasing parts, counting parts made, batches
   and Auto Layout (DXF / STEP / G-code), 3D Printing, Factory Fab, multi-process parts.
5. **Ordering (COTS):** Released → Order list, order amounts, vendor carts and Copy list, receiving
   an order, Order history, restock from Inventory.
6. **Inventory and the shop:** browsing categories, add an item (box, link, Scan), stock moves and
   pieces, conditions and variants, places and the Shop map (find an item, 360° zones), the
   robot's inventory and raw-stock planner, Scan on a phone (barcodes, gear teeth).
7. **Assembly:** the Assembly page, sub-assemblies, writing steps (CAD), ticking steps.
8. **Team and admin:** members and invites, profile, Settings (categories, places, map, backups),
   Recently deleted, AI logs, using the app from your own Claude (MCP token).

## Videos

- Recorded by a script, never by hand and never against production: Playwright (Chromium and its
  ffmpeg are already on Harel's PC) drives the **local** site (`npm run dev` + local Supabase, Dev
  sign-in) filled by a new demo seed (`scripts/tutorials/seed.ts`: a made-up robot "Demo Bot" with
  systems, parts in every status, batches, carts, inventory with places and pictures, members),
  plus the `/dev/*` sandboxes for 3D, shop map, assembly and drawings.
- Each clip is one step (5–20 s): an injected cursor that glides and ripples on clicks, typed text
  at human speed, a caption strip, and a zoom-in on the area that matters. PC clips at 1280×800,
  shop clips at phone size. Saved as MP4 (H.264, plays on every phone) + a poster frame,
  ~0.3–1 MB each, ~150 clips, ~100 MB total.
- Recording scripts live beside the content (`scripts/tutorials/record/<slug>.ts`), so a clip is
  re-recorded with one command after the page changes (`npm run tutorials:record -- <slug>`).
- Stored in R2 under `tutorials/` (10 GB free, no egress fees; ~100 MB is ~1% of it), served by
  `/api/tutorials/video/<name>` → a signed link, cached by the browser. Upload with
  `npm run tutorials:upload` from Harel's PC (it needs the real R2 keys, so Harel runs it or OKs it).
- What can't be recorded locally: anything inside Onshape itself (the panel runs in Onshape's
  window; no Onshape locally, by rule) and real 3D models (sandbox models stand in). Those steps
  get annotated stills of our own pages, or Harel records them once and drops the files in.

## Execution (sessions)

1. **Framework (this session):** content types, the three pages, left-panel item, "?" button +
   popup + `helpTopic` map + `useHelpTopic`, search sections and matcher + tests, video player and
   route; two finished tutorials as the bar for the rest (one Build, one CAD).
2. **In parallel with 1, its own session:** demo seed + recording harness (cursor, captions, zoom,
   phone / PC, MP4 + poster, upload script) + one pilot clip.
3. **5 writing sessions in parallel, one per group of categories**, cut from this branch: Getting
   started + Team; BOM + Assembly; Onshape + CAD page; To Fab + Ordering; Inventory. Each writes
   its folders' tutorials (text, clip ids, `shot` notes, `help` patterns), its own search test file,
   and adds `useHelpTopic` to the windows it owns. Onshape + CAD also writes the Claude in Chrome
   prompts for clips inside Onshape. Recording scripts come in step 4, on the finished harness.
4. **One recording session:** runs every recording script one after another (they change local
   data, so not in parallel), checks each clip, fixes the scripts that break.
5. **Review (this session):** read every tutorial for one voice and accuracy against the code,
   check phones and dark theme, typecheck / lint / tests, then **one push** (Actions minutes).

Cost: nothing new. No new services; R2 use stays far inside the free tier; no database reads.
