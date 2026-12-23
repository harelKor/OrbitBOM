# How the team draws: learned from system 400 (2026-12-23)

All 40 drawing tabs in Onshape document 1690-26-400 (Kepler 400), read in the browser, nothing changed.
Harel: "tell claude to make the drawings (not the app engines) so optimize for that" (2026-12-22). So
this is written for Claude drawing through the MCP tools; the app's automatic drawing is its first draft.

**Status: phase 1. Nothing here is a rule until Harel answers the questions at the end.** Then the guide
below moves to `.claude/skills/setup-system/knowledge/drawings.md`, linked from step 5 of that skill.

What was read: 14 flat plates and rings, 1 bent sheet, 5 hex shafts, 8 round parts (standoffs, spacers,
tubes, a bushing), 1 wheel hub, 2 small blocks, 9 bought parts that were cut. Part numbers below are
short: 411-01 is 1690-26-411-01A.

Decisions that win over these drawings: no hole positions; only taps, countersinks and fits are noted;
plates get overall X and Y; every step of a turned part gets its diameter and length; mm, first angle.

## The guide (draft)

### Before drawing

1. Know what goes in each hole. `npm run cad -- part <folder> <n>` says what sits there. The drawings
   name the thing that fits ("fit for 441-10A", "fit for 25mm tube"), which geometry alone can't give.
2. Sizes come from the geometry, never from memory. The tables below are for recognising a size.
3. Say only what the maker can't get from the DXF or STEP: stock, fits, taps, depths, what was done to a
   bought part. A typical plate here has its thickness and 1 to 4 notes.

### Views

| Part | Views | Seen in |
|---|---|---|
| Plate | Face + edge view with the thickness + small isometric | 12 of 14 (431-01, 431-02 have no isometric) |
| Plate worked from both sides | Also the back face, with the back's own notes on it | 441-01, 441-02, 411-01, 431-01, 431-02 |
| Shaft, standoff, tube, spacer | Side with the length + end view + isometric | 13 of 13 (411-08 shows both sides and both ends; 451-08 is tilted) |
| Bought part that was cut | Side + isometric; the face when it shows something | 9 of 9 |
| Depth that no outside view shows | Section, with the depth on it | 441-05 only |
| Bent sheet | Profile at a bigger scale with every leg, angle and the thickness + flat-on views | 423-09 |

- An end view may be bigger than the side view (443-02: side 1:2, end 3:1). Usual scales: 1:1 to 4:1 for
  small parts, 1:2 or 1:3 for plates.
- Look along the part's own axis. 451-08 and 442-02 are drawn tilted because the part sits at an angle.

### Dimensions

| Part | Always | Notes |
|---|---|---|
| Plate | Thickness (14 of 14) | Depth of a pocket or step on the edge view: 421-01 (3), 433-01 (4), 421-03 (3.7) |
| Hex shaft | Length, across flats, bore (5 of 5) | Turned ends: the length of each (443-02, 442-03) **and its diameter**, which both forgot |
| Round part | Length, outer Ø, bore or wall | Thin tubes give the wall, not the inner Ø (421-04: Ø16, 1.5) |
| Bushing, hub | Every diameter, every length, flange thickness | 441-10, 432-01 |
| Bought part that was cut | Only the sizes that were changed | Often one number: 10.54, 11.09 |

### Notes

- The size, then what it's for, on the next line: `Ø28.7` / `fit for 1/2in bearing`. 15 of 15 drawings with
  a fit name what fits: a bearing by size, a tube or profile by size, a team part by number (431-01, 431-02,
  433-01, 421-03). In OrbitParts keep the app's order, Harel's own: `light press fit for` / `<name>` / `Ø28.7`.
- Fits aren't only round. A slot, a pocket or an outside size gets the same words: 6.86 for a 6.7 plate
  (433-01), 20.6 inside a 25x25 profile (421-11), Ø203.1 through an 8in bearing (433-02, 433-03).
