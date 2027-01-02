@AGENTS.md

# OrbitBOM (shown to users as OrbitParts)

FRC team 1690's BOM, To Fab and inventory app, modelled on FRCBOM and linked to Onshape. Owner:
Harel. Live: https://orbitparts.duckdns.org. Next.js 16 (App Router, Cache Components off,
`src/proxy.ts` instead of middleware), React 19, Drizzle + node-postgres on Postgres on our own
server, Google sign-in through Supabase Free (Mumbai), Cloudflare R2 for files, hosted on the team's own Oracle Cloud
Always Free VM in Mumbai (see Hosting below; not Vercel any more), vitest.
Everything must stay on free tiers. Members also drive it from their own Claude through the MCP
server (`/api/mcp/<token>`). New to the code: `docs/overview.md` (glossary, roles, page map);
latest review, what's still open and the current work brief: `plan/audit-2026-12-20.md` (§5);
the full audit before it: `plan/audit-2026-11-25.md`.

## Working with Harel

- Ship straight to `main`: commit, push. The "Deploy" workflow (`deploy.yml`, the only one on
  push) runs lint, typecheck and every test, builds once, applies new migrations, then switches the
  server over (~5 min; check with `gh run list --workflow deploy.yml`). A red check deploys
  nothing, so a push isn't done until that run is green. No branches or PRs unless he asks.
  Pushes touching only `plan/`, `docs/`, `*.md` don't run it; a newer push cancels an older run's
  checks. The repo is public (Harel, 2026-12-24), so Actions minutes are free, and everyone reads
  what's pushed: no audits listing open holes, neutral messages on security fixes. If runs fail to start
  ("spending limit", 2026-11-16, when it was private), deploy from Harel's PC: `docs/runbook.md` → "Deploy from a PC".
- Everything must cost nothing. Before any new cloud resource or plan change, check it's inside
  the free tier and say so; he asked to be sure he pays nothing.
- Build what he asks for (or what blocks real use), nothing optional. Big features: post the plan,
  wait for his go. Reply with results, what to check and blockers, not CI/deploy chatter.
- Live data changes (bulk renames, seed routes, deletes on production) only after his OK.
- He sometimes pastes secrets: never repeat or use them; tell him to rotate.

## Commands

- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm test` (unit only)
- `npm run test:db`: every test, database ones included, against CI's Postgres 17 in Docker (port
  54329); `-- <path>` for some files, `-- --down` to stop it. Run before pushing anything that
  touches the database. Every test passes on `main` (since 2026-11-14); a failing one blocks the
  deploy. A fresh test database holds only the inventory categories migrations add (one is a
  sheet one), not `DEFAULT_CATEGORIES`: a test needing a category creates it.
- Schema: edit `src/db/schema.ts`, `npm run db:generate`, rename the file to a readable name
  (and its `tag` in `drizzle/meta/_journal.json`), add `ALTER TABLE "x" ENABLE ROW LEVEL SECURITY;`
  for a new table, commit. Next migration: 0166. Migrations reach production before the code and
  a rollback runs old code on the new schema, so expand → contract: add columns/tables in one
  push; drop or rename one only in a later push, once no deployed code reads it.
- Local site: README "Local development" (local Supabase in Docker, "Dev sign-in" button; Onshape
  and R2 deliberately unset). Never point local dev at production.
- On Harel's Windows PC, Docker and `gh` aren't on the Bash PATH: run them from PowerShell, or
  `"/c/Program Files/GitHub CLI/gh"`.

## Hosting (own server since 2026-11-07)

Vercel Hobby's 4 Active-CPU-hours a month ran out and paused the site (2026-11-06), so it moved.
Details and commands: `docs/runbook.md` → "The server"; files in `deploy/`.

- Site: https://orbitparts.duckdns.org (DuckDNS → the VM's IP). Live VM `orbitparts`, IP
  80.225.254.7: Oracle's free Ampere `VM.Standard.A1.Flex`, 1 OCPU / 6 GB (ARM, aarch64; got on
  2026-11-07 after the retry script), Ubuntu 24.04, Caddy (HTTPS) → Next's standalone `server.js`
  on 127.0.0.1:3000 as systemd service `orbitparts`. Admin SSH from Harel's PC:
  `ssh -i ~/.ssh/orbitparts_admin ubuntu@80.225.254.7`; logs `sudo journalctl -u orbitparts -f`.
- Spare VM `orbitparts-micro`, 130.210.0.82 (free AMD E2.1.Micro, x86, 1 GB + 2 GB swap): the
  first home, set up while the data was on Supabase. **Never just point DuckDNS at it**: it would show
  Supabase's copy, frozen on 2026-12-24, and take people's work into it. It needs the newest backup
  loaded first: `docs/runbook.md` → "The spare VM".
- Deploy: `.github/workflows/deploy.yml` runs `next build` on GitHub (the VM is too small), uploads
  the bundle, `deploy/release.sh` extracts it to its own `releases/<sha>.<time>`, swaps
  `/opt/orbitparts/current`, restarts, and rolls back to the release that was live if `/api/ready`
  (database answers, the bundle's migrations applied) doesn't answer 200 in 90 s.
  `next.config.ts` has `output: "standalone"` and unoptimized images.
- Env vars live in `/opt/orbitparts/shared/.env` (systemd EnvironmentFile), not Vercel. A new one:
  `printf '%s' "$V" | ssh … "sudo -u orbit /opt/orbitparts/bin/set-env KEY"` (or `--generate`),
  then `sudo systemctl restart orbitparts`; Harel enters real secrets with
  `bash deploy/enter-secrets.sh 80.225.254.7 KEY…` (Git Bash). `NEXT_PUBLIC_*` are baked in at
  build time, so they are also GitHub secrets. Writing GitHub secrets is blocked for Claude: hand
  Harel the `gh secret set` command. Supabase's address (sign-in only) comes from
  `PRODUCTION_DIRECT_URL` via Actions → "Server env". Harel keeps an encrypted copy of `.env` off the
  server (`deploy/env-copy.sh`; never run it or read `.env` for him).
- **Database: on the live VM since 2026-12-24** (Harel, to get off Supabase's 5 GB of traffic a month):
  Postgres 17, 127.0.0.1 only, database `orbitparts`. Supabase only signs people in; its old copy is
  frozen at the move. `SUPABASE_DIRECT_URL` in `.env` = moved (`src/db/home.ts`); the Deploy workflow
  migrates through SSH. The way back (`deploy/move-db.sh back`), a psql, and hourly backups (only once
  the season starts): `docs/runbook.md` → "Move the database". A backup becomes the live database with
  `deploy/move-db.sh restore` ("Go back to a backup", "A new server"). Deploy saves a copy to R2
  before migrations and stops if it can't.
- Scheduled work: systemd timers on the VM (`vercel.json` is deleted). The old Vercel project
  `orbit-bom` is emptied (no env vars, no Git link, no deployment since 2026-11-06; checked
  2026-12-20) and only waits to be deleted. Daily `orbitparts-keep-alive.timer` (06:00 UTC) calls
  `/api/cron/keep-alive` (JSON backup, storage recount, prunes; 500 when a step failed);
  `orbitparts-backup.timer` (01:30 UTC) runs `deploy/backup.sh`: `pg_dump` 17 of the whole
  database → R2 `backups/sql/` (14 daily + 8 weekly; also `before/` and `hourly/`). A new cron = a new timer in
  `deploy/setup.sh` (and on the VM); its route checks `cronAllowed(request)` (`src/lib/cron.ts`).
  The bundle carries `deploy/backup.sh`, and `/opt/orbitparts/bin/backup` runs the live release's copy; units,
  `bin/move-db` and `bin/set-env` change only with `setup.sh` (bump `SETUP_VERSION`: Deploy warns while the server is
  behind). Weekly `orbitparts-drill.timer` (`move-db.sh drill`) → `shared/drill.json` → health `restoreDrill`.
- Alerts: `/api/cron/health` answers 503 (database down or > 80%, migrations out of step, a
  backup > 26 h old) for an UptimeRobot monitor; `docs/runbook.md` → "Alerts", restore drill in
  "Restore the database".
- No serverless limits: `maxDuration` is ignored and requests can run long, but it's one small
  shared machine: keep heavy CPU/memory work (big meshes, layouts) in the browser or chunked.
- R2's CORS policy must list the site's origin (browsers load 3D files and upload straight to
  R2); a missing origin shows as "The 3D model couldn't load".
- Oracle: free account (not Pay As You Go), home region Mumbai. Quota policy "pay" caps compute
  at the free shapes (A1 2 OCPU/12 GB in total, one E2 micro); 1 OCPU / 6 GB of A1 is still
  unused. Free VMs that look idle for 7 days can be stopped by Oracle: Postgres holds 1 GB in huge pages (`deploy/database.sh`, 2026-12-28)
  to stay above their 20% memory line; if the site is down, start
  the instance in the console. Mumbai is usually out of A1 capacity: `~/.oci/grab_server.py` on
  Harel's PC (OCI API config in `~/.oci/config`) retries a launch about once a minute, which is
  Oracle's rate limit. Moving to another VM: `docs/runbook.md` → "A new server" (data
  before Deploy, DuckDNS last).

## Rules

- The BOM, inventory and Onshape behaviour copy FRCBOM; don't redesign them.
- Fixed lists live in `src/config/` (statuses, machines, materials, refresh, `onshapeBudget.ts`).
  Edited on `/settings` instead: inventory categories and their fields (`inventory_categories`,
  seeded from `src/config/inventory.ts`), locations, conditions, base materials.
- A BOM part's material is an inventory item (`material` = its name, `inventoryItemId` = its id).
  Pickers read `useMaterials()` (client, fetched from `/api/materials`) or `listMaterialGroups()` /
  `listRawStock()` (server): Raw Stock categories first. `MATERIALS` only feeds inventory "BOM
  material" spec fields and 3D colours.
- Status always comes from `computeStatus` in `src/lib/status.ts` (`isDone` there too).
- Database access only on the server through Drizzle (`src/db`). RLS is on with no policies, so
  the browser's Supabase key can't read tables.
- Onshape tokens and keys never reach the browser. Never call Onshape while rendering a page.
- Roles: modes edit (admin) / cad / build / none and capabilities (work, draw, review, sync,
  classify, shape, manage) in `src/components/shell/mode.ts`. Every server action and route checks
  them itself (`requireMember` / `requireCapability` / `requireAdmin` in `src/lib/auth.ts`,
  `src/lib/mode.ts`; status rules through `statusChangeDenied`).

## Where to make a change (use these, don't write around them)

- Part edits: `planPartUpdate` (`src/lib/parts/changes.ts`) + `applyEachPartChanges` /
  `applyPartChanges` (`src/lib/parts/apply.ts`): locks the rows, writes `part_history` under one
  batch (undo, Recent actions, AI log revert depend on it). Pass `tx` to join a transaction.
  Counters send `add: { field: ±n }`, never a total.
- Stock: `moveStock` / `setStock` / `editPieces` / `editVariants` (`src/lib/inventory/moves.ts`,
  row locked, move logged). New items: `createItem` (`src/lib/inventory/create.ts`).
  Variants (2026-11-24): `inventory_items.variants` (jsonb, maths in `src/lib/inventory/variants.ts`)
  = the item in several conditions; `in_stock` is the counting ones' sum (a condition with
  `uncounted`, Defective, counts toward nothing); moves carry `variant_id`. None on Raw Stock or PC
  stations. Conditions' `only_for` (groups / categories) limits pickers (`conditionsFor`).
- Deleting a robot, system, manual part, item, assembly step or sub-assembly: `deleteToTrash`
  (`src/lib/trash.ts`) so it shows in Settings → Recently deleted for 30 days (`also`: rows of other
  tables in the same entry; `arrays`: ids taken out of a uuid[] like `step_refs`, put back on
  restore; R2 files in `fileKeys` go only at the purge).
- Onshape: `onshapeClient(memberId, baseUrl, { background })` (`src/lib/onshape/client.ts`) counts
  every call against the team budget (`src/config/onshapeBudget.ts`, `onshape_usage`); automatic
  work (thumbnails, previews) passes `background: true` so it stops first.
  The year is 25,000 calls (Harel, 2026-12-24), paced by season weights (`SEASON`; January most, unused
  days roll forward up to `MOST_A_DAY`; the year renews about 6 August, `RENEWS_ON`, not 1 January; CAD week 16-23 January is about 890 a day; Profile has "Allow 300 more today"). The last 2,000 are only for `priority: true` (Update BOM / CAD), from
  1 March. A member's limit is the team's. After a 402 nothing is sent for an hour (`quotaUsedUp`).
  `checkSystem`'s `priority` = a member asked for it; `force` = read again even if nothing moved.
  A member with no Onshape account works through an admin's who shares theirs (`members.shares_onshape`, a button on Profile; Harel,
  2026-12-29): `onshapeAccount(member)` (`src/lib/onshape/account.ts`) at the route, for files, shapes, drawings and a batch's layout in
  Onshape. Update BOM / CAD, renames, inserts and links take the member's own.
- Versions: `src/lib/versions/` (check → draft → commit; `checkSystem` re-checks under a lock).
  A system with `followVersions` is read at its CAD document's newest Onshape version (no
  Manufacture document). The panel's Update system = Update BOM (commit makes Onshape's
  "V<next> BOM release" version, `onshapeName.ts`; "Update 3D views" checkbox) and Update CAD;
  a Basepart has Update Basepart. Both: check → Commit window (`cadDiff.ts`, `CadCommitWindow`) →
  commit (`cad.ts`, `cad_updates` with `model`: a new version or a sub-version "V12 v1"; pins
  `systems.model_ref` / `basepart_model_ref`). The CAD page shows the Final's or the Basepart's
  own tree. BOM pages (dashboard / system 3D, part pictures, part windows, Assembly) show the **BOM
  model** (`?model=bom`, `robot-model:<id>:bom`): each system at its current BOM version
  (`bomModelRef`), built with the Final by `buildModel` and sharing its plans, so Update CAD never
  shows on the BOM before Update BOM (Harel, 2026-11-18). A check whose only changes are same
  shapes in newer references commits them as a version of its own (`SAME_SHAPE`); a part whose new
  shape Onshape didn't send is listed, never taken unseen.
- Basepart and Final (2026-11-12): `systems.assembly_url` / `robots.main_assembly_url` are the
  **Final** (the only BOM source). The **Basepart** (`basepart_url`, `basepart_kind` partstudio |
  assembly, `basepart_studio_url`, `basepart_sketches`) is 3D and comments only: synced from the
  Onshape panel in a Part Studio (`&kind=partstudio` extension, `src/app/onshape/panel/`), then
  replaced by the assembly in the same document. Two models per robot: `buildRobotModel(…, kind)`
  (`robot-model:<id>` and `robot-model:<id>:basepart`), `?model=basepart` on `/api/robots/<id>/model`
  and on pages (Basepart | Final toggle, `ModelToggle.tsx`). Comments carry `model`.
  The panel home's Unsync (`unsyncFromOnshape` in `panel/actions.ts`, 2026-12-20) clears a Final or
  Basepart link (a robot's own: admins); parts, history and versions stay, the 3D is rebuilt
  without it, or dropped when nothing is left (`dropModelIfEmpty`).
- Geometry sketches: chosen in the panel (`GET /api/onshape/sketches`), fetched per Part Studio
  revision into R2 (`src/lib/onshape/sketches.ts`, format `src/lib/model/sketch.ts`), drawn by
  `src/components/viewer/sketches.ts` as face-less PartMeshes (Shift+H, isolate, measure; picked by
  screen distance in `picking.ts`). Hidden at first on the Final model.
- Onshape calls (plan/onshape-calls.md): every flow logs `onshape calls flow=… total=… <kind>=n`
  (`logCalls`). Answers about a Part Studio are kept under its revision (`src/lib/onshape/studioRevs.ts`:
  shape fingerprints, `partsList.ts`); the 3D model is planned per system and rebuilds only the
  ones that moved. Part / system / robot pictures are drawn in a CAD member's browser from the
  3D meshes (`src/components/viewer/pictures.ts`, `/api/robots/<id>/pictures`), never fetched
  from Onshape; `thumbnailRev` is "g" + a hash of the part's mesh.
  Update cost window (Harel, 2026-12-19): Update BOM / CAD / Basepart and the BOM page's Update
  System open `UpdateCostWindow` first: a free range from what's stored (`versions/updateCostMath.ts`,
  `GET /api/onshape/update-cost`), and "See exact count", which reads the check's first steps and
  keeps them for it (`versions/updateCost.ts`, `onshape/peek.ts` in memory, element lists under the
  microversion). Adjust the maths against the `flow=check-…` log lines.
- CAD (was "CAD Review"): `/robots/<id>/cad-review` is the whole robot on
  `src/components/review/ReviewScreen.tsx` (page wrapper `cad-review/CadReview.tsx`); a system's
  Isolate scopes it to that system (`?system=<id>`). The old `/cad-review/robot` and
  `/systems/<id>/cad-review` URLs redirect there. Comments with no system are on the whole robot. Comments: `src/lib/reviews/comments.ts` (anyone adds,
  CAD ticks, `members.isMentor` approves/rejects); version tree `src/lib/reviews/tree.ts` from the
  kept Onshape version list (`src/lib/versions/docVersions.ts`) and the BOM versions. No calls.
  Versions (plan/cad-versions.md, 2026-11-17): a tap on a tree version draws it from its kept
  snapshot (`model_snapshots`, `src/lib/model/snapshotStore.ts` / `snapshots.ts`, old ones built
  once on request), coloured by what changed since the version before (`versionDiff.ts`, in the
  browser); ⋮ = Compare (both drawn, slider fades them), Commit window, Delete version
  (`deleteVersion.ts`: OrbitParts only, a BOM version's part states fold into the next one). The
  whole robot's own versions: `robot_versions` (Create version).
  Comment rework and Design Reviews (plan/cad-design-review.md, 2026-11-18): Add comment floats
  over the 3D view (`Dialog` `floating`); a comment's `anchor` is the face / edge / corner picked
  (`src/lib/reviews/anchor.ts` signatures, found again on newer meshes; `viewer/anchors.ts`), its
  part tag frames it close up and picks it; 3D tags are author bubbles (`viewer/pins.ts`, popup
  `CommentBubble`) shown by the ☐ beside "Comments". Add comment folds from its title and resizes (`SizeTitle`); each linked edge
  has its own × (`dropAnchor`); a comment's version tag highlights its version in the tree
  (`VersionContext.lit`) (Harel, 2026-12-24). A comment on a picked part goes to
  the system that copy is drawn in (`lib/reviews/partSystem.ts`; the BOM row only when the model can't say). "Add comment here" links the very edge under the pointer (`MenuAt.pick`). In the Onshape
  panel a part tag opens the system in 3D with it highlighted (`panel/comments/CommentView3D.tsx`, 2026-12-24). A tag's
  picks are bright green and bold (`MeasureLayer.link`); picks by hand stay orange. Design Reviews: `design_reviews`,
  `src/lib/reviews/designReviews.ts` (admins start / finish, one open per robot, new comments in
  its scope join it), UI `src/components/review/DesignReviews.tsx`. Sandbox: `/dev/cad-review`.
  Claude comments (Harel, 2026-12-29): any Claude session writes them through MCP `add_review_comment(s)` /
  `reply_to_review_comment` (skill `/cad-comments`); `ai_name` on the row makes it Claude's (`lib/reviews/claude.ts`:
  name, picture, bold / bullets / links; shown by `CommentText`), the author stays the member who asked. With a part and
  no pin it takes the part's middle (`partPoint.ts`). `as_member` = a member's dictated words.
  The whole 3D view as data (camera, hidden / isolated, section, edges, colours):
  `src/components/viewer/viewState.ts`, in the URL hash (`#v=`) and on each comment with its pin
  (`pins.ts`, assembly mm). The view cube's menu has Quality (`viewer/quality.ts`: pixel ratio,
  silhouettes, reflections; per device) and Edges instead of Onshape's render modes, and no Named
  views (Harel, 2026-11-19); `named_views` / `src/lib/reviews/namedViews.ts` are unused, to drop.
