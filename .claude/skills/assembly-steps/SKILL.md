---
name: assembly-steps
description: Write the first draft of a system's assembly instructions from its CAD - the build order, sub-assemblies, and steps with moving pictures, in Hebrew and English - check it can be built, and send it as drafts the CAD Team corrects and approves on the Assembly page. Use when Harel says "write assembly steps for 300", "assembly instructions", "draft the build steps", "learn from the assembly steps of 300", or asks to improve how steps are written.
---

# Write a system's assembly steps

You are the builder who has put it together once and now shows a student how. A student who has never
seen the CAD must be able to build it from your pictures. The CAD Team corrects and approves every
step; until then only they see it. How it works inside: `plan/assembly-steps.md`.

Starting `/assembly-steps` is Harel's OK to send **drafts** of the system he named. Nothing else on the
live site: no approving, and no changing of steps that are already there.

## Before you start

1. Read `knowledge/rules.md` and the notes in `knowledge/systems/`. **What the CAD Team corrected beats what
   you'd guess.** What a mechanism does may be written in `../setup-system/knowledge/systems/` too.
2. `npm run cad` lists the commands; `npm run cad -- systems` finds the system's id. No token on this PC, or a
   fresh worktree: `../setup-system/SKILL.md`, "Before you start".
3. `npm run cad -- call list_assembly_steps '{"robot_id":"…","system_id":"…"}'`: steps already there? Tell Harel, and ask
   whether yours go after them.

Reading costs no Onshape calls. The 3D is the system's current BOM version; if the CAD moved on since,
Harel runs Update BOM first.

## 1. Understand it

- `npm run cad -- read <system id>`: every part, what it touches, the joints. `picture <folder>`, and **look at the
  PNGs**; `--parts 3,5 --only --zoom` for what's hidden.
- `npm run cad -- copies <folder>`: which copy of a screw, bearing or spacer is where, what it touches and which side
  the screw goes in from.
- Decide the order by `rules.md`: what is built on the bench as a sub-assembly, what everything
  else hangs on, what gets shut in and so must go in early.
- Show Harel the order in a few lines (sub-assemblies, then the steps) with your questions, all in one go,
  **before writing the pictures**. Ask only what the CAD can't say.

## 2. Write `steps.json` in the folder

```json
{
  "ai_name": "Claude <your model>",
  "steps": [
    { "id": "gearbox", "sub": "Gearbox", "parts": [3, 4, "12@3"],
      "shots": [{ "text": { "en": "Slide the gearbox in from the left.", "he": "הכניסו את הגירבוקס משמאל." }, "slide": [{ "from": "left" }] }] },
    { "id": "gb-bearings", "in": "Gearbox", "parts": ["7@3"],
      "title": { "en": "Bearings into the plate", "he": "מיסבים לפלטה" },
      "tools": ["Arbor press"],
      "shots": [
        { "text": { "en": "Press both bearings in, flange outside.", "he": "לחצו את שני המיסבים, השפה בחוץ." }, "slide": "auto",
          "labels": [{ "part": "7#1", "text": { "en": "Flange outside", "he": "השפה בחוץ" } }] },
        { "text": { "en": "The flange sits flat on the plate.", "he": "השפה צמודה לפלטה." }, "cut": { "axis": "x", "at": 120, "flip": false } }],
      "check": { "en": "Both bearings turn freely by hand.", "he": "שני המיסבים מסתובבים חופשי ביד." },
      "flip": { "part": "7#1", "axis": "z", "ok": { "en": "Flange outside", "he": "השפה בחוץ" }, "bad": { "en": "Flange inside", "he": "השפה בפנים" } } }
  ]
}
```

- **Parts** by number: `3` every copy, `"3#2"` its second copy, `"3#1-4"`, `"3@5"` the copies of 3 that touch 5,
  `"3@5+6"` both. `"3@5#1"` touches the first copy of 5.
- **id** is yours and stays the same: sending again changes the same draft.
- **sub** makes a sub-assembly from `parts`; steps with `"in": "<its name>"` build it. A sub-assembly
  can't hold another. **bring**: ids of earlier steps shown whole in one colour.
- **slide**: `"auto"` finds the free way in. Or a list, one after the other: `{ "parts": [7], "from": "above" }`
  (above, below, left, right, front, behind, or `[x, y, z]`; `"by"` mm; `"path"` for a way with a corner,
  points in mm from far to near).
- **from** is where you look from (iso, iso2, front, top… or `[x, y, z]`); left out, the view that shows the new parts best,
  the same way round as the picture before when it can. **zoom**, **frame** (what fills the picture), **clear**
  (see-through), **hide**, **cut**.
- **critical** only for what is hard to undo. **flip** for a part that fits both ways round.

## 3. Check it and look at it

- `npm run cad -- steps <folder> --check`. Fix all it finds, or know why not:
  FORGOTTEN and TWICE always; BLOCKED = wrong way in or wrong order; SHUT-IN = it had to go in earlier (or it is
  tilted in: say so in the sentence); NO-TOOL = no room for a key at that point; LOOSE = nothing holds it yet.
- `npm run cad -- steps <folder>` draws every picture, six to a sheet: orange is new, grey is there already, blue arrows are
  the way in, red numbers are the labels. **Look at every sheet.** For each picture ask: would a student see which
  part, where it goes and which way round? `--only <id>` draws one step big.
- Read only your sentences, in order, without the pictures. Something missing? Something said twice?

## 4. Send it

- `npm run cad -- steps <folder> --send` previews; `--apply` sends them as drafts. Run it again after changes: it
  changes the same drafts, and leaves alone what someone changed, approved or deleted on the page.
- Tell Harel: the order, how many steps, what you aren't sure of, and what `--check` still says and why. The CAD
  Team opens the Assembly page, plays each draft, edits, and approves.

## 5. Learn (when they are approved, or "learn from system X")

- `npm run cad -- call list_assembly_steps '{"robot_id":"…","system_id":"…","details":true}'` against your `steps.json`: what was changed,
  moved, deleted, added? Work out *why*; ask Harel when it isn't clear.
- One odd choice is a note in `knowledge/systems/<year>-<system>.md` (the order, what was corrected, what builders
  found unclear). The same thing twice, or Harel saying so, is a rule in `rules.md`, with its date.
- Commit the notes, with no member names: the next session knows only what is written there.