- A tapped shaft or standoff: `M5 tapped both ends`, at the bore in the end view (7 of 7). A short part tapped
  right through says only `M5 tapped` (421-11, 421-12, both 12 mm long). The 8 mm spacer on 431-15's second drawing
  forgot the words.
- Holes with no note are plain clearance holes: no plate notes its ordinary screw holes (14 of 14). A countersink
  is noted: Ø7.2 "coney screw" (421-03).
- What to do, when a size can't say it: "remove one flange" (431-15), "start with 6.7 plate" (433-03, a
  5.15 mm ring).
- A bought part's original name goes on the drawing: `28T ALUMINUM SPUR GEAR (20 DP, 1/2" HEX BORE)` (9 of 9).
- The rare part with tight sizes is drawn in full (432-01, the wheel hub): 50.8 +0.2/0, Ø27 +0.05/+0.02,
  thread and drill depth, `3X`, `9 TYP x6`, and a numbered note for holes all round the rim.

### Recognising sizes

| On the part | What goes there | Seen in |
|---|---|---|
| Ø28.7 | 1/2in hex bearing | 411-01, 411-02 |
| Ø22.35 | 3/8in (thunder)hex bearing | 441-01, 441-02, 441-03 |
| Ø16.1 | 8x16 bearing | 441-01, 441-02 |
| Ø27.1 | 20x27x4 bearing | 441-03, 411-01, 421-01 |
| Ø203.1 outside | Inside of the 8in bearing | 433-02, 433-03 |
| Ø18.1, Ø24.75 recess | Room for a bearing's flange, no fit | 441-01, 441-02, 441-03 |
| Ø11 recess | Room for an insert, no fit | 411-01, 412-02 |
| Ø20.1, Ø25.1 | 20 / 25 mm tube, fit | 431-01, 431-02, 421-01 |
| Ø25.2 | 25 mm tube, easy fit | 421-02 |
| Ø8 outside, Ø8.1 hole | 8 mm bearing bore; a hole for that 8 mm end | 441-10, 431-01, 431-02 |
| 6.86 slot | 6.7 mm plate | 433-01 |
| Ø4, Ø4.2, Ø4.32 bore in a shaft or standoff | M5 tapped | 441-06; 441-08, 411-03, 411-04, 423-08, 421-11, 421-12; 442-03, 443-02 |

Pattern: metric bearing or tube + 0.1 is a fit, + 0.2 an easy fit; inch bearing + 0.125.

### Check before you finish

- Every bearing bore, tube hole and tap has its note, and the note names what goes there.
- Every turned step has a diameter and a length; every round part has an outer Ø (421-12 forgot it) and a
  wall or bore (451-08 forgot it).
- The name on the sheet is this part's. Four are not: 411-02 says 02B, 441-10 says 10B, 432-01 says 411-03, and
  431-15 has two drawings of two different parts.
- No drawing without a size. 411-15 (a 60T gear) has none, so nobody can tell what was cut.
- A gear made here needs its teeth and pitch. 433-01 has neither.

### Working around today's tools

From running `drawingSummary` and reading `edit_drawing` (2026-12-23):

- **Shaft bore Ø4 or Ø4.32**: the app writes just the Ø. `set_text` the `bore:…` note to `M5 tapped both ends`.
  At Ø4.2 it writes `M5 tapped` without "both ends": retype that too.
- **Standoff or spacer** (round, bore Ø4.2): read as a tube, so it says `Ø4.2` and `Wall 1.9`, no tap.
  `set_text` `dim:id` to `Ø4.2 M5 tapped both ends`, `hide` `wall`.
- **Ø27.1, tubes, other parts**: no automatic note. `add` with `hole_diameter_mm`. It lands on the *first* hole
  of that size, so write "all" in it when there are several.
- **Same bearing twice**: the app repeats the whole note. `hide` the extra ones and put "all" in the one left.
- **A tolerance typed in the text** ("50 ±0.1") shows, but it isn't picked up for QA by itself, and neither is a
  fit note Claude adds. Tell Harel which ones to mark "Check at QA".
- What can't be done from here (back view, section, a new dimension, moving a note): say so and leave it for
  the editor. Don't squeeze it into a note.

