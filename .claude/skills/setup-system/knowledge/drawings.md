# How the team draws

From all 40 drawings of a finished system (1690-26-400, read 2026-12-23) and Harel's answers the same day.
Evidence and counts: `plan/drawing-knowledge.md`. Rules marked **(Harel)** win over anything a drawing shows.

## Before drawing

1. Know what goes in each hole: `npm run cad -- part <folder> <n>`. A fit names the thing that fits, and the
   geometry alone can't tell you.
2. Sizes come from the geometry, never from memory. The table below is for recognising a size.
3. Say only what the maker can't get from the DXF or STEP: stock, fits, taps, depths, what was done to a
   bought part. A typical plate has its thickness, X and Y, and 1 to 4 notes.

## Views

| Part | Views |
|---|---|
| Plate | Face + edge view + small isometric |
| Plate worked from both sides | Also `back`, with the back's notes on it |
| Shaft, standoff, tube, spacer | Side + end + isometric |
| Bought part that was cut | Side + isometric; the face when it shows something |
| A depth no outside view shows | A `section` through it, with the depth on it |
| Bent sheet | The profile big, with every leg, angle and the thickness, + the flat-on views |

The first draft brings the isometric and the back. Small parts 1:1 to 4:1, plates as big as fits.

## Dimensions

| Part | Always |
|---|---|
| Plate | Thickness, overall X and Y (Harel). Depth of each pocket or step, on a section or the edge view |
| Hex shaft | Length, across flats, bore. Each turned end: its diameter **and** its length (Harel) |
| Round part | Length, outer Ø, and bore or wall. A thin tube gives its wall |
| Bushing, hub | Every diameter, every length, the flange's thickness |
| Bought part that was cut | Only the sizes that were changed. `hide` the draft's overall sizes if they weren't |

- **No hole positions (Harel)**: the DXF has them. No plain clearance holes either.
- **Tolerances (Harel)**: ±0.1 on the length of a shaft or a standoff (the draft puts it), nothing else unless a
  member says so. Then set it with `set_tolerance_mm`, never typed in the text: QA reads it there.

## Notes

- **A fit** (`add` with `fit`): the three lines are `light press fit for` / `<name>` / `Ø28.7`. Give `part_id` or
  `item_id` so it links and QA checks it. Bearings are light press; a tube +0.1 mm is a precise slip, +0.2 a
  slip (Harel).
- **Several holes alike (Harel)**: one note, an arrow to each, a count (`3× …`). Pass all their ids.
- **A recess that only gives room (Harel)** (a bearing's flange, an insert): `clearance_for`, and only when a
  real part sits there. An empty recess gets no note.
- **Fits that aren't round**: a slot, a pocket or an outside size gets a dimension with words: 6.86 `slip fit for
  6.7 plate`, Ø203.1 `inside the 8in bearing`.
- **Taps**: a shaft or standoff says `M5 tapped, both ends` at the bore; one 15 mm or shorter, `M5 tapped`. M5 only: no M4
  on the robot (one wheel hub is the exception).
- **Countersinks** are noted. So is what a size can't say: `remove one flange`, `start with 6.7 plate`.
- **A bought part's own name** goes on its drawing: `28T ALUMINUM SPUR GEAR (20 DP, 1/2" HEX BORE)`, with what
  to cut. A gear made here needs its teeth and pitch.

## Recognising sizes

| On the part | What goes there |
|---|---|
| Ø28.7 | 1/2in hex bearing |
| Ø22.35 | 3/8in hex bearing |
| Ø16.1 | 8x16x5 bearing (always x5, Harel) |
| Ø27.1 | 20x27x4 bearing |
| Ø203.1 outside | Inside of the 8in bearing |
| Ø18.1, Ø24.75 recess | Room for a bearing's flange, no fit |
| Ø11 recess | Room for an insert, no fit |
| Ø20.1, Ø25.1 / Ø20.2, Ø25.2 | 20 / 25 mm tube, precise slip / slip |
| Ø8 outside, Ø8.1 hole | 8 mm bearing's bore; a hole for that 8 mm end |
| 6.86 slot | 6.7 mm plate |
| Ø4.2 in a plate; Ø4, Ø4.2, Ø4.32 bore in a shaft or standoff | M5 tapped |
| Ø5.2 | Rivet hole, no note |

Metric bearing or tube + 0.1 is a fit, + 0.2 an easy one; inch bearing + 0.125. A size that fits the pattern but
isn't here: check what sits there, then add it.

## Doing it

- `get_drawing`: every hole's `id`, `view`, depth and side, `pockets`, `overlaps`, the open `checklist`.
  `corners: true` lists the points `add_dimensions` can go between.
- `edit_drawing` previews with a picture. Look at it, fix, preview again, then apply.
- A note that sits badly: `move` it (mm on the sheet). A view: `set_views`. The draft's own wrong note: `hide`.
- `add` and `add_dimensions` find free space; on a full sheet, make the main view a little smaller first.

## Check before you finish

- Every bearing bore, tube hole and tap has its note, naming what goes there.
- Every turned step has a diameter and a length; every round part has an outer Ø and a wall or bore.
- The name in the block is this part's (4 of the 40 weren't).
- Nobody has to guess what was cut on a bought part.
- Arrows reach the right holes, nothing overlaps, and `tick` only the lines you checked.
- Not sure what fits a hole? Leave the note out and tell Harel which hole.
