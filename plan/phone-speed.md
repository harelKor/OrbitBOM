# Speed on phones (2026-12-21)

From `plan/audit-2026-12-20.md` §1.3 (PERF-7, X-5 in `plan/audit-2026-11-25.md`). The shop runs the
app on phones over shop Wi-Fi; two costs were left: every page shipped the heavy windows' code, and
every − / + tap re-rendered the robot's pages on the 1-OCPU server and sent them back.

## Plan

1. **Baseline.** `next build` once, each route's first-load JS recorded below. Next 16 dropped the
   "First Load JS" column from `next build`, so `scripts/first-load-js.mjs` works it out from the
   build: the root main files plus every chunk the route's layouts and page list in its client
   reference manifest (polyfills left out: modern phones skip them). gzip at level 9, so it's close
   to (a little under) what Caddy sends.
2. **PERF-7, no re-render per tap.** A save that only steps counters (`add` / `addAt`,
   `isCounterOnly` in `lib/parts/changes.ts`) and asks for it (`updatePart(id, changes, { quiet: true })`)
   skips `revalidatePath`. The page's shared save, `usePartSave` (`components/bom/usePartSave.ts`),
   asks for it on counter taps and refreshes the page once (`router.refresh()`), 700 ms after the
   burst's last save answered. Its promise ends with that refresh, so the page's `useOptimistic`
   counts stay on screen until the fresh page replaces them (React keeps optimistic state while any
   action is pending): no flicker back. Used by To Fab, Factory / 3D printing, the BOM pages, the
   Assembly parts page and Post Processing. Everything else (status changes, bulk edits, MCP, other
   callers of `updatePart`) revalidates as before. Other members are unaffected: the server's data
   cache follows `data_versions`, so their next navigation or refresh reads the new counts, as before.
   A new counter on a page (typed counts on To Fab cards) only has to save through `usePartSave`.
3. **X-5, windows off the shell.** The part window (`PartDetails`, which brought the drawing editor
   and three.js) and the item window's body (`InventoryWindow.tsx`: item form, devices panel,
   location picker, shop map, history…) are `React.lazy` chunks behind the same providers. (Plain
   `lazy` + `Suspense` rather than `next/dynamic`: `next/dynamic` wraps its own Suspense whose
   placeholder gets no props, and the part window's placeholder needs the part's name and the close
   button.) The placeholder is the window itself with "Loading…" (the item window's frame and title
   show at once). `warmUp` (`components/ui/warmUp.ts`) fetches each chunk in idle time 2.5 s after a
   page that can open it is up (skipped on Save-Data), so the first open rarely waits and every
   later one is instant. Also `LazyDrawingEditor`: `PartCard → DrawingPreview → DrawingEditor →
   AddViewWindow` pulled three.js into To Fab, Factory, Review and the order lists.
4. Check: production build, numbers below, a quick look that the part and item windows open.

## First-load JS per route, KB gzip

Before = `ef38a34` (main on 2026-12-21), after = this branch. The (app) shell alone went from 516 to
199 KB gzip (1,790 → 643 KB of JavaScript to parse).

| Route | Before | After | Saved |
| --- | ---: | ---: | ---: |
| `/` | 516 | 199 | −317 |
| `/_global-error` | 129 | 129 | 0 |
| `/_not-found` | 142 | 142 | 0 |
| `/ai-logs` | 517 | 200 | −317 |
| `/cots` | 516 | 199 | −317 |
| `/cots/[list]` | 559 | 367 | −192 |
| `/cots/history` | 520 | 203 | −317 |
| `/dev/assembly` | 572 | 382 | −190 |
| `/dev/bom-groups` | 147 | 147 | 0 |
| `/dev/cad-review` | 548 | 282 | −266 |
| `/dev/drawing` | 491 | 334 | −157 |
| `/dev/shop-map` | 170 | 170 | 0 |
| `/dev/viewer` | 246 | 246 | 0 |
| `/inventory` | 552 | 280 | −272 |
| `/inventory/c/[category]` | 552 | 280 | −272 |
| `/inventory/condition/[conditionId]` | 552 | 280 | −272 |
| `/inventory/item/[itemId]` | 520 | 249 | −271 |
| `/inventory/lending` | 525 | 209 | −316 |
| `/inventory/lending/pick` | 552 | 280 | −272 |
| `/inventory/location/[locationId]` | 516 | 199 | −317 |
| `/inventory/scan-test` | 523 | 205 | −318 |
| `/inventory/short` | 516 | 199 | −317 |
| `/login` | 209 | 209 | 0 |
| `/members` | 518 | 201 | −317 |
| `/onshape/connect` | 142 | 142 | 0 |
| `/onshape/panel` | 320 | 320 | 0 |
| `/onshape/panel/comments` | 171 | 171 | 0 |
| `/onshape/panel/geometry` | 149 | 149 | 0 |
| `/onshape/panel/insert` | 402 | 403 | +1 |
| `/pending` | 142 | 142 | 0 |
| `/profile` | 519 | 201 | −318 |
| `/reviews` | 516 | 199 | −317 |
| `/robots/[robotId]` | 586 | 504 | −82 |
| `/robots/[robotId]/assembly` | 598 | 433 | −165 |
| `/robots/[robotId]/assembly-parts` | 518 | 234 | −284 |
| `/robots/[robotId]/cad-review` | 582 | 337 | −245 |
| `/robots/[robotId]/cad-review/robot` | 516 | 199 | −317 |
| `/robots/[robotId]/fab` | 550 | 324 | −226 |
| `/robots/[robotId]/factory` | 516 | 199 | −317 |
| `/robots/[robotId]/factory/[factoryId]` | 543 | 316 | −227 |
| `/robots/[robotId]/inventory` | 526 | 211 | −315 |
| `/robots/[robotId]/main` | 516 | 199 | −317 |
| `/robots/[robotId]/printing` | 516 | 199 | −317 |
| `/robots/[robotId]/printing/[printerId]` | 543 | 316 | −227 |
| `/robots/[robotId]/review` | 524 | 283 | −241 |
| `/robots/[robotId]/systems/[systemId]` | 582 | 500 | −82 |
| `/robots/[robotId]/systems/[systemId]/cad-review` | 516 | 199 | −317 |
| `/robots/new` | 518 | 200 | −318 |
| `/settings` | 534 | 236 | −298 |
| `/tutorials` | 624 | 306 | −318 |
| `/tutorials/[category]` | 518 | 200 | −318 |
| `/tutorials/[category]/[slug]` | 519 | 201 | −318 |

## Checked

- Local site: three quick "+" taps on a To Fab card sent three saves and one page refresh ~700 ms after
  the last; the count never went back. The part window and the item window open with their contents.
- Still heavy (not in this change): the robot dashboard and the system page (~500 KB) load the 3D
  viewer up front, and To Fab still carries `BatchLayoutDialog` + the nester and `cots/[list]`
  `BatchCard` through `collageGrid` (X-5's other items).