## Differences between the drawings

| What | How they differ | Settled? |
|---|---|---|
| Several holes alike | "all 1 fit for…" + a balloon 1 on the others (441-01, 441-02); "all" (421-01); one arrow, nothing said (411-01, 412-02, 421-02, 431-03); `3X` (432-01) | **Ask 1** |
| Recesses that fit nothing | Noted in 8 (441-01, 02, 03, 411-01, 02, 412-02, 431-01, 02), in different words: "no fit", "easy/no fit", "clearence", "loose fit" | **Ask 2** |
| 25 mm tube | Ø25.1 "fit" (421-01), Ø25.2 "easy fit" (421-02) | **Ask 3** |
| 8 mm bearing | 8x16x4 (441-01, 441-02), 8x16x5 (441-10); the app says x5 | **Ask 4** |
| Tolerances | 1 of 40 has any (432-01); the checklist wants them beside every important size | **Ask 5** |
| Overall X and Y | On none of the 14 plates | Yes: always (Harel, 2026-12-22) |
| Clearance holes | "THROUGH M5" on 431-03 and 441-10, nowhere else | Yes: not noted (2026-11-17) |
| Hex size | 9.53 (441-06, 441-08), "0.38 in" (442-03, 443-02) | Yes: mm |
| Turned end's Ø | Missing on 442-03, 443-02, there on 441-10, 432-01 | Yes: every step (checklist) |
| M4 | 432-01 has three M4 threads; "no M4 on the robot" is decided | Exception, that hub only |
| Capitals, spelling, joke pictures | Mixed | Don't copy |

## What to change, most useful first

For Claude (the MCP tools in `src/lib/mcp/toolsets/drawings.ts`):

1. **See the sheet.** `get_drawing` answers in words only; `plan/auto-drawings.md` promised a PNG. Without it
   Claude can't tell that two notes overlap.
2. **Choose the holes.** Give each hole its id, view, place on the part, depth and side, and let a note take a
   list of holes with an arrow to each. Now it's the first hole of a diameter, with one arrow.
3. **Real fits.** A note with a fit, the part or item it fits and the size, linked and sent to QA like the
   editor's. Now it's loose text.
4. **Dimensions and tolerances.** Add a dimension (step length, pocket depth, slot width) and set a tolerance
   as data. The editor does both; Claude can do neither.
5. **Views.** Add the back, an isometric or a section; move a note or a view.
6. **The checklist.** Read which lines are still open and tick the ones Claude checked.

For the first draft the app makes, by how many of these 40 drawings it touches:

1. A small isometric (38).
2. Parts it doesn't draw, or draws as something else: the 9 cut bought parts, the bent sheet, the hub, the
   bushing, turned shaft ends (14 or so, from reading `read.ts`; not run on these parts).
3. M5 in shafts and standoffs: Ø4 and Ø4.32 bores, standoffs read as tubes, "both ends" (9).
4. Fits it doesn't know: 20x27 bearing, 20 and 25 mm tube, plate slots, the 8in bearing (9).
5. Same holes in one note (8). Being built in the dimension / note work.
6. Bearing-flange and insert recesses (5), depending on question 2.
7. Back view when the back has pockets (5).
8. Pocket and step depths (4).

Already better than the hand drawings, keep: overall X and Y, biggest endmill, counted taps, a stock line
that is always filled in (about 9 of these have an empty title block).

## Questions for Harel, with my pick

1. Several holes alike: one note with an arrow to each and a count ("3× …")? *Pick: yes.*
2. Recesses that only give room (bearing flange, insert): note them? *Pick: yes, "clearance for …", only when a
   real part sits there.*
3. Tubes in plates: +0.1 is a "precise slip" and +0.2 a "slip"? *Pick: yes. Bearings stay "light press".*
4. 8 mm bearing: 8x16x5 everywhere? *Pick: yes, as the app has it.*
5. Tolerances: which sizes, how much? *Pick: ±0.1 on shaft and standoff lengths, nothing else unless a member
   says so.*