- 3D views (every viewer: CAD pages, BOM pages, part windows, Commit window): `ModelCanvas`
  (`src/components/dashboard/ModelCanvas.tsx`), tools in `src/components/review/ViewerToolbar.tsx`,
  picking / measuring maths in `src/lib/model/topology.ts`, `measure.ts`. Being reworked to work
  like Onshape: see "Work in progress" below.

## Work in progress

- **Hebrew mode** (plan/hebrew-mode.md, built 2026-12-20): an English / עברית switch in
  Appearance that turns all of the app's own text Hebrew (Harel: "switch everything to hebrew in
  that mode"). One word list (`src/config/hebrew.ts`, `exact` + `patterns`, matcher
  `src/lib/hebrew/translate.ts`) and a translator (`src/components/shell/Hebrew.tsx`) that edits
  text nodes and title / placeholder / aria-label in place once React has hydrated them, and puts
  the English back when it's turned off. Team data (part, item, system, robot, category, zone and
  people's names, notes, comments, steps) is marked `translate="no"` and never translated; the
  layout stays LTR. Each tutorial has a Hebrew copy beside it (`<slug>.he.ts`): **a new or
  edited tutorial → update its `.he.ts`** (and its category's `he.ts`; `he.test.ts` checks). Text that never reaches the DOM
  (`prompt()`, `window.confirm`) goes through `he()`. Read that note before touching it.
  **A new UI string → add its Hebrew to `src/config/hebrew.ts`** (a sentence with a number or name
  is a pattern: `{n}` number, `{x}` kept, `{t}` looked up); a new place that shows team data →
  `translate="no"`. `npm run hebrew:missing` lists what's left.
- **CAD 3D viewer rework** (2026-11-10/11): done. Mates (S8, 2026-11-18, plan/cad-mates.md): the
  model build reads Onshape's mates, groups and limits (`src/lib/model/mates.ts`), the browser moves
  them (`kinematics.ts`, `motion.ts`: left-drag a part; each mechanism's base is the part Onshape
  fixes; Move / explode by rigid set; no "Move along" item, Harel 2026-11-18). `plan/cad-3d-viewer.md` has what shipped (Progress table) and the briefs. The
  viewer lives in `src/components/viewer/` (one module per area; `SceneTools` is the API). Rule
  (Harel, 2026-11-11): the 3D view copies Onshape's assembly view unless he decided otherwise
  (kept: hover blue / picked orange, Shift+Y brings back the hidden part under the mouse, Space
  drops the newest pick, no parts list, no Hide others / Zoom to). Test 3D changes on `/dev/viewer`.
- **Design check** (plan/design-check.md, 2026-11-13): the CAD page's panel; runs in the CAD
  member's browser on the loaded model (`SceneTools.checkParts`, `showOverlap` for the red), maths
  in `src/lib/check/`, UI `src/components/check/`, saved in `design_checks`. Weight, frame
  perimeter, interference, connections, screw access, plates, printed parts, plate stress test,
  Gemini write-up; MCP `get_design_check`. Try it on `/dev/viewer`.
- Assembly page (`/robots/<id>/assembly`, plan/assembly-guides.md): opens on the robot's own step
  column (Harel, 2026-12-20: no page of system boxes); places are robot → system → sub-assembly
  (`Place`, `src/lib/assembly/groups.ts`). Robot steps have `system_id` null + `robot_id`; kind
  `system` (`system_ref`) stands for a whole system as kind `sub` does for a sub-assembly. Sub-
  assemblies are made by the team as steps, not from part numbers (Harel, 2026-12-20): "+ Sub-assembly
  here" in a system's column is a kind `sub` step whose editor holds the sub-assembly's name and parts
  (`saveStep`'s `sub`); `assembly_subs` (code `n1`, `n2`…) + `assembly_sub_parts` (one per part key
  per system, `src/lib/assembly/subs.ts`); deleting that step deletes the sub-assembly with its steps
  (`dropSub`). MCP `edit_sub_assemblies` does the same. The top 3D's hover only names the group.
  Single copies (Harel, 2026-12-21): a step's `part_keys` / an `assembly_sub_parts.part_key` is a part
  (every copy) or `<key>#<copy>` (one copy), the copy being the placement's occurrence id `o` (hash of
  its Onshape path, `occurrenceId` in `model/build.ts`; numbered `n1`… in a model built before it).
  Helpers `src/lib/assembly/copies.ts`; step views draw a `splitModel` (a mesh per copy, `split` in
  `viewer/load.ts`): a tap takes one copy, Shift-click / the list's All every copy, "+1" the next. Every length of a standard screw shares one
  part key: `assembly/copySizes.ts` tells a copy's own BOM part by its mesh's size (`AssemblyData.copyPart`). Steps and ticks in
  `src/lib/assembly/steps.ts` (CAD writes with `instruct`, any team member ticks with `work`), page
  logic in `src/lib/assembly/view.ts` (`piecesModel`: each step's parts from its own system's
  copies), UI in `src/components/assembly/`. `/dev/assembly` = sandbox.
  Step pictures (plan/assembly-steps.md, Harel 2026-12-25): each step's (`Steps.tsx`)
  `guide` (jsonb, `src/lib/assembly/guide.ts`, pure: pictures with camera, slides, labels, cut, see-through; tools;
  check; right / wrong; Hebrew and English) drawn by `components/viewer/shots.ts` (`shot`, `shotTime`, `wayOut`,
  `still`) from the kept model, no Onshape calls. A picture's still is drawn in the CAD member's browser and kept
  in R2; a weak phone starts with the stills. Cards start closed; a press on the header opens or closes one, no "Critical step" (Harel, 2026-12-26). Editor tabs = `PictureEditor.tsx`. No torque, Loctite,
  print page or full-screen building mode (Harel). The steps are cards read by
  scrolling, like LEGO instructions, never one at a time behind buttons (`StepCard.tsx`: the picture nearest the middle is
  live 3D, the rest stills). It plays the step as one film through its pictures (`StepFilm.tsx`, timing `lib/assembly/film.ts`,
  drawn by `film` / `filmTime` in `shots.ts`): parts wait in the step's parts tray and fly in one by one (the dark floor and hex key are `viewer/bench.ts`), a hex key turns the
  screws; orange = going in now, the rest in CAD colours (mode "build"). A new look for the stills = bump `LOOK` in `guide.ts`. Parts not there yet are `leaveOut` (`visibility.ts`), never outlined under the mouse; right-click → Ghosts shows them (`GhostsPopup`). `Branches.tsx` holds only systems and sub-assemblies, never steps; `NextSteps` above the
  cards = what can be built now (Harel, 2026-12-26). A new write of `guide` goes through `cleanGuide`.
  Claude writes the first draft with `/assembly-steps` (`npm run cad -- steps`, MCP `draft_assembly_steps`):
  `assembly_steps.draft`, seen only with `loadAssembly(id, { drafts: true })` (`instruct`), approved on the page;
  `lib/assembly/check.ts` checks the order can be built. The order itself starts from `npm run cad -- order` (`lib/assembly/order.ts`,
  Harel 2026-12-29): the 3D taken apart outside first and read backwards, with sub-assemblies, screws and belts riding with their
  parts, and a why per step; `steps --check` adds ORDER advice against it. A step's `guide.warn` (Watch out) and `guide.why` (Why now),
  and a picture's `turn` (the film swings round with "Turn it over"). Each step's parts tray under its film (`Tray.tsx`): parts fly
  out of their tiles into place, fed by `watchFilm` in `shots.ts`.
  Build map (plan/assembly-build-map.md, Harel 2027-01-01: "the general structure is simple like before"): `assembly_steps.needs` = the earlier
  steps of its column a step waits for (null = nobody said: every one before it; only earlier ones are kept, `earlierOf`), which `ready.ts` and
  `opens.ts` go by; `job` (en / he) = what one pair takes to one bench. `lib/assembly/jobs.ts` (pure): a system's jobs = its sub-assemblies + the
  steps of one job name, what waits for what, each one's state, the lanes. Shown in `Branches.tsx` under the open system (`JobMap.tsx`); a system with no
  jobs looks as before. A picked job (`&job=<English name>`, state beside `at`) is the same page with only its steps; `column` in `Steps.tsx` = all of
  them, `list` = the shown ones, and numbers are always the column's. Needs come from the 3D (`needs.ts`, `npm run cad -- needs`); MCP
  `draft_assembly_steps` `plan` writes both on approved steps too.
  Reading (Harel, 2027-01-01): inside a job or sub-assembly one 3D view stays and plays the sentence on the reading line (`Reader.tsx`, `reading.ts`);
  a system's whole column keeps a film per card. The opening 3D is the build so far with a bar over all of it (`TopView.tsx`, `timeline.ts`); I'm free =
  `FreeWindow.tsx`, `free.ts`. "?" on a sentence = `assembly_asks` (`asks.ts`, `Asks.tsx`), closed by Fixed or by a save that changes that picture. What CAD changed
  since a step was drawn: `drawn_of` (`drawn.ts` pure, `drawnSave.ts`, from the kept 3D). New pictures of an approved step wait in `next_guide`
  (`proposePictures` / `settlePictures`; `withNext` shows them to CAD only): whatever reads or re-keys `guide` does the same for it.
  What's missing to start (plan/missing-to-start.md, 2026-12-24): each part's copies here and where the rest
  are (`lib/assembly/stock.ts`, loaded with `loadAssembly(id, { stock: true })`; Ready for QA isn't here yet),
  handed to the steps in build order (`ready.ts`: `makeReadiness`; `blockingParts` = the parts that
  hold up the most steps, for To Fab). Shown as `ReadyLine` and `PartsList` (every part under the
  step that takes it, or by where it is; `partsList.ts`); both say only name, amount and where it is, the rest is in a pressed part's `PartPeek`; a step's own is its parts tray, ticks kept on the device (Harel, 2026-12-26).
- Home (Harel, 2026-12-28): the Build Team gets Shop Fab, BOM, Inventory; the CAD Team BOM, CAD, Inventory (three tall cards on a PC); admins keep
  four. By `getMode()`, so an admin's Build / CAD preview shows theirs. Pictures in `public/apps/`.
- Take (Harel, 2026-12-27): `TakeButton` (`components/inventory/TakeWindow.tsx`) in item windows and on Scan's cards →
  `takeFromShelf` (`inventory/take-actions.ts`, `work`) → `lib/inventory/take.ts`. For a system it fills or adds an In Stock BOM
  line (`takePlan.ts`, pure) and leaves `in_stock` alone, as the count keeps what systems hold; for a team or "+ Else"
  (`lends.kind` "use"; "project" from Lent items' Lend to project, a project of the app or a name typed with "+ New project"; its card is tinted green) it's a lend, which does leave the count. "+ New prototype" only in a Prototypes project.
- Harel, 2026-12-27: Inventory's Show prices and Move sit on the heading's line (`InventoryView`); no spreadsheet
  import / export; no prices on the BOM (part window under `/robots`). A fab batch card has its status under its
  name, on the picture's bottom only in Work, and its Priority only while open.
- Part cards (Harel, 2026-12-27): the status is on the picture's bottom, between − and + (`ThumbStatus`, `count-btn`), the count on the name's line;
  "S-P" / "P-P" when the status is cut off (`ShortWhenCut`); a cloud is one line with "…" until pressed (`NoteCloud`), and a part to make again (red, `MakeAgainCloud`) starts with the reason, never the status again (Harel, 2027-01-02; `sentBackNote` in `lib/parts/sentBackNote.ts`).
  Reproduction / Secondary Production ask why (`StatusNoteDialog`, on a batch's menu too for the Build Team): `reason` joins each part's note on the server, a photo goes in `parts.note_photo` (`notes/photos/` in R2), opened by `PhotoButton` in the cloud through `/api/parts/<id>/note-photo`.
  "Ready for QA" is shown as "Ready QA": the saved name stays; a status shown on screen goes through `statusText` / `statusLabel`.
  A system page has no Ready QA section: those parts come first, each with a QA button (`qa/CardQa.tsx`).
- Scan 2 (Harel, 2026-12-31: "even if it means redoing everything"; plan/scan-2.md): it measures the part, it doesn't guess from
  looks. Three ways, each sure or saying it isn't: a code; the printed mat (`public/scan/mat-A4.pdf` / `mat-A3.pdf`, drawn by
  `scripts/scan-mat.ts` from `lib/scan/mat.ts`: change both together, and shops print it again); without the mat the tooth counter, and
  the AI once the camera is held still (`steady.ts`). The camera is `scan/Scanner.tsx`, shared by Inventory's Scan, lending's picking
  (`pick`), Unpack, the Pit and the Scan beside the search on every page (`components/scan/ScanAnywhere.tsx`, which also finds BOM parts).
  The mat: `lib/scan/` (pure, run in `mat.worker.ts`): `tags.ts` finds the markers (AprilTag 36h11), `pose.ts` the camera (sheet in mm,
  y up, so a point on the mat has y < 0), `cut.ts` the part by the sheet's own colour, `shape.ts` its outline and size, `size.ts` an
  item's fields as a size and how far off it is, `fit.ts` / `parts.ts` a robot part's 3D shape drawn as that camera sees it.
  `sight.ts` runs the live loop on a 640 px frame and the close look on the full one. A robot's part is always a list, never opened by itself.
  Items: rules in `src/lib/recognize/`: `reading.ts` (`matReading`; the counted teeth win over the size: a 47T never comes back as the 48T),
  `match.ts` (`fitItems`: `must` and a size more than `FAR` off rule out, the rest sorts; then the one question that splits what's left).
  Nothing may skip `fitItems`: the AI's answer goes through it (`joinAi`), and can't empty a list the size made. Window `scan/ScanAnswer.tsx`.
  Workers built by `npm run worker` (`public/scan/`, only `teeth-1.onnx` and the mats are in git): `mat`, `tips` (counts, our own small
  network), `codes`. A new network needs a new file name (devices keep the old one). Orbit blue light in `scan/hud.ts`, no how-to text.
  Robots' parts: `part_shapes`, a row per shape (the mesh's hash in `parts.thumbnail_rev`) with its sides in mm; which could be it is
  worked out from them, then their meshes are read (`/api/parts/shapes`, `/meshes`). Read in the idle time of a CAD member's
  computer after the part pictures (`components/viewer/partShapes.ts`), no Onshape calls. UI `components/scan/PartsFound.tsx`: every
  robot, Old ones too, or the one picked.
  Every scan is a row in `scans` (photo in R2, what was read, offered, picked; `keepScan.ts`, `lib/data/scans.ts`; keep-alive prunes):
  `/inventory/scan-test` shows the last ones and how often each way was right. Tune against those, never against made-up photos alone.
  `item_looks` and `part_looks` are no longer read: to drop in a later push. Sandbox `/dev/scan` ("On the mat", or a photo of your own).
- Scan's codes and Capture (plan/item-recognition.md): phones and laptops (`ScanButton.tsx`; a laptop's camera is shown mirrored). Barcodes
  go in the search box; our QR codes open `scan/ScanFound.tsx`; places have codes too (`stickers.place_id`, printed in Settings → Map).
  Capture shows `scan/ScanResults.tsx` as answers arrive: the AI's specs card (`/api/inventory/recognize`, Gemini free tier, `answer.ts`;
  its `quick` look asks Flash-Lite first), shelf matches (`shelf.ts`), search results (stores by name + Google Lens through Serper,
  `/api/inventory/lens`, `lens.ts`, 3 credits a search, 60 a day). Nothing opens by itself; each result opens the add window.
  The older teeth counter `src/lib/recognize/teeth.ts` is the fallback where the network can't run.
