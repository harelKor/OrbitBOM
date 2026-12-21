# Drawings locked at release (DRW-1, 2026-12-21)

Today a part's app drawing (`part_drawings`: `part` geometry + `edits`) stays editable after the
part is released, and Make drawings / Regenerate redo it from the newest Part Studio, so what the
shop prints can change under a part that may already be cut.

## Product

- **When it locks.** A made part is *released* while it has a fab lock (`parts.released_snapshot`,
  set by `lockRelease` on Released / Reproduction / Secondary Production and by "Update fab
  version") and its status isn't Not Started. While released, its drawing is locked: what it is
  now is what the shop prints. Every new release (or Update fab version) locks the drawing as it
  is at that moment and clears any flag. Parts already released when this ships are locked at once.
- **Locked.** The editor opens read-only with "Released · Unlock to edit". Save, Regenerate,
  Delete, Add view's picture upload, Make drawings (it skips the part: "Released: unlock its
  drawing first") and the MCP `edit_drawing` are refused on the server too.
- **Unlock.** Admins and CAD (`draw`). Asks for a reason ("hole moved to 6.5 mm"). The drawing as
  it was is kept as the *released copy*; CAD edits a working copy.
- **What the shop sees.** Print / download / the drawing window always show the released copy
  while the part is released. Once CAD saves a change after unlocking, the part's drawing button
  carries a dot and the window says "Drawing changed after release: <reason> (<who>, <when>)",
  with "See the new drawing" (view only) and "Got it" (any member with `work`) to clear it.
- **Lock again** (CAD, in the editor, my addition to the default): the edited drawing becomes the
  released copy without changing the part's status, so a fixed note reaches the shop without
  re-releasing the part. The flag stays until the shop presses Got it or the part is re-released.
  "Unlock" without saving anything and then Lock again changes nothing and flags nothing.
- **A drawing first made after release** (none existed when it was released) starts unlocked
  ("Made after release"), the shop sees it as it is, no flag; CAD locks it when it's done.
- A part moved back to Not Started is no longer released: its drawing edits freely, as today.

## Data (migration)

`part_drawings` gets two nullable columns:
- `released` jsonb: the released copy while unlocked: `{ rev, part, edits, updatedAt }`. Null while
  locked (the drawing itself is the released one) and for unreleased parts.
- `lock` jsonb: `{ unlockedAt?, unlockedBy?, reason?, changedAt?, seenAt?, seenBy? }`.
  `unlockedAt` set = unlocked; `changedAt` = last save after unlocking (with a released copy);
  the flag shows while `changedAt` is newer than `seenAt`.

`lockRelease` (one place every release goes through) sets both to null in its transaction.

## Code

- `src/lib/drawing/lock.ts`: pure rules (`isReleased`, `drawingState` free / locked / open,
  `shopCopy`, `changeFlag`) + tested; `src/lib/drawing/lockDb.ts`: `unlockDrawing`, `relockDrawing`,
  `seeDrawingChange`, `saveDrawingEdits` (row locked `for update`; used by the editor's PUT and
  MCP), `resetDrawingLock` (from `lockRelease`).
- `GET /api/parts/<id>/drawing` serves the shop copy (`?live=1` the working copy, for the editor)
  with `lock` state; title block quantity / material / revision from the fab lock while released.
- `POST /api/parts/<id>/drawing/lock` `{ action: unlock | lock | seen, reason? }`.
- QA lines read the shop copy (`qa.ts`).
- Editor: read-only (tools and side panel inert, sheet clicks ignored, keys off) with the Unlock
  button; banner "Unlocked: <reason>" with Lock again when open. `DrawingPreview`: the flag notice,
  See the new drawing, Got it. Part card / To Fab row: the dot when flagged (`drawingChanged` in
  `CardPart`, from `part_drawings.lock`).

## Known limits

- An added angled view's picture lives in R2 under the view's key: redrawing that same view while
  unlocked changes the picture the released copy shows too. Added straight views are rebuilt from
  the kept geometry, which Regenerate while unlocked replaces. Both rare; the notes and sizes of
  the released copy are kept exactly.
