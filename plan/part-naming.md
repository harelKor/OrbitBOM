# Part naming: rename in Onshape, and the Naming panel (plan, 2026-12-19)

Harel's ask: names set in the app should reach Onshape (not every part is in the Basepart, and the
Final can't rename them), plus a Naming panel on the system page that numbers a system's parts
1690-27-3xy-nnA, with a Suggest button that groups them. Plan only; nothing is built yet.

## What's there today

- `parts.onshapeName`: the name from the Final's BOM. It is part of the part's **identity**
  (`partKey` = document | Part Studio | partId | name, `src/lib/onshape/bom.ts`).
- `parts.displayName`: the app's rename (null means use the Onshape name). `partTitle()` shows
  `displayName ?? onshapeName`. Edit mode renames from the part window (`NameField`).
- `parts.partNumber`: Onshape's "Part number" property, read-only in the app. The team puts the code
  in the name, and everything already finds it anywhere in the name: `extractPartCodes`
  (`drawing/drawingMatch.ts`, which already knows the letter: "1690-26-411-01A") and `subCodeOf`
  (`assembly/groups.ts`: 1690-26-421-01 gives sub-assembly "42").
- Robot year: `robots.year` (2027 → "27"). **No system number** is stored anywhere, so the 3 in
  300 doesn't exist yet. No team prefix either (drawing names also show 1691-26-431-…).
- `assembly_subs` already names sub-assemblies per code (the Assembly page).
- `systems.push_names_to_onshape` is an FRCBOM leftover: nothing reads it.
- The app never writes part properties to Onshape today. The OAuth app already has write access
  (Insert writes to Part Studios).

### What blocks a rename today

If a part is renamed in Onshape, the next BOM check can't pair it with the app's part. The
identity changes, and the two fallbacks in `planMerge` (`sync/merge.ts`) both need the **same
name**. So the check shows the part as **removed + added**, and committing hides the old part
(with its status and counters) and adds a fresh one. This has to be fixed first, whatever else
we build.

## 1. Rename in Onshape (part window)

**UI:** a small Onshape icon button beside the name in `PartDetails`. It shows only when the app's
name differs from Onshape's, on a synced part (not manual or spare), for a member who can rename
(Edit mode). Tooltip: "Rename in Onshape". A tap writes the name and shows a toast: "Renamed in
Onshape: shows here after the next Update BOM". On a phone it sits in the ⋮ menu.

**The call:** `POST /metadata/d/{did}/w/{wid}/e/{eid}/p/{partId}` sets the Name property on the
part in its Part Studio. It goes through `onshapeClient(memberId)` and runs on the member's own
Onshape account, so they need edit access to that document.
- Onshape takes property writes only in a **workspace**, never at a version. If the part comes in
  at a version (`sourceWvm = "v"`), we write to that document's workspace. Part ids stay the same
  across versions.
- Same document as the Final: we already know the workspace from the assembly link. Linked
  document: one call to get its default workspace, kept in `onshape_cache` for good.
- The Name property's id: one GET the first time, then kept forever.

**Cost:** **1 call per part**. Plus, once for the team, 1 call for the property id, and once per
linked document, 1 call for its workspace. **No new Onshape version is made.** The rename lands
in the workspace like any CAD edit.

**When the BOM sees it:**
- A system that reads its workspace sees it at the next check.
- A `followVersions` system sees it at the next Onshape version. Update BOM's "V<n> BOM release"
  makes one anyway.
- A part from a linked document at a version: only once CAD updates that reference in Onshape.
  The toast says so.
- Until then the app already shows the new name (through `displayName`), so nothing looks wrong.

**The next check (the fix):**
- New `parts.pushed_name`: the name we last wrote to Onshape.
- New step in `planMerge`: same Part Studio + partId, different name → the same part, renamed, when
  the new name equals `pushed_name`, or when the shape fingerprint matches (a rename done by hand
  in Onshape).
- In `detect.ts` a rename **we** pushed is taken like `SAME_SHAPE`: committed on its own, never
  shown as a change to review. A rename someone did in Onshape shows as "Renamed" in the Commit
  window, with data kept.
- When Onshape's name equals `displayName`, the button goes away.

Tests: merge.test (rename by push, by hand, partId reused with another shape) and a detect test.

## 2. Naming panel (system page)

**Opening it:** a **Naming** button in the system page header (Edit / CAD) opens a right-side panel,
about 320 px wide, styled like an Onshape feature dialog: title bar "Naming" with ✓ Apply and
✕ Cancel. On a phone it is a bottom sheet with a drag handle. While it's open, the page's list,
cards and 3D view are in **pick mode**.

```
Naming                                 ✓  ✕
1690-27-[3▾]        Letter [A]  ☐ Include COTS
[Suggest]  [+ Section]
─ 300 (no section) ─────────────────────────
  ⠿ 01 A  Bellypan                        ×
  ⠿ 02 A  Front bumper bracket            ×
▾ 310 Intake  [+ sub]  ⋮ ──────────────────
  ⠿ 01 A  Intake pivot plate              ×
  ▾ 311 Roller side plates  ⋮
    ⠿ 01 A  Side plate L                  ×
    ⠿ 02 B  Side plate R   (was 02A)      ×
▸ 320 Shooter (6)
──────────────────────────────────────────
☑ Also rename in Onshape: 14 parts, 14 calls
```

