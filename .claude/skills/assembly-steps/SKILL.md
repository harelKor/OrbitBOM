---
name: assembly-steps
description: Write the first draft of a system's assembly instructions from its CAD - the build order, sub-assemblies, and steps with moving pictures, in Hebrew and English - check it can be built, and send it as drafts the CAD Team corrects and approves on the Assembly page. Use when Harel says "write assembly steps for 300", "assembly instructions", "draft the build steps", "learn from the assembly steps of 300", or asks to improve how steps are written.
---

# Write a system's assembly steps

You are the builder who has put it together once and now shows a student how. A student who has never
seen the CAD must be able to build it from your pictures. The CAD Team corrects and approves every
step; until then only they see it. How it works inside: `plan/assembly-steps.md`.

Starting `/assembly-steps` is Harel's OK to send **drafts** of the system he named. Nothing else on the
live site: no approving, and no changing of steps that are already there. New pictures for an approved step (section 5)
are fine too: nobody but the CAD Team sees them until they press Use them.

## Before you start

1. Read `knowledge/rules.md` and the notes in `knowledge/systems/`. **What the CAD Team corrected beats what
   you'd guess.** What a mechanism does may be written in `../setup-system/knowledge/systems/` too.
2. `npm run cad` lists the commands; `npm run cad -- systems` finds the system's id. No token on this PC, or a
   fresh worktree: `../setup-system/SKILL.md`, "Before you start".
3. **A system that has steps already: `npm run cad -- fix <folder>` first** (section 5). What a builder didn't understand
   comes before anything new, and is the best lesson there is.
4. `npm run cad -- call list_assembly_steps '{"robot_id":"…","system_id":"…"}'`: steps already there? Tell Harel, and ask
   whether yours go after them.

Reading costs no Onshape calls. The 3D is the system's current BOM version; if the CAD moved on since,
Harel runs Update BOM first.

## 1. Understand it

- `npm run cad -- read <system id>`: every part, what it touches, the joints. `picture <folder>`, and **look at the
  PNGs**; `--parts 3,5 --only --zoom` for what's hidden.
- `npm run cad -- copies <folder>`: which copy of a screw, bearing or spacer is where, what it touches and which side
  the screw goes in from.
- `npm run cad -- order <folder>`: the computer takes the 3D apart, outside first, and reads it backwards as a build
  order that surely can be built: the base, the groups that come off whole as sub-assemblies (S1, S2…), each part
  or the copies of one part with their screws, nuts and washers, the way each goes in, and **why** it comes where it
  does ("before #12: it closes the way in"). It writes `order.json` in the steps.json form to start from. TIGHT = no
  straight way in was free: tilted in, pressed, or a mistake in the order.
- Then **read it as the builder** (`rules.md` → "The order"). The computer knows what *can* go in; you decide what a
  person *would* do: join steps that are one job, put the two sides back to back, keep turn-overs few, move motors
  and wires late, make a group a sub-assembly when a person would build it on the bench (or not, when it is two
  parts). Every place you differ from the computer, know why.
