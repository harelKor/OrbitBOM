# Settings: what the team uses

| What | Value | From |
|---|---|---|
| Printers | One each of H2D, P2S, A1, A1 mini; one Markforged Mark Two | Harel, 2027-01-01 |
| Every Bambu print | Strength profile at least: 6 walls, 25% infill, tree (auto) supports | the team |
| H2D and P2S | Have no Strength profile, so Standard with those values written in | 2027-01-01 |
| A "High" part | 60% infill. **A guess**: nobody has said the number yet | ask Harel |
| HTD pulleys | Supports inside always have to come out, and they stick | Harel, 2027-01-01 |

Claude may set walls and infill by itself, and says why for each.

## Seen in sliced layers (2027-01-01)

- **"100%" in the profiles' own grid pattern isn't solid**: it comes out as small open diamonds. Solid takes `zig-zag`, which the
  tool now sets by itself at 100%.
- **Tooth tips have a hollow line inside** with the classic wall maker, as two walls don't fill their width. `wall_generator:
  arachne` fills them. It is for the whole part, not an area.
- 6 walls already make about 2.5 mm solid along every surface. An area must reach deeper than that to change anything.
- An area with another infill joins on with no wall between. One with another number of **walls** gets walls of its own all around it, two outer
  walls back to back where they meet: good around a screw hole, a seam to pull apart in the middle of a rim.
- Thin layers over part of a print switch its tree supports to the hybrid kind.
- Solid rims plus filled tips on three double pulleys: 3 h 36 to 4 h 01, 1 g more.

## Worth knowing, general, not ours

- Walls do more for strength than infill; infill keeps walls from buckling and holds screws' pressure.
- Layers thinner than 0.12 mm gain little here and cost a lot of time.
- A hole prints smaller than drawn. Fits are in `HOLE_SIZES` (`src/config/holeSizes.ts`): don't add `xy_hole_compensation` on top
  before a printed part says so.
