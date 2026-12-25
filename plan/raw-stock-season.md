# Raw stock on the robot's Inventory page (plan, 2026-12-24)

Idea 4.1. The team reached production week with no 6.7 mm plate. Wanted by CAD week
two (16 Jan 2027). Harel, 2026-12-24, about the first plan (a page of its own under Inventory): "it should just be a
better robot in inventory page with option to view both robots". So no new page: `/robots/<id>/inventory` gets better.

## What changes on the page

- **A switch**: this robot, or **Both robots** (`?robots=both`), on a season's Robot A and Robot B. Both sections follow it.
- **Raw stock cards** say how many pieces to order instead of how many every part ever took, with what comes from the
  shelf and from orders under it, and an **Order** button. Materials with something to order come first.
- **Not counted**: parts that would need stock but have no material, or no measured size.
- The window (layout, piece sizes, parts) stays, and marks each piece Shelf, On order or To order.

## Rules

**Copies still to cut** (`leftToCut`): the bigger of the CAD quantity and the quantity released to fab, less what already
got its material. A part gets its material when its first cutting process starts (In Process), the same moment a batch
takes its sheet off the shelf (`batch-stock-moves.md`). The first cutting process is Process 1, or Process 2 when Process 1
is COTS. Reproduction is a remake: every copy again.

**Left out**: bought parts, prints, filament, blocks, parts cut at Zivudim or Beth El (Harel, 2026-12-24: they never cut on our
sheets; Hadasa works like an in-house machine and counts), and a part bought as its Process 1 on its own card (amount not 0).

**Spares**: Robot A's spares not made or started (`sparesShort`) are added to their part.

**Both robots before Robot A exists**: Robot B is made first. A Robot B system Robot A doesn't have yet (no twin link, no
system of that name) counts a second time, and the page says how many systems that is. It ends by itself (Harel, 2026-12-24).

**Order of use**: the shelf's pieces, smallest first, then full pieces on order, then new ones of the chosen size. Plates keep
To Fab's gap and margin; lengths lose a saw cut. If Needed for Season misses more than that, it wins; the two are never added.

**On order**: the amounts of the item's open cards that refill the shelf (Released to Arrived).

**Order** (`work`): only in the item's own size, since that's what an arrival adds to the shelf. A card not bought yet gets a
bigger amount (through `applyPartChanges`, so Undo works); otherwise a new card on Released. The browser sends the on-order
amount it saw; if that changed, nothing is ordered and the page refreshes.

No schema change, no Onshape calls, no cost. The layout still runs in the browser.

## With the batch-stock session

Its `batch_stock` and this page agree: a batch takes its sheet at In Process, and from then on the part no longer counts here.
Left: a batch with one part started and others still Released has its sheet, but the others still count (a small over-count).
