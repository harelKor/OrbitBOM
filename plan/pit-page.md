# Pit page: spares and tools

Built 2026-12-24. Idea 6.3, and the answer to the IOS group debrief's task "think of a
format for the pit's spares and tools list".

**Harel, 2026-12-24:** no After match checks, the app isn't used during a competition. So nothing works offline either (the
first plan had both; see this file's history). The printed list is what goes along.

## 1. What the team does today

Read in the team's Drive on 2026-12-24: the DCMP and IOS 2026 pit debriefs, the IOS group debrief, the general pit
equipment sheet, the 2026 pit briefing and Kepler's checklists.

- **The sheet** has about 200 lines under headings (Allen keys, drills, wrenches, glues, crimpers, cables, screw kit…).
  Each has a quantity and three ticks: **check 1, check 2, came back**. Quantities are often words ("pack", "all kinds").
- **Its spares tab** lists swerve and general spares, but the columns for systems 1000 to 4000 are empty. Those are
  the parts that broke.
- **The checklists** are a printed document: one block per system (swerve, intake, conveyor, shooter), then electronics
  and software, with a different person on each. The order is checklist, systems check, battery, then hands off.
- **What went wrong:** no spare for the roof; spares of the wrong version ("check versions, or keep them in a separate
  box"); no spares at IOS; safety glasses missing on day one; tools taken from the pit during packing; things put
  back in the wrong drawer.

So the format stays the sheet's: headings, quantity, three ticks. The app adds who and when, a photo, the box it is
in, the system spares filled in by themselves, and the version check.

## 2. The page

**Pit** in the side menu (and on the installed app's long-press menu) opens the newest open event: **Spares** and **Tools**, each
with its count.

- A switch picks **Packed · Second check · Came back**: what the counts and "Only what's left" are about and, on a phone, what
  a tap ticks. On a computer all three are columns, like the sheet.
- A line shows its picture, name, quantity, box and who ticked it. Tap it for its photo, its times and its fields.
- **Spares fill themselves**: every part of the event's robot with "spares needed", by system, with how many are ready, what's
  still being made, and the version:

| Shown | When |
|---|---|
| Green "Same version as the robot" | the spare and the robot's part were released to fab with the same shape |
| Red "Different version: spare V10, robot V14" | the shapes differ. It doesn't count as ready |
| Amber "Check by hand" | the app doesn't know one of the two shapes, or the material differs |
| Nothing | a bought part: the same item, no version |

Other spares (a motor, a bag of bearings) are added by hand, as an inventory item or just a name.

- **Paste from a sheet** (⋯): the name and quantity columns, one line per row, under one heading.
- **Print**: A4, both lists, three boxes a line, already ticked ones ticked.

**Sections (Harel, 2026-12-25).** The tools come ready in ten sections (`src/config/pitTools.ts`, from the team's sheet): a first
event starts with them, an event with no tools offers them, the next events copy the last one. On a phone one section is open at a
time; its last tick opens the next one with something left. A tap on a row ticks it, ⋯ opens it. Adding is rare, so it's in the page's ⋯.

## 3. Rules

- One list per event, copied from another one (the last by default): lines and boxes, no ticks or photos.
- Closing says how many packed lines haven't come back. A closed event is read only; an admin can open it again.
- Any team member (`work`) ticks, adds, edits and deletes lines; admins (`manage`) start, change, close and delete events.
  Deleted lines and events go to Recently deleted.
- Two people tick the same thing: the first name stays. The same person may do both checks. Unticking someone else's tick asks.
- Packing doesn't move stock: a forgotten "came back" would leave the shelf count wrong.
- A BOM spare's row in `pit_lines` is made when it's first touched. It can't be deleted while the part needs spares.
- The version compared is the one sent to fab (`released_snapshot.shapeSig`), not what the BOM says now. While the robot's part is
  being remade its version is already the new one, and the line says so.
- Someone with no access to the event's project is sent to the request page.

## 4. Code

`pit_events`, `pit_lines`, `pit_ticks` (migration `0137_pit`); `src/lib/pit/` (rules and saves, with tests),
`src/lib/data/pit.ts`, `src/app/(app)/pit/`, `src/components/pit/`; sandbox `/dev/pit`. Photos go where inventory photos do.

## 5. Left out

Tracking faults (Robot issues), moving stock, battery log, pit shifts, a tutorial, MCP tools, reordering lines.

## 6. Found on the way (not part of this)

"Fabricate spare?" copies the part as the **BOM** has it now, not as it was made for the robot (`insertSpare` in
`src/lib/parts/spares.ts`). After an Update BOM changed the part, a spare made from it won't match the robot, which is how
DCMP's spares can happen again. Old copies of another version also still count as spares in `spareCount.ts`. The Pit page shows both in
red; a warning on the button itself would be a small separate fix.

## 7. Open

The sheet's spares tab still has to be put in, with Paste from a sheet.
