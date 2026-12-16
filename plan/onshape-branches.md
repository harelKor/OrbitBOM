# Robot A / Robot B as Onshape branches (plan, 2026-12-16)

Harel, 2026-12-16: Robot B is manufactured first, then Robot A. When Robot B goes out, the Final
documents and the top-level robot CAD document each get a "Robot B" and a "Robot A" branch. The
BOM stays linked straight to the Final (no Manufacture documents). Robot B and Robot A are two
robots in the app (kinds `robot_b` / `robot_a`); each one's links (systems' `assembly_url`, the
robot's `main_assembly_url`) point at its own branch's workspace. Basepart documents aren't
branched. Today the app holds only off-season projects, so nothing in production needs re-linking:
Robot B is created on its branch, Robot A later on its own.

## What already works

An Onshape branch is a workspace of the same document, and every link keeps its workspace id
(`/w/<wid>`). Read through that workspace, each robot already stays on its own branch:

- Update BOM's change check (`currentmicroversion` of the link's workspace), the BOM read, shape
  fingerprints (Part Studio revisions are per microversion), the "BOM release" version (made with
  the link's `workspaceId`), Update CAD's check and pins, the 3D models (`buildModel` reads each
  link / pinned ref), snapshots, comments, To Fab, assembly. All rows are per robot / per system.
- Changing a system's link in its settings resets `docMicroversions` / `followedVersionId`
  (`robots/actions.ts`).

## What breaks: anything that reads "the document's versions" as one list

The list (`GET documents/d/{did}/versions`, kept as `doc-versions:<did>`) holds both branches'
versions. Today:

| Where | What goes wrong |
| --- | --- |
| `newestVersion` (`versions/detect.ts`) for systems with Follow versions | takes the newest version in the document: a Robot A version becomes Robot B's next BOM (and the other way round) |
| `commitModelUpdate` sub-version parent (`versions/cad.ts`) | "V12 v1" hangs off the newest version of either branch |
| `nextVersionName` (`docVersions.ts`), used by BOM release and Update CAD | numbers count both branches, and names don't say which robot |
| CAD page version tree (`loadSystemReview`, `basepartTree`, `buildTree`), its Refresh | shows both branches' versions; "ahead" marks the other branch's |
| `panelVersion` (`reviews/panelVersion.ts`) | a panel comment in the workspace lands on the other branch's newest version |
| Onshape panel `isAt` (`app/onshape/panel/page.tsx`) | matches a system by document + tab only, so the panel on one branch opens the other robot's system (whichever comes first), and Update BOM / Update CAD from there act on the wrong robot |

Not affected: Insert's "From robot 3D view" (per system `cad_updates`), Insert from shelf (the
shelf's source documents aren't branched), fab layouts document, deleted versions (version ids are
unique), the Basepart trees.

## Step 0: how Onshape says which branch a version is on (before any code)

Onshape's docs show a `parents` field on version records but don't say what it holds, and show no
workspace record. One read of a branched document's `versions` and `workspaces` (2 calls, API
Explorer with Harel's account, or a temporary log line) settles which of these the code uses:

1. A version record names its workspace or branch: filter on it directly.
2. Versions name their parent version, and the workspace record names its newest or branch-point
   version: walk the chain back from the branch's tip.
3. Neither: anchor on what the app knows (versions it made itself with a `workspaceId`, versions
   the panel saw open in a workspace) plus the parent chain; failing that, the version name's
   "ROBOT B - " / "ROBOT A - " prefix (below) for versions students make by hand in Onshape.

## As built (2026-12-16)

- `src/lib/versions/branches.ts` (pure, `branches.test.ts`): `branchOf`, `branchVersions`
  (lineage walked back from the workspace's `parent`; fallback: the other robot's name prefix),
  `nextVersionName(versions, prefix)`. `docVersions.ts`: `readBranchVersions` reads the
  workspaces (1 call) only when the version list changed since they were read; `addKeptVersion`
  moves the branch's tip itself. The server logs `onshape branches did=… by=lineage|names|single`.
- **Only once the document is split**: robots default to kind Robot A, so the prefix and the
  split start when the document has more than one workspace ("single" until then). A Robot B
  document before branching keeps plain "V5".
- Step 0 isn't done: the field names (`parent` / `parents` on versions and workspaces) are read
  tolerantly. After the first deploy, `journalctl -u orbitparts | grep "onshape branches"` must
  say `by=lineage` on a branched document; `by=names` means Onshape names the parent otherwise.