- Shop map (2026-11-14): places are `inventory_locations` rows: a zone (outline on the floor plan
  `config/workshopMap.ts`, colour, first-person picture in R2 `map/zones/`, `facing`) or a spot
  (`parent_id` = zone, `spot_x/y` its centre, `spot_w/h` its size, 0..1 of the picture, drawer / shelf /
  bin; its tag is the picture of the category most of its items are, 2026-11-17). Names stay for AI,
  search, history; the map never shows them. `src/components/map/` (`ShopMap` zoom → category icons
  → dive into the picture, `camera.ts` maths and the 2.5 s `findCam` flight, `FindButton` map icon,
  `SystemDrawerButton`), helpers `src/lib/inventory/places.ts`, edits `settings/mapActions.ts` +
  `components/settings/MapSettings.tsx` (Settings → Map), `systems.drawers` = a system's drawer
  per status. Sandbox `/dev/shop-map`. `GET /api/places` for pages without them.
  A zone with a 360° picture (`inventory_locations.panorama`, null = by shape, 3:1 or wider) is a
  first-person panorama (2026-11-20): `map/panorama.ts` maths (u / v of the picture, spots keep
  their 0..1 places), `PanoramaCanvas` (three.js cylinder, lazy), `PanoramaStage` (own gestures);
  in `ShopMap` the scene's cx / cy / s are where you look. A PC station whose room holds such a
  zone shows it in its window (`stationPanorama`, PCs at `inventory_devices.pano_x/y`).
  A 360° zone is a circle on the floor plan (`circleOf`). Spot kind `zone` (only on a 360°
  picture) is a door: `link_id` = the zone it leads to; tapping it walks there (`walk` in
  `ShopMap`); it holds no items.
- Box select (2026-11-17): every select mode (BOM, COTS, To Fab, Factory, Inventory) uses
  `useBoxSelect` (`src/components/ui/useBoxSelect.ts`): long press then drag, or a mouse drag;
  rows carry `[id^=part-]`, `[data-item]` or `[data-box-key]`. 3D: `picking.ts` (hold then drag on
  touch; `onBox` on `ModelCanvas` for Bulk edit).
