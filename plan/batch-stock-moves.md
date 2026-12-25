# A batch moves the stock (plan, 2026-12-24)

Idea 5.3. Status: **built 2026-12-24** on
`claude/batch-stock-moves-a4b1fc`, deployed 2026-12-25. Wanted by release, about 23 Jan 2027. Harel's answers: "Season needs"
is for the whole season; Zivudim and Beth El never cut on our sheets.

When a Shop Fab batch starts, the app asks which sheet it takes. When the cutting is done, it asks which offcut goes
back. The shelf count then follows the work without anyone opening Inventory.

## 1. On a phone

**Start.** You move a batch to In process. A window opens from the bottom:

> **Take the sheet?** Laser · 6.7mm 6061
> **1 × 500×300** · 2 on the shelf · map icon
> [ Take it ]
> Other size · Same sheet as another batch · Not from our shelf · Later

- **Take it**: one tap, the sheet leaves the shelf.
- **Other size**: every piece on the shelf with − / +, the ones that fit marked. For several sheets or mixed sizes too.
- **Same sheet as another batch**: listed only when a batch of the same material has a sheet out now.
- **Not from our shelf**: saved as the answer, never asked again for this batch.
- **Later** (or closing the window): the batch card keeps a small "Which sheet?" button that anyone can press.

**Finish.** When the last part is off the machine:

> **Keep the offcut?** 500×300 taken by Dana
> [ 300 ] × [ 180 ] mm · [ Keep it ]
> Add another · Nothing left · Later

The size is filled in from the layout and can be typed over.

**On the open batch card**, one line says what happened: "1 × 500×300 taken · 300×180 kept", with Undo and Take another.

**Tubes and bars** ask once, at the start, since the bar goes straight back on the rack: "Cut 889 mm off a 2000 mm
bar? 1111 mm goes back."

## 2. Rules

### When it asks

A batch has no status of its own: the page works it out from its parts (`batchStage`). So the question depends on where
the parts are and on what was already answered, not on one button.

| Batch | Answer saved | What shows |
|---|---|---|
| A part is being cut at the batch's machine | none | "Take the sheet?" |
| Every part is past that machine | sheet taken, no offcut answer | "Keep the offcut?" |
| No part started | sheet taken | "Put the sheet back?" |
| Anything else | | nothing |

- **Gcoded doesn't count as started**: the G-code is ready, the sheet is still on the shelf.
- **"Past the machine" is not "Finished"**: laser parts that go on to Bending sit in the batch for days, and the
  offcut is free right after the laser.
- The window opens by itself only for the member whose change started or finished the batch. Everyone else sees the
  button on the card. A change from Claude or the part window shows the button too.

### Not asking twice

One saved answer per batch, with a unique index, so two phones pressing together take one sheet; the second is told who
took it. A part sent to Reproduction and started again does ask, since it needs new material.

### Which sheet is suggested

1. A layout was saved in Auto Layout: the sheet picked there, if the shelf still has it; else the smallest piece that
   holds the saved layout.
2. No saved layout: the same maths Auto Layout runs when it opens (`advisePlate`).
3. Nothing fits on one piece: the biggest piece, then the smallest that takes the rest, and so on, **within what the
   shelf holds**. Today's "it takes 5 sheets" doesn't look at how many there are.
4. A part with no saved 3D shape: its measured size from the BOM's geometry. With neither, the window says "2 parts
   weren't measured, check the size".

It never calls Onshape. Auto Layout's own route may fetch a sheet metal part's flat pattern (1 call), so this asks it
for saved shapes only. The nesting runs in the browser, not on the small server.

### Which offcut is suggested

The biggest rectangle left beside or above the parts, less the gap, rounded down to 10 mm. Several sheets: the last one.
Smaller than **150×150 mm** (plate) or **200 mm** (bar): no question at all. Both numbers go in `src/config/rawStock.ts`.
The size is a suggestion only: the cut made in CAM may be laid out differently.

### Two batches on one sheet

The second batch points at the first one's sheet and takes nothing. The offcut is asked once, when the last of them is
done. "Put the sheet back?" shows only when none of them started.

### Cancelling and undoing

- Batch dragged back to Ready to Fab, or Undo pressed: "Put the 500×300 back?" Yes, or "It's already cut".
- Delete fab with a sheet out and nothing cut: the delete window has a "Put the sheet back" tick, on by default.
- Undo on the batch line puts back the exact pieces and takes the kept offcut off again.
- If the offcut was already used by someone else, Undo says so and changes nothing.

### Factories and printers

Factory Fab packs (Zivudim, Beth El, ARAN, PCBway) and 3D Printing never ask. **Hadasa asks**, since its batches are on
Shop Fab; "Not from our shelf" is one tap. Blocks and filament never ask.

## 3. Does the same material count twice?

| Count | Result |
|---|---|
| Robots' need (`usage.ts:53-64`) | Safe. Every Raw Stock category that ships is a sheet one, and those need 0. |
| **Season needs** (`season.ts:48`, `restockShort` in `data/inventory.ts:145`) | **Counts twice.** Need 10, shelf 10, cut 3: it says "3 short" and orders 3 more. |
| Raw stock planner (`rawStock.ts`) | Counts twice between In process and Post Processing: the sheet is off the shelf, but its parts still ask for one. |
| Material that ran out (`parts/runOut.ts`) | Right: after the last sheet, the next part that picks it orders more. |

The season case already happens today to anyone who presses − on a sheet; this feature would do it all the time.

