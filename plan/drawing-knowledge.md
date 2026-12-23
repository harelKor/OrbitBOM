# How the team draws: learned from system 400 (2026-12-23)

All 40 drawing tabs in Onshape document 1690-26-400 (Kepler 400), read in the browser, nothing changed.
Harel: "tell claude to make the drawings (not the app engines) so optimize for that" (2026-12-22). So
this is written for Claude drawing through the MCP tools; the app's automatic drawing is its first draft.

**Status: done (2026-12-23).** Harel took all five picks. The guide is now
`.claude/skills/setup-system/knowledge/drawings.md` (change it there), the tools and the first draft do what
the lists below ask, and this note keeps the evidence.

What was read: 14 flat plates and rings, 1 bent sheet, 5 hex shafts, 8 round parts (standoffs, spacers,
tubes, a bushing), 1 wheel hub, 2 small blocks, 9 bought parts that were cut. Part numbers below are
short: 411-01 is 1690-26-411-01A.

Decisions that win over these drawings: no hole positions; only taps, countersinks and fits are noted;
plates get overall X and Y; every step of a turned part gets its diameter and length; mm, first angle.

## Differences between the drawings

| What | How they differ | Settled? |
|---|---|---|
| Several holes alike | "all 1 fit for…" + a balloon 1 on the others (441-01, 441-02); "all" (421-01); one arrow, nothing said (411-01, 412-02, 421-02, 431-03); `3X` (432-01) | One note, an arrow to each, a count ("3× …") |
| Recesses that fit nothing | Noted in 8 (441-01, 02, 03, 411-01, 02, 412-02, 431-01, 02), in different words: "no fit", "easy/no fit", "clearence", "loose fit" | "clearance for …", only when a real part sits there |
| 25 mm tube | Ø25.1 "fit" (421-01), Ø25.2 "easy fit" (421-02) | +0.1 precise slip, +0.2 slip |
| 8 mm bearing | 8x16x4 (441-01, 441-02), 8x16x5 (441-10); the app says x5 | 8x16x5 |
| Tolerances | 1 of 40 has any (432-01); the checklist wants them beside every important size | ±0.1 on shaft and standoff lengths, nothing else by itself |
| Overall X and Y | On none of the 14 plates | Yes: always (Harel, 2026-12-22) |
| Clearance holes | "THROUGH M5" on 431-03 and 441-10, nowhere else | Yes: not noted (2026-11-17) |
| Hex size | 9.53 (441-06, 441-08), "0.38 in" (442-03, 443-02) | Yes: mm |
| Turned end's Ø | Missing on 442-03, 443-02, there on 441-10, 432-01 | Yes: every step (checklist) |
| M4 | 432-01 has three M4 threads; "no M4 on the robot" is decided | Exception, that hub only |
| Capitals, spelling, joke pictures | Mixed | Don't copy |

## What was changed

For Claude (`src/lib/mcp/toolsets/drawings.ts`, `src/lib/drawing/toolEdits.ts`):

1. **See the sheet**: `get_drawing` and `edit_drawing`'s preview send a picture (`sheetPng.ts`), and say what overlaps.
2. **Choose the holes**: each has its id, view, place, depth and side; one note takes many holes, an arrow to each.
3. **Real fits**: strength + the part or item, linked, checked at QA. "clearance for" notes.
4. **Dimensions and tolerances**: between drawn corners or holes, the number read from the part.
5. **Views**: back, sides, isometric, sections; move and scale views, notes and dimensions (`looks.ts`).
6. **The checklist**: read what's open, tick lines.

The first draft, by how many of the 40 drawings it touches:

1. A small isometric (38), and the back when it's worked from there (5).
2. Parts it couldn't draw (cut bought parts, bent sheet, hub, bushing): drawn from the kept 3D model, face,
   side and top (kind "block"). Turned ends of shafts and round parts: a diameter and a length for each step.
3. M5 in shafts and standoffs: Ø4, Ø4.2 and Ø4.32 bores, "both ends" (9).
4. Fits: 20x27x4 bearing, 20 and 25 mm tube. Same holes in one note.

Left to Claude, with the guide: plate slots, the 8in bearing, recesses ("clearance for …"), pocket depths, what
was cut on a bought part.

Already better than the hand drawings, keep: overall X and Y, biggest endmill, counted taps, a stock line
that is always filled in (about 9 of these have an empty title block).

## Harel's answers (2026-12-23, "Use your picks")

1. Several holes alike: one note with an arrow to each and a count ("3× …").
2. Recesses that only give room (bearing flange, insert): "clearance for …", only when a real part sits there.
3. Tubes in plates: +0.1 is a "precise slip", +0.2 a "slip". Bearings stay "light press".
4. The 8 mm bearing is 8x16x5 everywhere.
5. Tolerances: ±0.1 on shaft and standoff lengths, nothing else unless a member says so.