- **Picking:** tap a card or row, or click a part in the 3D view (the viewer's existing picking).
  The part joins the open section, at the end. Cards wear their new code as a chip while the
  panel is open. Tapping a picked part again takes it out. Box select (`useBoxSelect`) adds a
  batch in on-screen order.
- **Order:** drag ⠿ to reorder, or to move a part into another section. Numbers renumber live.
- **Numbering:**
  - Parts with no section get `1690-27-300-01`, `-02`, …
  - A section takes the next free tens digit (310, 320, …). Its own parts get 310-01, …
  - A sub-section gets 311, 312, …. Two levels at most.
  - The count starts again at 01 in each section and is always 2 digits.
  - Section names go to `assembly_subs`, which the Assembly page already shows.
- **Letter:** every part ends with one. It defaults to A, and a part that already has this code
  keeps its letter. Tapping the letter steps it A → B → C (or type one). The part window gets the
  same small letter control, for the "changed after it was made" case.
- **Apply:**
  - Sets every row's name in one batch through `planPartUpdate` / `applyEachPartChanges`, so Undo
    and Recent actions work.
  - With the box ticked, it then renames in Onshape (the same calls as feature 1), grouped by Part
    Studio, through the existing Update cost window that shows the count first.
  - Warns before renumbering parts that already have drawings or fab progress: drawings are
    matched to Onshape drawing tabs by code, so those tabs need renaming too.
  - The draft is kept in the browser until applied or cancelled.

### Suggest (no Onshape calls; runs in the browser on the 3D model the page has loaded)

A graph of the system's made parts. Screws, nuts and other hardware are not nodes; they only link
the parts they join. How strongly two parts are linked:

1. **Same rigid body:** Onshape Fastened mates, Groups, or a sub-assembly with nothing moving in it
   (`b` in the model's placements, from `mates.ts`). Strongest.
2. **Same Onshape sub-assembly in the Final:** the best sign of the team's intent. The model build
   already reads the tree but drops it. Keeping each part's sub-assembly path in the built model
   costs no calls, only the next rebuild.
3. **A screw through both:** `check/connections.ts` already finds screw / hole stacks.
4. **Touching faces:** BVH contact closer than 1 mm, weighted by shared area. We can reuse a saved
   Design check.
5. **Codes already in the names:** a weak pull toward the grouping the team already has.

Moving joints (revolute / slider) are where **groups (310–350)** are cut: a pivot arm and its base
are separate groups.
- **Groups:** rigid bodies are merged into mechanisms. Greedy modularity (Louvain) then moves them
  to 3–5 groups of similar size, and sub-assemblies are kept whole when we have them.
- **Sub-groups (311–314):** inside each group, the same method on the finer graph gives 3–4
  sub-groups. Small leftovers join their most-linked neighbour.
- **Order and names:** inside a section, the biggest part comes first, then outward along the
  contact chain (a plate, then what bolts to it). Each section is named after its biggest part
  ("Side plate"), and the name can be edited.
- Suggest only fills the panel; nothing is saved until ✓.

**How good it can be:** with Onshape sub-assemblies and Fastened mates in the Final, I'd expect it
to be mostly right, needing a few drags. On a flat assembly where everything is fastened together,
it falls back on contact and screws. That gives sensible clusters of parts that bolt together, but
it can't know purpose ("intake" vs "hopper") or the team's habits. Treat it as a first draft.
It should take 1–3 s on a system.

## Data changes (one migration, expand only)

- `systems.number` smallint: the 3 in 3xx. It is guessed from the codes already in the system's
  names and set in the panel's header.
- `parts.pushed_name` text: the name last written to Onshape.
- Team prefix: a constant in `src/config/naming.ts` (see question 2).
- The built model's placements get an optional sub-assembly path (R2 JSON, not the database).
- `push_names_to_onshape` stays unused (to drop later, or reuse; your call).

## Onshape calls

| What | Calls |
|---|---|
| Rename one part | 1 |
| Naming panel, Apply with Onshape ticked | 1 per part (maybe 1 per Part Studio, see below) |
| First time ever / first time per linked document | +1 / +1, then kept |
| Suggest, the panel itself, letters | 0 |
| Next BOM check | no extra; the rename rides on the normal check |

A system of 40 made parts is about 40 calls. The year's budget is 10,000, and a day's cap is
100–500. Onshape's docs show only the one-part write. If Onshape also takes several parts of one
Part Studio in one request (I think it does, but it isn't documented), 40 parts become about
5 calls. I'd try that once against a real document before building on it.

## Open questions for Harel

1. **What goes in the name?** The code only ("1690-27-311-01A"), or the code followed by today's
   words ("1690-27-311-01A Side plate")? Should the code also go into Onshape's **Part number**
   property? That's the same call, at no extra cost.
2. **Team prefix:** 1690 on every robot, or 1691 on Robot B (some drawing tabs use 1691-26-…)?
3. **System number:** one digit (1–9) set per system in the panel. OK?
4. **COTS parts:** numbered too? I'd leave them out by default.
5. **Letter:** always present (01A), even though your example showed 300-01 without one?
6. **Rename in Onshape:** ticked by default on Apply, or opt-in each time?
7. **Who can do it:** Edit mode only, or the CAD team too?

## Build order (after your go)

1. Merge / detect fix and `pushed_name`, with tests. This is needed before any rename reaches
   Onshape.
2. Rename button in the part window.
3. Naming panel (picking, sections, drag, letters, Apply, push).
4. Suggest, plus keeping the sub-assembly path in the model build.

Each part is committed locally and shown on the local site. It's deployed only when you say
deploy.