Fix in this build: sheets that batches took this season (less the offcuts kept) count toward the season need. The "raw
stock" session plans that need, so the sum goes in one helper, `takenForBatches()`, for both to use. The planner change
is left to that session.

## 4. Traps in the stock code (each one tried)

1. **`undoMoves` loses the size.** A move keeps only a share of a sheet. Undoing a 500×300 (0.075 of a 1000×2000) puts
   back "1/12 of a sheet". So the pieces are saved with the batch and put back by size.
2. **Taking a size that isn't there cuts a bigger sheet.** With no 300×500 left, `moveStock` turns a full sheet into a
   1000×1850 strip nobody cut. With nothing on the shelf it does nothing, silently. So the item is locked and the
   piece checked first: "Someone took the last 500×300".
3. **An item with no sheet size counts any offcut as a whole sheet.** The offcut isn't offered there; the window asks
   for the item's Size first.
4. **500×300 and 300×500 become two rows.** The offcut joins the row that exists, either way round.
5. **`batchStock` reads plates only** (`batchLayout.ts:201-205`), and doesn't pass the category, so tubes miss their
   2000 mm default.

## 5. The hook, for ordering the builds

There are many ways to start a batch: the card's status menu, a drag, a single part's status or its +, Fab, joining a
batch, the part window, Claude. They all end in `applyEachPartChanges` (`src/lib/parts/apply.ts:67`), which doesn't know
about batches.

- **This feature: client.** A pure `batchCut(members, machine)` → "waiting" / "cutting" / "cut" in
  `src/components/fab/fabModel.ts`, beside `batchStage` (:68). `FabView.tsx` remembers the parts this member just moved
  in `save` (:91), `submitFab` (:316), `moveInto` (:429) and `drop` (:459), and opens the window when their batch comes
  back needing an answer. Nothing is added to `apply.ts`.
- **Time estimates** needs the server, so its times belong in `applyEachPartChanges`, where `partEvents` is called
  (:140). It should use the same `batchCut` meaning; the function has no React in it and can move to `src/lib/fab.ts`.
- **Next up** also edits `FabView.tsx` and `fabModel.ts` (sorting, a card). If its card starts a batch through `save`, it
  gets the question for free.

**Suggested order: Next up, then this, then Time estimates.** Raw stock can go before or after; only `season.ts` and
`data/inventory.ts` are shared.

## 6. Files

| File | Change |
|---|---|
| `src/db/schema.ts` + a migration | table `batch_stock` |
| `src/lib/fab/stockPlan.ts` (new, pure) | which pieces, bars, the offcut |
| `src/lib/fab/batchStock.ts` (new, server) | take, share, keep, put back: one transaction each, through `moveStock` |
| `src/lib/fab/batchLayout.ts`, `api/groups/[groupId]/layout/route.ts` | tubes in `batchStock`, a saved-shapes-only mode |
| `src/app/(app)/groups/actions.ts` | four actions (`requireCapability("work")`, like today's stock − / +), Delete fab's tick |
| `src/lib/data/groups.ts`, `fab/page.tsx` | each batch's answer |
| `src/components/fab/BatchStockWindow.tsx` (new) | the window |
| `fabModel.ts`, `FabView.tsx`, `BatchCard.tsx` | the hook, the button, the line |
| `src/lib/inventory/season.ts`, `src/lib/data/inventory.ts` | sheets taken count toward the season need |
| `src/config/rawStock.ts`, `hebrew.ts`, the Shop Fab tutorial and its `.he.ts` | sizes, words |

**Table `batch_stock`**: batch (kept when the batch is deleted), item, answer (taken / not ours), pieces taken, pieces
kept, the share of a sheet for each, whose sheet it shares, who and when for taking, closing and putting back. One open
row per batch. Row level security on. It only adds, so the old code runs on it. Next free number is 0132; renumber at
build time.

In the item's history the sheet shows as "Used" and the offcut as "Returned", reasons that exist already.

**Tests**: the pure planner (saved layout, none, several sheets, a short shelf, bars, offcut sizes); database ones for
two phones at once, a piece already gone, exact put-back, a shared sheet, a deleted batch, and the season count.

**Size: medium**, about 900 lines with tests. No new service, nothing to pay.

## 7. Left out

- Suggesting which batches to put together on one sheet.
- Drawing the leftover shape, or L-shaped offcuts.
- Labels on offcuts, or a place of their own on the map.
- Asking about batches already in process on the day it goes live: they get the button, no window.
- Taking or keeping stock through Claude (MCP).
- The planner fix (section 3): raw stock session.

Built differently from the plan: the window has its own route (`api/groups/[groupId]/stock`), so Auto Layout's code is
unchanged; `batchCut` is in `src/lib/fab.ts`; the bar window shows the length that goes back, not a sentence.

## 8. Questions for Harel

1. **"Season needs: 10" on a plate: 10 for the whole season, or always 10 on the shelf?** The plan assumes the whole
   season, so a sheet that was cut isn't ordered again.
2. **Do Zivudim or Beth El ever cut on sheets we bring?** The plan assumes never, so their packs don't ask.

Assumed unless he says otherwise: offcuts under 150×150 mm (bars under 200 mm) aren't kept, and Hadasa asks.

## 9. Not checked

- How many plates in the live inventory have a sheet size filled in. Those without one get no size suggestions, so it is
  worth a look before release.
- Take, Keep and Undo pressed on a signed-in page against a real database: the windows were tried at phone width on
  made-up parts, the stock moves by the database tests.
- Dragging, ＋ Fab and Reproduction opening the window: same code path as the status menu, which was tried.