- System page group cards (2026-11-21): `src/lib/parts/bomGroups.ts` sorts a system's parts into
  Bearings / Gears / Belts / Screws (by thread when big) / COTS / 3D prints / Shafts / Tubes / Box
  tubes / one per sheet (by material when > 3) / Not set up (a page with these boxes has no Type or Material filter, Harel 2026-12-28; the robot's All parts keeps both), and holds the Type dropdown's
  `matchesType` (All, COTS, In-house, In Factory); UI `src/components/bom/GroupCards.tsx`, sandbox
  `/dev/bom-groups`.
- Bought parts are their inventory item on the BOM (Harel, 2026-12-27): `itemOfPart`, `partTitle` and `partPicture`
  (`components/bom/types.ts`) give the item's name and picture, and the name (`ItemName`) opens the item's window; only order
  pages (`line` / `title`) link to the shop. "In Stock?" on a card is a cloud (`ShelfCoversPrompt` `cloud`). Add Manual Part's
  name box searches the inventory (`ItemSearch`, the shared `AddBox`: shelf, shops, Search the web; not Raw Stock): a picked or added item is the part, bought and linked. Sandbox `/dev/bought-parts`.
- Build Team fixes (Harel, 2027-01-01: "start building"; no shifts or workload in the app):
  Shelf: "We're out" (`OutButton`, `lib/inventory/out.ts` `runOut`) counts the drawer to 0 and orders at least one; Take works at 0 (asks the count
  first). Search and Scan say what's on the shelf, not what systems hold. Every order made from Inventory pushes kind `order`.
  Drawing on a phone: `SheetWalk.tsx` opens on a view and goes size by size (`lib/drawing/walk.ts`, pure); `ZoomStage`'s `controls` = + / − and double tap.
  What a drawing asks of the maker (taps, fits, countersinks, both faces, the sizes QA checks) is `lib/drawing/jobs.ts`, read through
  `GET /api/parts/jobs` (`useJobs`): Post Processing's chips, the Done window's "CAD checks", and "Before you press Start" on the CNC
  (`fab/BeforeStart.tsx`: by itself after "I'm on it" only when the parts have something special).
  Shop Fab: a part going on to its next machine says so with Undo and asks "In the Machining Box?"; To organise puts a whole drawer's parts away at once;
  the Done window has "Not made, undo", and a laser part with a pocket left (`hasPocketLeft`) starts on P-P. In Work a finished
  part or batch has one "Move stage" button (`StageButton`, Harel 2027-01-02) that opens it, never Move to QA / P-P first on the card.
  Issues: a spare of another version is shown and never taken (`wrongSpares`), Fixed needs what went in its place, the new part's owner is told once it's In Stock.
  Wiring: a cable made on the bench (`madeKey`) isn't one in the robot (`cableKey`). Pit: "came back" asks only for what was packed (`atStage`).
- Members, dates, search, Find it (Harel, 2027-01-02):
  `parts.status_at` = when the status last changed, set in `applyEachPartChanges` (and `orderRest.ts`): a new write of a status outside them sets it too.
  Batch cards show days as "29/12" (`LocalTime` `slash`); `PressDate` / `StatusDate` in `BatchCard.tsx`, the latter only where the card has room.
  Who released a part is on its 3D view (`bom/ReleasedBy.tsx`, `GET /api/parts/<id>/released-by`).
  Members: one line a member (`MembersView.tsx`), everything about one in `MemberWindow.tsx`; a new per-member button goes there, never on the line. Stats are
  pure in `lib/members/stats.ts`, read by `lib/data/memberStats.ts`: admins and mentors see everyone's, a member their own. Pictures: `members.photo_key` (R2, served by
  `/api/members/<id>/photo`), else Google's; Add pictures matches files to names in both alphabets (`lib/members/nameMatch.ts`, sounds in `lib/search/sounds.ts`).
  Never commit members' pictures or names.
  Search: words are understood in `lib/inventory/searchWords.ts` (synonyms in both languages, units, fractions, sounds, wrong keyboard; no AI); a new team word goes in
  its lists, with a line in its test. When nothing has all the words, the closest is shown and said so (`near`).
  Find it (`/inventory/find`, `lib/find/find.ts` pure, `find_plays`): five items a day, the same for everyone; points are counted on the server.
- Insert (2026-11-21, like FRCDesignLib): the Onshape panel's `/onshape/panel/insert` (From robot
  3D view, From shelf, Inserted here) puts parts into the open Part Studio (one Derived feature per
  source Part Studio and version) or assembly (instances), always at an Onshape version
  (`src/lib/onshape/insert.ts`, actions `panel/insert-actions.ts`, table `onshape_inserts`). A system with
  no CAD update is drawn and inserted at its BOM version (`newestCadVersionsOf`, `model/mix.ts`; 2026-12-24).
- Order pages (`/cots/released`, `/cots/order-list`, 2026-11-24): an item Inventory sent there
  (`parts.restock`) shows as the item itself (picture, name, shelf stock, Remove from orders →
  trash). The amount to order is `orderAmount` (`src/lib/cots.ts`): `parts.order_qty` typed on a
  card / row / cell (`OrderAmount.tsx`), else a restock card's item's live shortfall, else
  quantity − covered; the vendor cart, Copy list, the item window's Ordering, order history and
  receiving read it. Raw-stock names carry their size there only (`stockSize`). No-vendor parts by
  stock kind (`StockKinds.tsx`, `groupParts(…, { stock: true })`); carts of parts with no link have
  a member-given `cots_carts.name` and Copy list. A COTS part with no item whose order arrives
  (In Stock from an ordering status) becomes an item of its own, linked in the same batch
  (`itemForArrival` in `parts/apply.ts`; Raw Stock excepted; Harel, 2026-12-21).
  A made part whose typed material is added and ordered ("Add and order") gets COTS as Process 1, its own
  processes after it (`parts/buyFirst.ts`, Harel 2026-12-24): the material's card orders, the part's orders 0,
  and its "In Stock?" shows once the material is on the shelf. Picking a Raw Stock material that has run out does
  the same (`applyMemberChanges` in `parts/runOut.ts`, for members' edits; orders through `inventory/restock.ts`).
- A robot's Inventory page (plan/raw-stock-season.md, Harel 2026-12-24): the raw stock cards say how many pieces
  to order. `src/lib/fab/rawStock.ts` (pure, laid out in the browser): copies still to cut (`leftToCut`: a part has its
  material once its cutting starts; `fromOurStock`: not Zivudim, Beth El, prints) go on the shelf's pieces, then on
  what's on order (`stockOnOrder` in `inventory/restock.ts`), then on new ones. Order = `orderPieces` there.
  `?robots=both` shows a season's Robot A and Robot B together (`lib/robotPair.ts`; Robot B's systems Robot A doesn't
  have yet count twice).