- Robot labels (fix 8): `src/lib/robotScope.ts` (client) and `src/lib/data/robotScope.ts`.

## The fixes

1. **A link's branch.** `branchOf(link)` = its workspace id. The kept version list also keeps
   each version's branch (or parent), so one read serves both robots: `keepDocVersions` stores the
   raw fields, and `branchVersions(did, wid)` filters on read. No extra Onshape calls on the
   normal path; at most 1 more (`workspaces`) when a list is first read.
2. **Follow versions.** `newestVersion(client, did, wid)`: the newest version on the link's
   branch, plus the versions before the branch point (shared history, the first sync's root).
3. **Version names (Harel, 2026-12-16): "ROBOT B - " / "ROBOT A - " prefixes**, each robot
   numbered on its own: "ROBOT B - V3 BOM release", "ROBOT A - V3", sub-versions
   "ROBOT B - V3 v1". The prefix comes from the robot's kind (`robot_a` / `robot_b`); projects and
   practice robots keep plain "V12". `nextVersionName` counts only the branch's own versions.
4. **Update CAD sub-versions.** The parent is the newest version on the draft's workspace branch.
5. **CAD page tree, Refresh, panel comment version.** Built from `branchVersions`; "ahead" only
   counts the system's own branch. Robot-level trees the same with `main_assembly_url`.
6. **Onshape panel.** `isAt` matches document + tab + workspace. On a version, the version's
   branch picks the robot. A tab linked only on the other branch says so ("This is Robot B's
   Intake, on the Robot A branch") and offers Link to Robot A (same system name pre-filled),
   never the other robot's system.
7. ~~Drawings sync fallback~~: not needed. It only looks at the default workspace for a system
   linked at a version link, and branched robots are linked to their workspace.
8. **Every action says which robot (Harel, 2026-12-16).** On robots of kind Robot A / Robot B the
   robot's name goes with the action wherever it's done or shown: the Onshape panel's header
   (robot + branch), Update BOM / Update CAD buttons and their Commit windows ("Update BOM ·
   Robot B · Intake"), the panel's comment box, toasts and errors after a commit, the CAD page's
   version tree heading, Recent actions / AI logs / part history rows, and the MCP tools' previews
   and results (`update_bom_from_onshape` etc.).

## Copy Robot B's setup to Robot A (new)

Robot B is fully set up first. When a Robot A system is first synced and another robot's system
is linked to the same document and tab on another branch (its "twin"), the app matches the parts
and offers once, after the first sync (panel home and the system page):

> Robot B's Intake has 84 of these 91 parts unchanged. Copy their setup from Robot B?
> [Copy setup] [Not now]

- **Matching**, per part, against the twin's parts: same Onshape part (`sourceEid` +
  `onshapePartId`, which a branch keeps) with the same shape fingerprint (`shapeSig`) = unchanged;
  same shape and name under a new part id = unchanged too. Same part with a changed shape =
  changed: listed, not copied. Manual parts match by name. COTS parts match by Onshape part and
  name.
- **Copied** (what a member sets up, as Robot A Spares copies it in `spares.ts`): name, part
  number, description, classification, material and its inventory item, processes (with nothing
  done), DXF face, box quantity, COTS links / price / category, designer, note, drawing link, the
  drawing (`part_drawings`, the same shape so its edits still fit) and uploaded files (copied in
  R2, free: a few Class A operations).
- **Not copied**: statuses and progress, counts, orders and restock, assembly and In Robot,
  spares (Robot A sets its own), priority and deadline.
- Written through `planPartUpdate` + `applyEachPartChanges` as one batch "Copied setup from
  Robot B": one Undo, shows in Recent actions. A member chose it, so nothing waits in To Review.
- Never overwrites: only fields Robot A's part hasn't set. After "Not now", the system menu keeps
  "Copy setup from Robot B" for later (also picks up parts that match after a later Update BOM).
- Works either way (Robot A → Robot B too), but the prompt only shows when the twin has set-up
  parts.

## Tests

Unit tests for the branch filter, naming and panel matching (`tree.test.ts`, new
`branches.test.ts`) and the part matching (new `twins.test.ts`); `follow.db.test.ts` and
`versions.db.test.ts` with a two-branch version list; a db test for Copy setup (fields copied,
nothing overwritten, one batch, Undo); `npm run test:db` before pushing. No schema change unless
step 0 needs one.