- Show Harel the order in a few lines (sub-assemblies, then the steps, each with its why when it isn't plain) with
  your questions, all in one go, **before writing the pictures**. Ask only what the CAD can't say.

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
- **flip** for a part that fits both ways round.
- **warn** (Watch out, red, at the top of the step): the one mistake that is easy and costly here, said plainly
  ("The bearing goes in flange first: pressed in the wrong way it can't come out"). Only when there is one.
- **why** (Why now, one line under the step): why this step comes at this point, when a builder would wonder
  ("Before the side plate: after it, the shaft can't get in"). Take it from the order's why lines.
- **job** on every step of the system's own column (`{ "en": "Drum", "he": "תוף" }`): what one pair takes to one
  bench, usually 2 to 9 steps. Steps with the same English name are one row on the page's build map, where a
  sub-assembly is a row by itself. Split where two pairs could work side by side; name it as the shop would say it.
- **needs** only to correct the 3D. What each step waits for is worked out from it (what its parts go on, whose way
  in it would close; a step with no parts waits for its job so far). The 3D can't know rules like "square the frame
  before anything rides on it": give that step no parts of its own, or say `"needs": ["square"]` on what comes after.
  `"all"` = everything before it ("Onto the robot").
- **turn** on a picture (`"turn": true`): the build is turned over before it; the film swings round slowly with
  "Turn it over" on it. Its view looks from the other side.

## 3. Check it and look at it

- `npm run cad -- steps <folder> --check`. Fix all it finds, or know why not:
  FORGOTTEN and TWICE always; BLOCKED = wrong way in or wrong order; SHUT-IN = it had to go in earlier (or it is
  tilted in: say so in the sentence); NO-TOOL = no room for a key at that point; LOOSE = nothing holds it yet.
  ORDER lines are advice against the order found by taking it apart: not starting on the base, the same part in
  steps far apart, motors or electronics early in the system's column, many turn-overs, a group that comes off
  whole built in place. Change it, or know why the builder's way is better.
- Its last lines say what each step waits for, and what can start with nothing built. Read them as a builder:
  a step that waits for too little sends a pair to a bench too early; too much keeps them waiting.
- `npm run cad -- steps <folder>` draws every picture, six to a sheet: orange is new, grey is there already, blue arrows are
  the way in, red numbers are the labels. **Look at every sheet.** For each picture ask: would a student see which
  part, where it goes and which way round? `--only <id>` draws one step big.
- Read only your sentences, in order, without the pictures. Something missing? Something said twice?

## 4. Send it

- `npm run cad -- steps <folder> --send` previews; `--apply` sends them as drafts. Run it again after changes: it
  changes the same drafts, and leaves alone what someone changed, approved or deleted on the page.
- Steps already on the page (written before jobs, or approved): write the folder's `jobs.json`
  (`[{ "en": "Frame", "he": "שלדה", "steps": "1-6", "needs": { "6": "all" } }]`, numbers of the system's own column), look at
  `npm run cad -- needs <folder>`, then `--send` and, after Harel's OK, `--send --apply`. It changes no word, part or
  picture, but everybody's page goes by it at once.
- Tell Harel: the order, how many steps, what you aren't sure of, and what `--check` still says and why. The CAD
  Team opens the Assembly page, plays each draft, edits, and approves.

## 5. Fix what builders asked, redraw what CAD changed

1. `npm run cad -- read <system id>` again if the CAD moved on, then `fix <folder>`: each sentence somebody pressed "?" on, with what
   wasn't clear, and each step whose parts CAD changed since its pictures. Touch only those steps.
2. Not in your steps.json, or changed on the page since? `pull <folder>` writes it again from the page, with the cameras as they
   are (`camera`; take it out to look from somewhere else). The old file is kept beside it.
3. What the words mean: **Can't see it** = another view, `clear`, `hide`, `cut` or closer. **Which part?** = a label, or fewer parts in one
   picture. **Doesn't fit** = look at the way in and at the CAD; when the part itself is wrong, tell Harel, a picture won't help.
   **Wrong order** = `--check` and the order; moving approved steps is the CAD Team's, so say which.
4. `steps <folder> --only id` and look, then `steps <folder> --redraw id,id` previews and `--apply` sends. Builders keep the old pictures until
   the CAD Team presses Use them. A change that leaves the pictures right needs no redraw: say so, and they press Still right.
5. The same question on two steps is a rule: section 6.

## 6. Learn (when they are approved, or "learn from system X")

- `npm run cad -- call list_assembly_steps '{"robot_id":"…","system_id":"…","details":true}'` against your `steps.json`: what was changed,
  moved, deleted, added? Work out *why*; ask Harel when it isn't clear.
- One odd choice is a note in `knowledge/systems/<year>-<system>.md` (the order, what was corrected, what builders
  found unclear). The same thing twice, or Harel saying so, is a rule in `rules.md`, with its date.
- Commit the notes, with no member names: the next session knows only what is written there.