- Lending (2026-12-04): Inventory → Lent items (was Lent to teams; also in the side menu) (`/inventory/lending`, box at the bottom of the
  Inventory home). `lends` + `lend_items`; logic `src/lib/inventory/lends.ts` (stock leaves as
  "lent" moves through `moveStock`, comes back per item as "returned", on the variant it came off),
  loaders `src/lib/data/lends.ts` / `lending.ts`, UI `src/components/inventory/lending/` (cards open
  like fab batches, `placeOf` in `fab/collage.ts`). Picking is `InventoryView`'s `lend` mode on
  `/inventory/lending/pick` (`?lend=<id>` adds to one); items wear an "N lent" tag (`item.lent`).
  A custom part (not on the shelf) is a `lend_items` row with no `item_id`, only a `name` and maybe a
  photo (`image_path`, inventory photo upload); the open card works like `BatchCard` (fold, outline,
  closes on an outside click); a tile's × is `removeLent` (back on the shelf if out). A returned
  row goes Back to lent with `lendAgain` (off the shelf again).
  Lend to us (2026-12-17): a lend with `lends.direction` "in" (`/inventory/lending/pick?to=us`, AddBox
  there for New item): its items come onto the shelf as "borrowed" moves and leave as "gave_back"
  (only what's there; the rest stays owed), amber "N borrowed" tag (`item.borrowed`). An item made
  for it (`lend_items.made_for_it`) asks keep at 0 or delete once all given back (`giveBack.ts`).
- Robot issues (plan/robot-issues.md, 2026-12-24): what broke, as a job with an owner, only on a robot in the
  Playing phase (`hasIssues`, Harel; the server checks it on every write). "This broke" is a button in the status menu,
  only once the part is in the robot (Harel, 2026-12-26; `components/issues/PartIssues.tsx`), page `/robots/<id>/issues` (Open / Closed / Lessons), table `robot_issues`.
  Rules `src/lib/issues/rules.ts`, every write in `issues.ts`, `brokenParts(year)` in `broken.ts` for other pages, loader
  `lib/data/issues.ts`. What goes in the part's place moves counts through the shared helpers and is put back when
  the choice changes: a spare (`in_robot` of its copy up), the shelf (`moveStock` "broke", bought parts only: a made
  part's item is its material), a new one (`releaseCopy` in `parts/spares.ts`). Never Reproduction, which remakes
  every copy. Any team works an issue; CAD, mentors and admins close it, with the cause.
- Pit (2026-12-24, plan/pit-page.md): `/pit` (newest open event) and `/pit/<event>`: spares and tools packed for a
  competition, ticked packed / second check / came back. Not used at the competition itself (Harel): no after-match checks,
  nothing offline; Print is the copy that goes along. `pit_events`, `pit_lines`, `pit_ticks` (first name stays); saves
  `src/lib/pit/events.ts` (a closed event is read only), loader `src/lib/data/pit.ts`, UI `src/components/pit/`. Admins run
  events, any member ticks and edits lines. The tools come ready in ten sections (`config/pitTools.ts`, Harel 2026-12-25), one open at a time on a phone. The robot's parts with spares needed are lines by themselves (their `pit_lines` row
  is made when first touched); `src/lib/pit/spares.ts` compares each spare's released shape with the robot part's. Packing
  never moves stock. Sandbox `/dev/pit`. Only the event's own robot's spares join: a new event takes the robot whose parts need
  spares (`robotFor` in `pit/view.ts`), and the page says when another robot's do. Spares are set on the tag of the part
  window's Quantity line, which has no Spares line (`SpareTag` in `PartDetails.tsx`; Harel, 2026-12-25).
- Projects, phases, assembly, spares (2026-12-13): `robots.kind` (robot_a / robot_b / project /
  practice) and `robots.phase` (cad / fab / assembly / playing), `src/config/robotKinds.ts`, set in
  the robot card's gear. A Project's parts live in one hidden system (`src/lib/projects.ts`: its
  name and assembly follow the project's; the side panel shows no systems; its system page
  redirects to the dashboard, which shows `ProjectBom`). Dashboard: CAD dims the fab / QA / post
  boxes, Assembly and Playing swap Factory Fab + 3D Printing for the Assembly box →
  `/robots/<id>/assembly` (the Assembly parts page is gone, Harel 2026-12-25: ticking a step counts its in-stock parts
  In Robot, `assembly/stepRobot.ts`; a part's own In Robot button is in the Assembly page's Parts list). Send to assembly (`assemblySentAt`) and In Robot (`inRobot` count,
  shown over In Stock, `isInRobot` in `status.ts`, rules in `src/lib/assembly/inRobot.ts`, checked in
  `statusChangeDeniedFor`) go through `planPartUpdate` (`sendToAssembly`, `inRobot`, `allInRobot`);
  select bars in `bom/AssemblyBar.tsx`, chips in `bom/AssemblyTags.tsx`. Robot A spares: `spareQty`
  (admins), "Fabricate spare?" = `src/lib/parts/spares.ts` (a manual copy with `spare_of`, released;
  its pictures and files are its part's; left out of completion and the 3D colours).
- Prototypes (2026-12-20): `robots.kind` "prototypes" holds a season's prototypes, each a system
  standing on its own (side panel "prototypes", "Add prototype"); no phases (`hasPhases` /
  `shownPhase`: always the FAB dashboard). `robots.prototype_mains` (jsonb `[{ id, name }]`, the
  entry's gear) are its main assemblies; `systems.prototype_main` (the prototype's gear, one main
  at most, null = alone) puts a prototype in one. Mains' prototypes are designed in place. The whole
  views (dashboard, CAD not isolated, Assembly) ask `/api/robots/<id>/model?spread=1`:
  `robotModel(…, spread)` moves standalone prototypes beside the mains (`src/lib/model/layout.ts`
  maths, `spread.ts`: part sizes from the R2 mesh files, kept as `<file>.box.json`; no rebuild, no
  Onshape calls); the answer's `shifts` let `ReviewScreen` keep comment points in Onshape's frame.
  An isolated prototype, versions and pictures are never moved. A prototype can be synced from a
  Part Studio (panel "Sync as prototype", `systems.final_kind` "partstudio"): its BOM is every solid
  part once (`onshape/studioBom.ts`, metadata + parts list, 2 calls; `readBom` in `versions/detect.ts`)
  and its 3D the Part Studio (`modelSources`). Part codes
  `1690-<yy>-<PrototypeName>-<nn>` (no letter, no groups): `prototypeToken` etc. in
  `lib/naming/code.ts`, the Naming panel's `prototype` mode.
- Checklists by part type (2026-12-22, from the season CAD briefing): a part's type is `partKind`
  (`src/lib/parts/kind.ts`: plate / tube / turned / print / bought).
  **Drawing**: `src/lib/drawing/checks.ts`, beside the sheet in the editor (`DrawingChecklist.tsx`);
  the app ticks what the sheet shows, the rest by hand (`edits.checks`); Save is never blocked,
  `part_drawings.checks_left` (null = not looked at yet) tells the Release window. Plates get their
  overall X and Y by themselves (`dim:overall-x` / `-y` in `layout.ts`), dropped when a member draws them.
  **Release**: `ReleaseChecklist.tsx`; the part lines are read, the system / whole robot / approval
  lines (`src/config/checklists.ts`) ticked once per system's BOM version (`release_checks`,
  `src/lib/releaseChecks.ts`). A lathe part with no drawing can't be released (`statusChangeDeniedFor`);
  other machined parts only warn; prints and bought parts need none.
  **QA**: approving a Ready for QA part opens its checklist (`src/components/qa/QaChecklist.tsx`, from
  the card's QA button, the dashboard box's big check, and the part window's QA row); every line must pass (strict; `qa: "approve"` anywhere
  else is refused in `statusChangeDeniedFor`). A fail says how many pieces failed (Harel, 2026-12-24:
  "it should be possible to fail only a certain amount of pieces"; `qa/fail.ts`, `qa_checks.failed_count`):
  some = Reproduction with the good ones still counted (`isRemake` in `status.ts`, kept at the version they
  were released at), all = Reproduction or Secondary Production, a bought part = the failed ones back on the
  Order List and off the shelf. Shop Fab, Factory Fab and 3D Printing show why (`withQaFails`; a row in `SecondaryNotes`, a card as a cloud over its corner, `MakeAgainCloud`: nothing
  that comes and goes may change a card's height, Harel 2026-12-25). Lines: the team's (`qa_checklist_items`, Settings → QA checklists, each with a
  rule: part type, made / bought, machines done by this QA, category / group of its item, last QA
  only, has a drawing), the part's own (`part_qa_items`, a spare copy uses its part's) and its
  drawing's (`qaMarks`: thickness, a hand-cut length, turned sizes, tolerances and fits by themselves; never the overall X / Y the CNC cuts from the CAD, `edits.qaOff` takes one off,
  `edits.qa` adds; final QA only). Rules `src/lib/qa/checklist.ts`, load / save `src/lib/qa/qa.ts`
  (`qa_checks` keeps each QA with its lines as checked).
  The window (Harel, 2026-12-27, plan/qa-beside-drawing.md): drawing and checklist together (`QaSheet.tsx`), never one line
  at a time; each line only Pass / Fail, nothing typed; what is checked is bold and coloured on the sheet itself
  (`drawingSvg`'s `checked`), nothing drawn over it; a pressed line lights its place (`qa/places.ts`). Bottom = Fail | Approve, or
  Secondary-P | Reproduction once a line failed, each through `FailWindow`; Approve opens the system's next part. Claude's lines
  (`qa/claude.ts`, MCP `get_qa_checklists` / `set_qa_lines`, skill `/qa-checklists`): `part_qa_items` with `ai_name`, and
  `part_qa_off` for lines it took off; on the last QA only, no approval of their own (approving the part sets `confirmed_at`),
  never on a drawing's edits. Sandbox `/dev/qa`.
- Part naming (plan/part-naming.md, 2026-12-19): codes `1690-<yy>-<system><group><sub>-<nn><letter>`
  (`src/lib/naming/code.ts`; the system digit comes from the system's name, "300"). The system page's
  Naming panel (`components/naming/NamingPanel.tsx`, BomView mode "naming", `naming-actions.ts`
  `applyNaming`) holds picked parts as cards (drag any card, drag group heads to renumber, typed
  numbers, words after the code); Suggest groups them from the 3D model (`naming/graph.ts` in the
  browser reads shared face area, screws and bodies through `lib/naming/read.ts`; `lib/naming/suggest.ts`
  clusters them: frame plates apart, mirrored pairs together, Louvain). Scored against system 400 as
  the team numbered it (`fixtures/system-400.json` in `suggest.test.ts`): change Suggest only with
  that test passing. The 3D model is read once when the panel opens (every part) and shared with
  Suggest; a picked part goes to the section its 3D neighbours are in (`lib/naming/home.ts`, Harel
  2026-12-21). Naming is a near-full-screen window (Harel, 2026-12-22): the page's own 3D view docks
  over its left pane, coloured by section (`NAMING_DOCK_EVENT`), a divider between it and the cards;
  parts not in it yet are under Other parts (search, Filter = `bomGroups.ts` groups); a phone gets
  Cards | 3D tabs. Picks (Harel, 2026-12-22): a tap on a card or a 3D part picks it (no Ctrl), again
  opens its part window, Ctrl+tap unpicks, a box picks, empty space clears; picked cards and a pressed
  section head light orange, and with a head pressed 3D taps go into that section (`tap` / `boxed` in
  `useNamingDraft`, 3D taps through `BULK_TOGGLE_EVENT`, its menu lines through `setNamingMenu`).
  Typing a card's number moves it there; typing its section moves it after a confirm.
  Names change in OrbitParts first, then `RenameWindow` (any
  rename, `announceRenames`) or "To Onshape" (`RenameInOnshape`, `lib/onshape/rename.ts`, 1 call a part)
  writes them to the part's workspace and keeps `parts.pushed_name`, so the next BOM check matches the
  renamed part (`sync/merge.ts` step 4) instead of removed + added. Admins and CAD name parts
  (`draw`). Robot A's letter bump: `lib/naming/bump.ts` (after Update BOM and daily) suggests the next
  letter in To Review for a part changed since Robot B's copy was made; ✕ keeps `bump_declined_sig`.
  The kept draft is `lib/naming/kept.ts`: set aside and offered when names changed since, forgotten after Apply.
- Setting up a new system with Claude (plan/claude-setup.md, 2026-12-22): Harel runs `/setup-system`
  (`.claude/skills/setup-system/`, its `knowledge/` notes grow with each system) in a session here;
  `npm run cad` (`scripts/cad/`) reads the kept 3D model through MCP `get_system_model` (no Onshape
  calls), draws it, checks strength (`check/section.ts`, `stress.ts`) and sends names, materials and
  processes with `set_up_parts` to To Review (codes counted by `naming/assign.ts`).
- Order amounts (2026-12-24): a card being ordered at a set amount asks the shelf only for the rest (`asks` in
  `inventory/usage.ts`). In Stock on an order of more than one asks "How many arrived?" (`ArrivedWindow`,
  `arrivedQty`, `lib/cotsArrival.ts`): fewer = shelved, the rest stays In Route and its Order History card
  splits. An amount left over from an order that's behind the part is cleared (`amountIsOld` in `parts/apply.ts`).
- Join requests (2026-12-24): "Approve as Build / CAD" makes the member with the team in one transaction
  (`approveJoinRequest`, `src/lib/membership.ts`); a new request pushes kind `join` to admins. The count
  beside Members comes from `GET /api/members/waiting` (admins' browsers, `useWaiting` in `LeftNav.tsx`), as
  `join_requests` isn't `Watched`. `/pending` refreshes itself every 20 s.
- Fab times (plan/fab-time-estimates.md, Harel 2026-12-24: nothing on the pages): every Shop Fab batch is timed by itself
  in `applyEachPartChanges` (`src/lib/fab/batchTimes.ts`, rules `batchRun.ts`, table `fab_times`); it locks batches before
  parts, so lock `part_groups` first in any transaction that edits both. Claude estimates with the `/fab-times` skill
  (`.claude/skills/fab-times/`, its `knowledge/shop.md` grows) through MCP `get_fab_work` / `set_fab_time`; a plate's
  cutting work is `parts.geometry.cut` (`fab/cut.ts`, kept by `measureParts`), the range `fab/estimate.ts`.
- Web Push (plan/web-push.md, 2026-12-21): kinds, who picks them and defaults in `src/config/push.ts`
  (Profile → Notifications, `members.push_kinds`); devices in `push_subscriptions` (gone on 404 / 410);
  `src/lib/push/` sends (`send.ts`, Hebrew per device), detects (`partEvents.ts` from
  `applyEachPartChanges`; comments To check), de-dupes by key (`push_sent`, `claimKeys`) and runs the
  daily part from keep-alive (`pushDaily`: overdue lends, Onshape year). Key from env `PUSH_VAPID_SECRET`,
  public half at `/api/push/key`; `public/sw.js` shows them. A new kind: config, a message in
  `messages.ts` (+ its Hebrew), a sender in `events.ts`.
- Added by the whole-app review (2026-12-29):
  Fab: the status a part takes when it joins a batch, or none, is `joinStatus` (`fab/fabModel.ts`, `JOIN_STATUSES`); an edit on a merged row
  spreads over its parts with `fanOutEdit`; pieces good before a part's amount went up are `madeBefore` (`versions/release.ts`);
  saved layouts are read through `keptLayout`.
  Stock: Take and lending lock the item first (`lockShelf` in `inventory/lends.ts`) and never give away what a system holds; Take asks
  when the BOM already has the parts. A cart set In Stock opens `ArrivedLinesWindow`. Which item a part links to: `inventory/linkScore.ts`.
  Assembly: parts whose Onshape ids changed are followed in steps by `rekeySteps`; what a phone shows as done or next is
  `assembly/doing.ts`; a film's parts go in one by one (`inTurn` in `guide.ts`).
  Design check: how deep parts overlap is `check/depth.ts`. A half-done QA is kept on the device a day (`qa/keptAnswers.ts`).
  Server: a refusal the member should read is a `RefusedError` (`src/lib/refused.ts`); a real failure goes to `reportError`
  (`health/appErrors.ts`), which the health check reads. Onshape not answering is `isNoAnswer`, never "up to date".
  Many ids in one query: `inIds` (`src/db/ids.ts`). A typed link: `webUrl` (http / https only).
  Screens: `useBackCloses` makes Back close a part window or a phone's side drawer; other windows don't have it. `SearchStrip`
  says on a page that the search is narrowing it.
- Built after the review (Harel, 2026-12-29):
  Robot A | Robot B on the CAD page, and a robot tag on every comment, only once Robot A is uploaded (`loadCadPair` in `lib/data/cadPair.ts`: a
  link and a built model; null when the other is Old or closed to the member). `review/RobotSwitch.tsx` goes to the other robot's page at the same
  place, a comment being written or pressed goes along. In `ReviewScreen` `comments` are this robot's (pins, trees, Design Reviews); `everyones`
  adds the other's (`robot.away`), for the lists only. A season's pair and twin systems: `otherOf` / `twinSystems` (`lib/robotPair.ts`).
  Present = a Design Review on the big screen: `review/Meeting.tsx` over `ReviewScreen`, rules `lib/reviews/meeting.ts`. Only CSS hides the panels,
  so the 3D canvas is never unmounted: keep it so. Its state lives in `CadReview` (Basepart | Final makes a new `ReviewScreen`). Others' comments:
  `/api/robots/<id>/comments/word` every 5 s; `commentsWord` hashes ids and `xmin`, so a new table shown on the card must join it.
  Integration (`review/IntegrationBoard.tsx`): who updated, weights, what's open; numbers from `loadRobotNumbers` (`lib/data/integration.ts`, no
  Onshape calls), rules `lib/reviews/integration.ts`; Save = a robot version with `robot_versions.numbers`. What changed: `changesBySystem`
  (`versionDiff.ts`), drawn by `ChangeList.tsx` in every Compare. The Release window's facts (`bom/ReleaseNumbers.tsx`) come from the same loader
  and only tell, never block. The Design check never runs while a version or Compare is drawn; from elsewhere on the page ask with `askCheck`.
  Suggest batches (Shop Fab's Plan, `SuggestBatches.tsx`): rules pure in `lib/fab/suggestBatches.ts`, facts `lib/data/fabSuggest.ts`, Make goes row
  by row through Fab's own actions (`groups/suggest-actions.ts`); a part changed meanwhile is left out and named. `waitsForBatch` = Released, or
  loose at its next machine (Released P2+), which keeps its counts when batched; `batchStage(members, machine)` needs the batch's machine for those.
  Assembly: a system with no steps offers its pair's other robot's (`assembly/copyGuide.ts` pure, `copyGuideSave.ts`), as drafts; `guide.copied` =
  parts not the same, dropped on an edit. A part's own QA lines go along (`parts/qaCopy.ts`), only onto a part with none, unconfirmed. Fetch for the
  next steps: `assembly/fetch.ts`, its ticks are the parts trays' (`assembly/stepRows.ts`). "I'm on it": `assembly_working`, rules `assembly/working.ts` (one a step, one
  step a member, 3 hours), part of `ticksWord`. An open step keeps a touch screen on (`useWakeLock.ts`).
  Take it apart (a system's or sub-assembly's column, `instruct`, not on a phone): parts are pulled off in 3D and the steps saved backwards as drafts.
  UI `components/assembly/apart/`, motion `viewer/apart.ts`; rules pure in `lib/assembly/apart.ts` (list, titles, turning round) and `apartPlan.ts`
  (screws, ways out, what comes along), run in `apartWorker.ts`, never on the main thread. `saveApart` = one transaction, refuses parts already in a
  step; unfinished work stays in localStorage. `check.ts` serves it and the drafts check: a belt never stops its pulley, a slight touch counts only
  if a hair to every side meets it too (`SNUG`).
  The film on Tutorials: `PROMO` (`lib/tutorials`), files `scripts/tutorials/out/promo/` → R2 `tutorials/promo/`; a new cut = a new number.
  Hebrew made of pieces: `he-rtl` on its block, `<bdi dir="ltr">` around number pairs.
- Decided after the review (Harel, 2026-12-29):
  Stock: `parts.taken_qty` = units a Take took for a bought line that still waits ("4/8 taken", `TakenTag`); the last ones turn it In
  Stock (`planPartUpdate`); it stays then (how many left the drawer) and is cleared when the part goes back to be bought. What systems hold
  is `heldBy` / `heldOf`. A typed count is the drawer's: every one goes through `countShelf`, which adds only the systems' units not in the
  drawer (`lib/inventory/counting.ts`: taken, sent to assembly, in the robot; arrived ones nobody took still lie in it). The page asks once
  (`inventory/CountQuestion.tsx`), MCP `adjust_stock` `counted` says what it assumed. With variants the systems' units are counted in one (`held`). A linked In Stock line CAD asks more of goes back to the Order List for the rest (`orderTheRest`).
  Statuses: In Stock on a made, factory or printed part comes only from its QA (admins excepted); the CAD Team moves orders too.
  Assembly: a ticked step CAD grew keeps its tick and says "N more since it was built" (`more` in `assembly/ready.ts`); ticking again counts
  just those. Done is at the end of the open step (`onFinish`); other phones ask `/api/robots/<id>/assembly/ticks` every 30 s.
  Commit windows warn of one name at two sizes (`sharedNames`), never block. Push: Ready QA goes to the system's own CAD members first,
  a failed QA to the maker. The font is Jost, Rubik only for Hebrew. The top search clears on another page.
- Shop quick wins (Harel, 2026-12-30, from `plan/ideas-2026-12-30.md`'s first 12): Shop Fab Work keeps the screen on while the member makes
  something; "+1 made" is its big button (`oneMore` in `fab/workModel.ts`, a part made on its own, never a batch of several); after All made / the last +1, `fab/DoneWindow.tsx`
  asks where the parts go, their drawer and the offcut in one window (`doneSaves`, `offcutAfter`; Plan and the status menu keep the old
  windows). A sticker's page offers the next step (`lib/stickers/nextStep.ts`, at most 2, only while the shape is still right;
  `stickers/NextSteps.tsx`). Where an item is shows as its drawer's cropped photo (`map/PlacePicture.tsx`, `FindButton`'s `picture`). Scan
  has a torch where the camera has one (`torchOf` in `scan/camera.ts`). Home's cards have live lines (`lib/data/home.ts`,
  `countShortForRobots`). A system page on a phone folds its 3D (`bom/PhoneModelFold.tsx`, never mounted until opened); its release
  line (`bom/ReleaseLine.tsx`) groups unreleased parts by `releaseReason` (`bom/releaseReasons.ts`, shared with `ReleaseChecklist`).
  Push kinds `changed` (from `commitDraft`, to the batch's maker), `order` (bought parts Released), `late` (daily, past delivery date).
- Look (Harel, 2026-12-31): status text colours are the tones `text-ok` / `text-warn` / `text-bad` / `text-info` (`globals.css`, 4.5:1
  in both themes), never amber-600 etc.; a tag that says something is `<Badge tone>` (`ui/Badge.tsx`, `solid` over pictures), a
  tappable one `Chip`. A card picture shows at most two tags, the rest behind "+N" (`PictureTags` in `PartCard.tsx`). Short status
  names live in `config/statuses.ts` (`shortStatus`, `midStatus`). Truncated team names carry `dir="auto"`. Member pictures:
  `<Avatar name src?>` (`ui/Avatar.tsx`, by name from `/api/members/pictures` when the page has no `src`). Loading placeholders
  are shaped by the coming path (`shapeOf` in `ui/PageSkeleton.tsx`). `celebrate()` (`ui/celebrate.ts`) for a finished batch;
  `CelebrateAt100` for a system reaching 100%. The other team's menu group starts folded (`OTHER_TEAMS` in `LeftNav.tsx`).
- Wave 3, shop and stock (Harel, 2026-12-31): a QA fail may carry a photo (`qa_checks.photo_key`, `startQaPhoto` in `qa-actions.ts`,
  `qa/photos/` in `storage/uploads.ts`), shown to the maker in `SecondaryNotes` / `MakeAgainCloud` and the push. BOM filters show as chips
  with Clear filters, Status picks several (`bom/ActiveFilters.tsx`); Drawings and Naming count their work (`lib/naming/work.ts`). A part's
  Life story in its window: `lib/parts/story.ts`, read by `GET /api/parts/<id>/story`. Order totals in ₪ only on order pages, hidden with
  Show prices off: `sumPrices` / `pricesBy` (`lib/cots.ts`), `PriceTotal` (`cots/CartCard.tsx`), `useShowPrices`. Scan one after another
  (`ScanPick.one`; `part` for a made part's sticker): Unpack (`inventory/UnpackWindow.tsx`, `GET /api/inventory/arrivals`) and the Pit's Scan
  (`pit/PitScan.tsx`, `linesOfItem` in `lib/pit/view.ts`). Where an item's units are when the shelf has none, and the nearest sizes:
  `lib/inventory/whereUnits.ts`, `inventory/WhereUnits.tsx`. A lend's Share message: `lending/share.ts`.
- Activity (Harel, 2026-12-31): `/activity` is the owner's alone, the member whose email is `OWNER_EMAIL` in the server's `.env`
  (never written in the repo; unset = nobody); everyone else gets a 404 and sees no link (`src/lib/owner.ts`). Nothing tells the team.
  Every member's tab beats to `/api/presence` (`shell/AppPresence.tsx`, rules `lib/presence/app.ts` in `processState`); a new page
  is a `member_visits` row (kept 30 days, keep-alive prunes). Follow (`shell/FollowBar.tsx`, `/api/activity/follow`) takes the
  followed tab's page, top part window (`topPartWindow`) and 3D view (`followBus.ts`, registered by `ModelCanvas`). The feed is one
  query over the tables that already record work (`lib/data/activity.ts`); admins' changes nothing else records go through
  `logAdmin` (`src/lib/adminLog.ts`, `admin_log`): a new admin or settings action calls it.
- Wiring (Harel, 2027-01-01, plan/robot-wiring.md): a session with Claude lays a robot's whole wiring outside the app (the tool is in the team's
  private folder, `design/wiring/`) and sends it with MCP `wiring_upload_link` + `publish_wiring`; `/robots/<id>/wiring` only shows it: no routing, no editing, no
  approval here. `robot_wirings` (newest 3 + the one shown; `data` = lists and steps, `lines` = what the 3D draws, the robot's light 3D in R2
  `wiring/`), admins first until "Show to the team". Ticks (`wiring_ticks`) belong to a cable as it is made (`cableKey` in `lib/wiring/ticks.ts`), so a new
  wiring keeps those of unchanged cables. UI `components/wiring/` (tabs Top view | Build | Cables | Map | Parts; `scene.ts` = the 3D on the app's own stage and
  camera). Weight: `wiringWeight` (`lib/data/wiring.ts`) is added to the Design check's total wherever it's read (the check, Integration, Release, MCP), never
  saved into a check; a weight typed from the scale is a `part_weights` row `wiring:<name>`, for every robot. Sandbox `/dev/wiring` (reads `cad-work/<robot>/site`).
- Extension in Onshape (Harel, 2027-01-01, plan/onshape-extension.md): `extension/` is a thin bridge every CAD member loads by hand in Chrome
  (`/extension` gives it); what it shows is ours, `/onshape/panel/live` (the strip) and the panel's pages (the window, Alt+O), so new words and buttons need
  only a deploy. `extension/onshape.js` is the only file with Onshape's inside names (how each was found: `extension/NOTES.md`); it changes only the open
  document and only by its `WRITES`. The two talk in `lib/panel/bridge.ts`: old copies stay on PCs, so add words, never change them (`b.bridge`: 0 outside, 1 and 2
  old copies, 3 this one, 4 a copy of 2027-01-02 whose extra word is gone: the next is 5; the panel's layout holds the one line a page has, `useBridge` reads it). A route a panel page calls must be in `lib/panelScope.ts`. Data `lib/data/panelLive.ts`, no Onshape calls. Hole
  sizes: `config/holeSizes.ts`, `lib/panel/holes.ts`. What a member's page reads or writes in Onshape isn't counted in the team's calls, and isn't in Ctrl+Z:
  every button that changes the document has its own Put back.
  Every page there has the shared `Head` and lists built from `panel/ui.tsx` (Harel, 2027-01-02: "its a little confusing and odd"); what there is to do is one list,
  `panel/pages.ts`, for the strip's Tools and the first page. The robot's own assembly is updated from the strip itself (`live/robot/RobotSystems.tsx`, one hook
  with the Systems page, `robot/useSystems.ts`). Onshape's Edit in context behind a button was built and taken out the same day: don't offer it again.
  Derives, "Links" in the code (`panel/links`, `lib/panel/links.ts` pure, `linksRun.ts`, table `onshape_links`, sandbox `/dev/links`): one "From Basepart" tab per new Final. Whole robot
  (`panel/robot`, `lib/panel/wholeRobot.ts` pure, `wholeRobotRun.ts`): the mate group is "Systems"; a system is offered only at its last Update CAD; any CAD member
  may press Update. Changes and Neighbours are drawn over Onshape's model (`panel/changes`, `live/neighbours`, `lib/panel/changesDrawn.ts`).
  Names (`panel/names`): the Naming window's draft and codes (`naming/codes.ts`), written by the member's page (`naming/onModel.ts`), then `namedInOnshape`.
  Comments: `lib/panel/anchors.ts` turns Onshape's face / edge ids into a comment's look and back; an edge that's gone says so. No "For" on a comment and no picture by
  itself (Harel, 2027-01-02; `assigned_to` is no longer read: to drop); `fixed_in` = the CAD version (`lib/reviews/fixedIn.ts`, "V12 +" = after V12).
  **A newer version of a Derive gives its parts new ids.** Whatever compares two 3D states pairs them through `lib/versions/sameParts.ts` (same tab, a name only one
  part has); a CAD commit moves comments and interferences marked fine to the new ids (`rekeyComments`, `check/rekeyIgnored.ts`), the strip reads `followOpen`.
- Painted faces (Harel, 2027-01-02): a part is one colour plus `paint`, its faces painted another (`Mesh.paint`, a trailer in the file older code skips;
  `model/mesh.ts`). Never put it in `meshRev`: drawings and fab locks would go out of date. The viewer draws it through `looks.painted` and a `wash` per copy
  (`viewer/paint.ts`); over Onshape a part is a shape per colour (`byPaint`). Files kept before are read once more by keep-alive (`model/repaint.ts`).
- Files: `src/lib/storage/r2.ts`; backups and restore: `src/lib/storage/backup.ts`, `restore.ts`.
  Browser uploads: `startSize` (`storage/uploads.ts`) and `presignUpload(key, bytes)`, which signs the exact length so
  R2 stores only what `takeUpload` counted; finish with `checkUpload`. Keep-alive's `sweepStrayUploads` (`storage/sweep.ts`)
  deletes upload-shaped keys a day old that no row holds, only once `.env` has `SWEEP_UPLOADS=delete` (until then it
  logs them). A new column holding an upload key joins `heldKeys` there.
- Wave 4, CAD week (Harel, 2026-12-31), where the rules live:
  CAD page: a view keeps the screen shape it was taken on (`ViewPose.aspect`, `halfFor` in `viewer/camera.ts`), so a laptop's view
  isn't too close on a phone; a Fit before the view has a size is done again. The panel is Tree | Check | Integration tabs, all
  mounted (CSS hides). Share view copies the `#v=` link and saves a PNG (`snapshot(…, "image/png")`). Pins behind the model are faint
  (one ray per pin once the camera is still) and overlapping ones are one "+N" bubble (`viewer/pinClusters.ts`): a tap frames them,
  or lists them when they're at one spot. Presence and Follow: `lib/reviews/presence.ts` in server memory (`processState`), route
  `/api/robots/<id>/presence` (GET every 5 s, 1.5 s following; the presenter POSTs its view), UI `review/Presence.tsx`.
  Comment saves never revalidate (only Start / Finish DR): in Next 16 any `revalidatePath` in an action draws the calling page again.
  The CAD page keeps its comments live through `/api/robots/<id>/comments?have=<word>` (`review/liveComments.ts`; a save calls
  `commentsChanged()`, which refreshes the page itself where no list listens, as in the Onshape panel). Assembly ticks, untick, Done
  and "I'm on it" the same way: their answers carry the rows they moved (`lib/assembly/live.ts`, `liveRead.ts`), other phones get
  them from the ticks route's `?have=` answer (`useLiveTicks`).
  Commit window (Onshape panel's Update CAD / Basepart): new interferences between touched parts and the weight change, warnings only
  (`lib/check/commit.ts`, `versions/commitChecks.ts`, `CommitWarnings.tsx`, files from `/api/robots/<id>/cad-preview/whole`).
  A system page's 3D: "Since BOM…" colours what changed since a BOM version from the kept snapshots (`dashboard/SinceVersion.tsx`,
  `/api/systems/<id>/bom-versions`). The Onshape panel home lists the open document's parts being made (`panel/madeParts.ts`, `MadeHere.tsx`).
  Drawings: out of date = against the shape the shop makes (`drawing/outdated.ts`: `shopPicture`, `outdatedDrawing`); the printed
  sheet says so and takes the pack's quantity (`drawing/printed.ts`, `drawnSheet(…, { quantity })`); a Save from an older load is
  refused (`CHANGED_MEANWHILE`, `?at=` = the `savedAt` it loaded). `updateFab` redraws the drawing at the new lock after the response,
  from kept geometry only (`redrawAtLock` in `drawing/heal.ts`). Onshape calls per day, member and flow: `onshape_usage_by`
  (`onshape/usageBy.ts`; `onshapeClient`'s `flow`), this month's split on Profile (`/api/onshape/usage`, `profile/OnshapeCalls.tsx`).
- What's left (Harel, 2026-12-31; no mode, no page of its own): a system page's line for whoever sets the BOM up (`guided` in `BomView`: CAD and
  admins; the Build Team keeps `ReleaseLine`): Set up → Name → Draw → Release, each opening its tool with exactly its parts. One meaning per count,
  pure in `bom/whatsLeft.ts`, also read by the dashboard's row per system (`dashboard/SystemsLeft.tsx`; from FAB on `managing`: in the shop, QA,
  late orders) and Home. `?show=<step>` on a system page opens it once. Set up (`bom/SetUpWindow.tsx`) puts alike parts in one row
  (`lib/parts/alike.ts`): facts `setupFacts` (a dry run of Suggest), OK `okSetups`, which leaves parts set up or released meanwhile alone.
  New parts of an update get suggestions by themselves: at the commit (`versions/commit.ts`) and once their 3D is built (`suggestNewParts`).
- Orders and CAD (Harel, 2026-12-31): a bought part CAD removes while it's on order stays in Orders (`leftOnOrder` / `inOrders` in
  `lib/parts/onOrder.ts`; use these, not `removedFromCadAt is null`, wherever orders are listed), only to be received or cancelled
  (`cancelRemovedOrder`); its units count as on order. An order on its way keeps its amount; what CAD raised since (`lib/parts/raised.ts`) shows as
  "N more needed" and goes back to the Order List on arrival (`orderTheRest`, `lib/parts/orderRest.ts`). Unpack: one job per item
  (`lib/inventory/unpack.ts`), from Scan and the Order List; `Scanner`'s `hold` stops reading while a question is open.
- Update CAD's moves (2026-12-31): `versions/moves.ts` (pure: 0.01 mm slack, `movedParts`, `together` = the whole system by one motion). A part that
  only moved is a `CadChange` with `moved` (`onlyMoved`), folded in the Commit window; it enables Commit and the interference check, and its file is
  never exported for it. Moves inside a Part Studio come from the centre of mass kept beside the shape fingerprints (`@<partId>`).
  CAD page presence is per member and page (`tab`): a view counts as sent after a 200, goes out again when the answer's `led` is false; its size
  limit is `MAX_VIEW_TEXT` in `viewer/viewState.ts`.
- Assembly, open pages (Harel, 2026-12-31): the ticks route also answers `layout` (steps' order, sub-assemblies) and `stock` (`stockWord` in
  `lib/data/assembly.ts`: amounts and where parts are, never In Robot, so a tick doesn't move it); `behind` in `lib/assembly/live.ts` says when the
  page is read again. Whatever would lose its place under a page read carries `data-keeps-page`. "What opens more steps" (the robot's own column):
  rules pure in `lib/assembly/opens.ts`, UI `assembly/OpensList.tsx`.
- Shop (Harel, 2026-12-31): `part_groups.sent` = a factory pack's zip downloaded and what the factory was sent, part by part (rules
  `lib/factory/packSent.ts`, saves `packStore.ts`, UI `components/factory/PackSent.tsx`); a pack with `sent` never takes parts by itself. `batch_stock.cut_for` =
  the parts its sheet was answered for; `askedOf` / `notCutFrom` (`fab/stockPlan.ts`) raise "Same sheet?" for ones that joined or failed QA since.
  A scanned sticker's `failedQa` (`stickers/state.ts`) goes before "Right version". People kept by name (`made_by`, `fabricators`,
  `designer_name`) are renamed only through `renameMember` (`lib/memberName.ts`); a new column holding a member's name joins it.
- Notifications (Harel, 2026-12-31): `members.push_choices` holds only what a member switched themselves (`choicesOf` / `kindsOf` in
  `config/push.ts`); the rest follows the defaults, so a new kind reaches everyone. `push_kinds` is still written for an older release: to drop
  in a later push. Kind `batch`: whatever gives a Shop Fab batch to someone calls `pushBatchesGivenLater` (`push/events.ts`, once per batch and
  person); `/robots/<id>/fab?batch=<id>` opens Work on it. Kind `machines`: `pushEvening` from `/api/cron/evening` (`orbitparts-evening.timer`,
  19:00 Israel, setup version 3); what counts as waiting is `fab/machineWork.ts`.
- Prototypes, lighter (Harel, 2026-12-31): in a Prototypes project the release asks `PROTOTYPE_RELEASE` (`config/checklists.ts`,
  `releaseGroups(kind)`) and QA is one line, `PROTOTYPE_LINE` (`PartQa.quick`). Test cards: `prototype_tests`, `lib/prototypes/tests.ts`,
  `components/prototypes/TestCards.tsx`. Retire: `systems.retired` (null = in use), rules `lib/prototypes/retirePlan.ts` (pure), saves `retire.ts`:
  one history batch, and Bring back is its undo (`planUndo` takes several batches). No stock moves: units put back are only no longer held
  (`usageParts` counts a retired prototype only for what it holds). A new list or picker of systems leaves out `retired` ones; CAD and Assembly keep them.
- Group A fixes (2026-12-30), where the rules now live:
  Status: `statusChangeDenied(ids, changes, { via, release })`: through MCP a part not released yet can't be Released
  (`RELEASE_IN_WINDOW`); the Release bar, and the CAD Team's own status menu, need the system's release lines ticked.
  `skipsQa` (`status.ts`): a change that passes a QA not approved yet, refused outside Edit. CAD's In Stock on a made part
  comes from its QA. QA Undo takes back the approval's own batch (`undoQaApproval`). AI logs' Revert takes only a logged
  run, with the member's status rules; removed items go to Recently deleted.
  QA: an answer is `{ pass, seen }` (`lineSeen`): a Pass holds only for the words and size it was given for (`holds`,
  `freshAnswers`); QA lines and the drawing checklist include the added views (`drawing/addedViews.ts`).
  Batches: what a batch still has to make is `batchPieces` (`fab/toMake.ts`, through `amountsToMake(machine, parts)`):
  once QA sends a member back, parts already made at its machine drop out of layouts, DXFs, the zip and Which sheet?.
  A batch's G-code keeps its parts (`layout_data.gcode`, `keepGcodeParts`); `batchChangedSince` says it's older.
  Orders: an item's whole open order is `usage.onOrder`; a refill card at a set amount is added by `withRefills`
  (`inventory/usage.ts`) and its spare units count for robot lines still to buy (`coming`); order pages show
  "N already on order" (`onOrderElsewhere`). The shelf goes In Stock → set amounts → Order List → the rest (`rank`).
  Onshape: `onshapeAccount(member, mode, { get })`: the shared admin account only for a mode with `work`
  (`accountRule.ts`); a GET gives a member without `work` only stored files.
  Versions: Delete version on the BOM's version asks `previewDelete` first, reverts in its own transaction only to
  the version the confirm named, and is refused when that would take away or recount a released part
  (`versions/revertGuard.ts`) or, on Robot A / B, for a version from before the split (`sharedVersion`).
  Design check: badge rules `lib/check/badge.ts` (over budget = issue, "Out of date" when the model changed); parts
  with no topology in time get an `unread` finding. 3D downloads go through `watchedFetch` (20 s with no bytes = failed).
- Weak Wi-Fi (2026-12-25): a part save goes through `usePartSave`, which refreshes the page only once the server answers
  (`src/lib/pageRefresh.ts`; a refresh that fails makes Next load the page again, from the service worker's old copy) and
  keeps the count on screen meanwhile (`useSavedAhead`). `src/lib/connection.ts` feeds the bar in `OfflineSupport.tsx`
  (not saved yet, page behind, app updated). `safeAction`'s `dropped` = it may have been saved. A 3D model that couldn't be fetched shows `LoadFailed`,
  never "not exported".
- Work the user needn't wait for: `afterResponse` (`src/lib/later.ts`).
- Installed app / offline (2026-11-13): `public/sw.js` (plain JS, production only, registered by
  `src/components/shell/OfflineSupport.tsx`, which also shows the offline bar). `/_next/static`
  from the device; pages network-first with a saved copy offline or after 8 s; `/api`, saves,
  sign-in and the panel never cached; any `/login` visit deletes saved pages. Bump its `VERSION`
  to drop its caches. Service workers don't run in the desktop app's browser pane: test with
  real Chrome.
- MCP: `src/lib/mcp/registry.ts` (`read` / `write`, preview → confirm token → apply) and one file
  per area in `src/lib/mcp/toolsets/`; `src/lib/mcp/tools.test.ts` counts the tools. Every tool
  names the capability its app button needs (`callTool` checks it on `effectiveMode(member)`; status
  rules via `statusChangeDeniedFor`), and writes say whether they're destructive.
- Paid / capped outside APIs (Serper web search and Lens, Gemini): `takeApiCall` (`src/lib/apiUsage.ts`,
  `api_usage` table) against `src/config/apiLimits.ts`. Web search runs only on "Search the web".
- Pages from links (product pages, pictures): `get()` in `src/lib/inventory/product.ts` (HTTPS only,
  private addresses refused after DNS, `src/lib/net/address.ts`). Don't `fetch` a user's URL directly.
- Drawings (plan/auto-drawings.md): engine `src/lib/drawing/` (`read.ts` geometry, `layout.ts` sheet,
  `svg.ts`), editor `src/components/drawing/DrawingEditor.tsx` (Onshape-style Dimension tool, hole
  menu, undo; every auto note and dimension retyped / hidden / moved). Edits live in
  `part_drawings.edits`, kept against the part (`Ref`: view key + view mm + hole) so they survive
  Regenerate. No hole positions on drawings (Harel, 2026-11-17). Sandbox `/dev/drawing`.
  Views (2026-11-21): moved / resized / turned like Google Docs pictures (`edits.views`: centre,
  scale, turn); edits apply on the unturned views, `turnViews` turns them last. The read geometry
  is kept in R2 (`bodyStore.ts`); Add view (`AddViewWindow`, `extra.ts`): straight = a measured
  view from it, angled = a browser-drawn picture (`picture.ts`) in R2.
  Section views (2026-12-23): Add view → Section view cuts the mesh in the browser (`section.ts`; round
  faces at their true size from the kept geometry) and saves its lines in `edits.extra[].sec`, so it's
  dimensioned like a measured view; re-cut when the part changes. One note may have several arrows
  (`edits.points`; automatic up to `MAX_ARROWS`). A drawing made by an older `READER` is read again from
  the kept geometry when a CAD member opens it (`rereadDrawing`, no Onshape call; not while locked).
  Claude makes the drawings, the app's is the first draft (Harel, 2026-12-23): how the team draws is
  `.claude/skills/setup-system/knowledge/drawings.md` (evidence: plan/drawing-knowledge.md). MCP
  `get_drawing` / `edit_drawing` send the sheet as a picture (`sheetPng.ts`; `WithPicture` / `picture` in the
  registry) and take holes, fits, dimensions, views and ticks (`toolEdits.ts`, `looks.ts`, pure). The draft adds an
  isometric and a back view (`firstViews`), turned steps, ±0.1 on shaft and standoff lengths, and draws any
  other part from the kept 3D mesh (kind `block`, `readBlock`).
  Out of date (2026-12-24): `heal.ts` runs after the pictures route, with no Onshape calls. A part that only
  moved takes its new picture name (`moved.ts`), an older reader's drawing is read again, and sizes are checked
  against the mesh (`sizes.ts`, `part.sizesOff`). A rev ending in `~` = an added view is older: compare with
  `plainRev` / `revWithViews` (`remake.ts`). Making a drawing again goes through `remake` → `carryEdits`: edits
  follow their step, hole or corner; doubtful ones go in `edits.look` until changed or confirmed (`look.ts`);
  hand ticks go when the shape changed. A better reader = bump `READER`.
- Stickers with a QR code (plan/part-stickers.md, Harel 2026-12-24): `printStickers({ kind, ids })` (`src/components/stickers/StickerHost.tsx`)
  opens the print window from a part's or batch's Download menu and an item window's printer icon. A row in `stickers` = one code
  per part and release (`releasedSnapshot.at`), one per item for good; `/s/<code>` compares what was made (`made`) with the part now
  (`src/lib/stickers/state.ts`; a spare copy with its part's shape) and is never kept offline (`sw.js`). Printers over Web Bluetooth
  (Chrome / Edge, Android; no iPhone): `src/lib/labelPrinters/` (NIIMBOT B1 through `@mmote/niimbluelib`, Marklife P15 our own bytes).
  No A4 sheets and no list to print later; the window's QR code button leaves the code off, and then no `stickers` row is made (Harel, 2026-12-25). Try printers on `/dev/label-printer`.
- Name collision (Harel, 2026-12-23): its tag opens `src/components/bom/Collision.tsx`; Dismiss
  (`src/lib/parts/dismiss.ts`) sets `parts.dismissed_at` and `removed_from_cad_at`, so every count
  leaves the part out and a BOM update doesn't bring it back; Use again undoes it. Merge (2026-12-28) makes them one row
  (`mergeParts`); parts in one merge are no collision (`mergesOfParts`, `lib/merges/of.ts`).
- Projects panel (Harel, 2026-12-23; was "Robots"): one folder, Old (`robots.folder` "old", left out of
  pickers and background work). `robots.build_team` marks the Build Team's project (its gear): it opens by
  itself for them, the others are dimmed until an admin approves their request on Members
  (`project_access`, a tag there ends it). Rules `src/lib/projectAccess.ts`: every page under
  `/robots/[robotId]` calls `requireProjectMember(robotId)`; a page that picks a project by itself uses
  `listMyRobots` + `pickRobot`. Pages only: Orders, Inventory, search and MCP hold every project.
  `robot_folders` and `robots.code` are no longer read: to drop in a later push.
- The shop's files (2026-12-25): every file made from a part is of its fab lock, named by it (`madeFrom` in
  `versions/madeFrom.ts`), never by its picture. Flat DXFs and Auto Layout read the shape through `model/shopShape.ts`,
  which trusts the robot's 3D model only when it is surely that shape. Whether a batch's G-code or Onshape layout is older than its
  parts: `fab/stale.ts`. A lock moves only through `updateFab` (`versions/fabUpdate.ts`): with pieces made at the old shape
  it asks "still good" or "make again" (`oldPieces.ts`; also in the Commit window; no answer = red Changed tag).
  Export quality (Harel, 2026-12-30: "make sure it's high / fine"): STEP and Parasolid are exact; an STL is Onshape's Fine (`STL_FINE` in
  `onshape/export.ts`, `STL_NAME` in the stored name). DXFs come from the 3D model's 0.5 mm mesh, whose lines, circles and arcs are fitted
  back exactly (`drawing/dxf.ts`); an outline with any other curve (`isRough`) is read once at 0.01 mm (`fineShape`, `flatMesh`'s `finer`;
  1 call per part and version). Never round an outline coarser than 0.0001 mm: circles stop being found.
  A Beth El pack has a folder per part with its drawing PDF (`packWithDrawings`, `drawing/sheet.ts`, `sheetPdf`).
- 3D Printing has two pages, Bambu and Markforged (a Mark Two) (Harel, 2027-01-01). Each Bambu pack is linked to the printer it prints on:
  `part_groups.printer`, the list `batchPrinters` in `config/machines.ts` (one each of H2D, P2S, A1, A1 mini), picked with ＋ Pack or on the pack's card. No priority on these packs (Harel, 2027-01-02). The H2D is one of
  them, no longer a machine: `3d-h2d` / "H2D" (Onshape, history, old links) resolve to Bambu.
  A pack's plates are laid out only by Claude, on a PC (plan/print-builds.md): the app's Print plates window froze on detailed parts and is gone
  (Harel, 2027-01-01). Pure rules in `src/lib/print/`, beds and profiles in `config/printPlates.ts`. The Bambu `.3mf` only names Bambu Studio's own profiles and the settings
  we change (each one listed in `different_settings_to_system`, or it is put back); their command line needs every setting, the app itself doesn't.
  Keep `filament_diameter` one per material: Bambu Studio cuts every filament list to its length, and PA612 would go out as PLA.
  Claude makes a pack's build with `/print-builds` (`npm run print`, `scripts/print/`; MCP `get_print_work`, `get_print_files`): `lib/print/features.ts` finds
  teeth, bores and holes in the STL, `recipe.ts` turns a written plan into areas with other settings, support blockers and height ranges (`PlatePart.recipe`),
  the PC's Bambu Studio slices it and `gcode.ts` draws a printed layer. Look at that layer before believing a
  setting: 100% grid infill isn't solid. What a print pack still makes is `piecesToPrint` (`fab/toMake.ts`), not `batchPieces`.
  The Markforged gets a zip with an STL per plate, and what to set in Eiger in words (`eiger` in the plan).
  `npm run print -- send` saves it on the pack (`print_builds`, one a pack, `lib/print/buildStore.ts`; MCP `save_print_build`): the card's "Claude" button opens
  `BuildWindow`, and `buildOld` (`lib/print/build.ts`, pure) says why it's out of date. No approval on a build (Harel, 2027-01-01).
- To Fab: `src/components/fab/` (`fabModel.ts` rules, `BatchCard`, `MachineFilters`, Auto Layout in
  `BatchLayoutDialog` + `src/lib/fab/layout.ts`, `batchLayout.ts`).
  A batch nobody started is **Batched** (was "Ready to Fab"); a loose Released part may start with no batch, from its own
  status or by dragging it to In process (Harel, 2026-12-25). Picking for a batch on a phone is always list rows.
  Queue (Harel, 2026-12-24): unfinished batches go by `batchOrder` (`src/lib/fab.ts`: priority, then
  what assembly steps wait for (`assemblyNeed`, `src/lib/data/assemblyNeed.ts`), then oldest). "I'm on it" = `startFabBatch` (maker + In process,
  checked under a lock against the maker the member saw).
  Work and Plan (Harel, 2026-12-25): Plan is the lead's page (batches, who for, priority, statuses). Work
  (`WorkView`, rules in `workModel.ts`, pure) has machine boxes on top (My machines, each other one, All), then what the
  member is making, what's for them and those machines' parts, as Plan's own cards with one big button (`action` on
  `PartCard`, `work` on `BatchCard`), priority as colour only. A member's machines: `members.machines`, set by admins on Members. I'm on it on a loose part, or on parts at
  their next machine, makes a batch of the member's own (`takeFabParts`).
  Harel, 2026-12-30: more waiting parts of its material are offered after "I'm on it", in a toast ("Add the N others", `alsoHere`; Harel 2026-12-31: it starts at once), and what a member is
  making of one material on one machine becomes one batch by itself (`fab/gather.ts` rules, `gatherMine.ts`; never one with G-code or a layout).
  A cut-off name on a card opens in full over it (`ui/CutName.tsx`). A new batch has no maker. The Build Team opens
  in Work, others in Plan; the device keeps the choice. Both filter by material (`?mat=`): Plan counts the queue, Work only the cards it shows (`materialCounts`). Nothing about robot assembly is written on Shop Fab.
  Harel, 2026-12-26: two boxes left of the machines, in both modes (`?show=post`, `?show=organise`): **Post Processing** (glowing purple,
  only while parts wait) and **To organise** (yellow, `PlaceView.tsx`): `parts.kept_in` = P-P Box / Machining Box / system QA Drawer / system
  Drawer, and `homeOf` (`lib/parts/keptIn.ts`) = where its status says it belongs; moving a part to QA asks "In <system> QA Drawer?".
  A part not in its place has a yellow button that puts it there; no system name on these cards.
  In Work a part moved to P-P or QA stays, dimmed and struck through with Undo and its status still changeable, until the member
  leaves (`sent` in `FabView`; Harel, 2026-12-27); Finished (closed) = their own
  batches. Work's open batch is always below its row, never beside it: a strip beside stretched every card.
  Auto Layout packs by the parts' real outlines (`fab/shapes.ts`; Harel, 2026-12-29), the gap edge to edge, never in another part's hole by
  itself. An outline is the part's whole shadow (`drawing/shadow.ts`) with only the holes that go through; the window nests, not the server.
  Its "Create layout in Onshape" (`fab/onshapeLayout.ts`) places another document's parts only from a version:
  Onshape answers 400 for a microversion, so `versions/versionAt.ts` finds or makes one (2026-12-24).
  A new version is slow the first time (over a minute), so a part unchanged since its release goes in from its
  system's current BOM version. `layoutSig` (`fab/layout.ts`) says whether Update layout is needed.
  A batch's sheet (plan/batch-stock-moves.md, Harel 2026-12-24): a started batch has a "Which sheet?" button (no window by itself; Harel, 2026-12-28), the end
  of its cutting which offcut goes back. `batch_stock` holds the answers; what to ask is worked out from the parts
  (`batchCut` in `lib/fab.ts`, `stockQuestion` and the suggested sizes in `fab/stockPlan.ts`, pure), the moves are in
  `fab/batchStock.ts`, the window in `BatchStockWindow.tsx`. It opens by itself only for the member whose change
  raised it (`didMove` in `FabView`); others get the card's button. Factory and print packs never ask. "Season needs"
  is for the whole season, so what batches took counts toward it (`takenForBatches`, `seasonLeft`).
- Long lists of cards (speed check, 2026-12-23): `PartCard`, `PartListRow` and `ItemCard` are `memo`, so a
  save or a tap redraws only the cards it changed. Keep it that way: server lists go through `useSame`,
  a handler per card through `useById`, context values are memoized (no `() => …` or `{…}` made per card).
  Long lists draw in batches (`Gradual`, `useProgressive`) and off-screen cards are skipped
  (`content-visibility` on `.card-grid` in `globals.css`; its sizes stand for a card's height). Big
  windows and three.js load when opened (`lazy` + `warmUp`); the zod schema of part edits is in
  `parts/changesSchema.ts`, never imported by a client file. Pictures in `public/categories/` need a
  `.webp` beside the `.png`. First-load JS per page: `node scripts/first-load-js.mjs .` after a build.
- Data loaders for pages: `src/lib/data/`. The `(app)` layout must stay light: it runs on every
  navigation and every save.

## Gotchas

- Browsers run server actions one at a time: slow reads (search, popups) go in GET route handlers.
- A Drizzle query runs again each time it's awaited: wrap it in `Promise.resolve()` to share it.
- State that must be one per server process (a queue, lock, pause, or something a route keeps for an action) goes
  through `processState(key, init)` (`src/lib/processState.ts`): the build loads a server file once per bundle (pages and
  actions, API routes, instrumentation), so a module-level `Map` is two.
- Supabase egress (5 GB/month free) ran out re-reading small tables on every render (2026-11-11), so
  reads are cached. The database is on our own server since 2026-12-24; the caches still spare its one CPU.
  Whole-table / per-page reads go through `cached` / `cachedQuery` (`src/lib/data/cache.ts`): kept
  in the server's memory until a watched table's counter in `data_versions` moves (deferred
  triggers, migration 0083). A new table to watch = its triggers in a migration + `Watched`.
  Never cache inside a transaction (`exec === db` only) or anything with signed URLs.
  Big lists use `cachedRows` (same file): when only the tables its row version covers moved, it
  compares (id, version) in the database and fetches just the changed rows (part lists, stock use,
  `liveStatusRows`, the shelf, materials; audit 2026-11-25 PERF-9). A column from a joined table must be
  in that version (`partVersion` in `data/parts.ts`), or its change is missed. The Versions window's list
  is read when it opens (`GET /api/systems/<id>/versions`); `FastLink` drops its full prefetch after 2 s,
  or every save renders each hovered page again (2026-12-23). The built 3D model is kept in memory per
  row save time (`memoBuilt` in `model/build.ts`).
- Egress meter (`src/lib/data/meter.ts`, hooked in `src/db/index.ts`): Postgres result bytes per
  query shape, in memory. Server log every 15 min and per UTC day (`journalctl -u orbitparts |
  grep "egress db"`; `egress db label …` lines name each label's SQL); today's totals in the full
  `/api/cron/health` report.
- Supabase's transaction pooler (6543; only if the data moves back): node-postgres, no prepared statements, don't add pool
  startup options without testing them there.
- "Couldn't check the sign-in" isn't "signed out": use `checkSession` (`src/lib/supabase/session.ts`), whose
  "down" gets a 503 page, never `/login`, which makes the service worker clear the device (2026-12-24).
- Sign-in is checked with `getClaims()` (`src/lib/auth.ts`, `src/lib/supabase/proxy.ts`): the project
  signs sessions with ES256 keys, so it verifies locally. Don't call `getUser()` per request (a Supabase
  Auth round trip). The pool keeps connections 10 min idle (`src/db/index.ts`): each new one is
  ~5 KB of egress (2026-11-21).
- Absolute URLs to our own site (OAuth redirect_uri, redirects built from an origin): use
  `publicOrigin(request)` (`src/lib/origin.ts`). Behind Caddy `request.nextUrl.origin` is
  `https://localhost:3000`, so build redirects as `new URL(path, publicOrigin(request))`. Only
  `request.nextUrl.clone()` redirects (as in `src/proxy.ts`) come out right on their own.
- Next 16 `error.tsx` gets `retry`, not `reset`. Read `node_modules/next/dist/docs/` before using
  an API you haven't checked.
- Dates are written one way, "4 Dec" (the year only when it isn't this one): `shortDay` / `dayAndTime` in `src/lib/dates.ts` (Harel, 2026-12-25).
- A new page exports its tab title: `metadata = { title: "Shop Fab · OrbitParts" }`. Accent text is the classic Orbit blue
  in dark mode too: never lighten it (Harel, 2026-12-25).
- Dates in client components: `LocalTime` (`src/components/ui/LocalTime.tsx`), or hydration breaks.
- UI: tokens and utilities in `src/app/globals.css`, primitives in `src/components/ui/`, windows in
  `src/components/Dialog.tsx`. Touch targets ≥ 36px on `pointer-coarse`, `tabular-nums` for numbers,
  `active:scale-[0.98]` on pressables. Test at phone width; the shop uses phones.
- Don't run Prettier: the repo isn't formatted with it (long lines are fine).
- Comments say why, in plain words; product decisions carry "(Harel, YYYY-MM-DD)".
- Design notes behind the code: `plan/` (historical; the code wins when they disagree).
