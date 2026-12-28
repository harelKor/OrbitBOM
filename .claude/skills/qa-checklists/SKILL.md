---
name: qa-checklists
description: Write what should be checked at QA for each OrbitParts part - add the few lines a part needs that its checklist misses, take off lines it doesn't need, and learn from parts that failed QA. Use when Harel asks to "suggest QA checklists", "write the QA lines for system 300", "what should we check on this part", or after setting up a system.
---

# Write parts' QA lines

A student holds a finished part beside its drawing on a phone and presses Pass or Fail on each line. You choose the
lines this one part needs. How it was designed: `plan/qa-beside-drawing.md`.

Every line costs that student time on every copy, so **the best list is short**. Most parts need 0 to 3 lines of yours;
"nothing to add" is a good answer. 8 is the most the app takes.

## 1. Read

1. `knowledge/lines.md` (next to this file): what the team decided and what has failed before.
2. `npm run cad -- systems` for the system's id, then
   `npm run cad -- call get_qa_checklists '{"system_id":"..."}'`. It costs no Onshape calls. `next` says how to read the
   rest. No token on this PC: see `.claude/skills/setup-system/SKILL.md`. In a fresh worktree run `npm ci` first. In a
   member's own Claude these are the `get_qa_checklists` and `set_qa_lines` tools.
3. For what each part does and what sits in its holes: `npm run cad -- read <system id>`, then
   `npm run cad -- part <folder> <n>`. Its drawing as a picture: `call get_drawing`.

`lines` is what is checked today: the team's (`t:`), the part's own (`p:`), its drawing's (`d:`). `failed_before` is the best
source there is: what went wrong once goes wrong again.

## 2. Choose

Add a line when all of these hold:

- **A person can get it wrong**: a tap, a press fit, a countersink on the wrong side, a length cut by hand, a bend's
  direction, support left in a print, a mirrored part made twice the same way.
- **It matters on this part**: you can say in one sentence what goes wrong on the robot.
- **It's Pass or Fail in seconds**: by looking, with a gauge, or with the part it goes on ("The bearing goes in by hand
  pressure and doesn't wobble"). Nothing is typed.
- **No line there asks it already**, a team line included.

Never:

- **A size the machine cuts straight from the CAD**: overall X and Y, hole positions, a routed or lasered outline
  (Harel, 2026-12-27). The tool refuses overall X and Y; the rest is on you.
- General advice ("Check quality", "Matches the drawing"), or two checks in one line.
- A guess about what the part does. Not sure: leave it out, or ask.

Take a line off only when it can't apply to this part or a line of yours asks the same better. A team line that is wrong
for most parts belongs in Settings → QA checklists: tell Harel instead of taking it off one by one.

Write it as what must be true, up to about 8 words, in English like the drawings: "An M5 screw goes all the way in". Its
`why` is one sentence for a student. `place` is where to look: ids from the part's `drawing` (a note brings its holes).
Give one whenever the line is about a place; pressing the line then lights it up on the drawing.

## 3. Write

`set_qa_lines` replaces all your earlier lines on a part that no QA has confirmed, so send a part's whole list at once.
Lines members wrote, and lines a QA confirmed, stay.

1. Call it without a token: it previews and changes nothing. Read every line once more against section 2.
2. Show Harel (or the member) the lines by part, short. He asked for the lines, not for a write to the live site: go on
   only on his yes.
3. Call it again with the same arguments and `confirm_token`.

The lines are on the checklist at once, marked Claude. Nobody approves them one by one: approving the part's QA confirms
them (Harel, 2026-12-27). A line marked `old` was written for another shape: write that part again.

## 4. Learn

- After parts went through QA, read them again: which of your lines failed (a good line), which were deleted or put
  back (a bad one), and what failed that no line asked.
- The same thing twice, or Harel saying so, is a rule: write it in `knowledge/lines.md`, dated, and correct the old line
  instead of adding an exception. Commit it. No member names, and nothing about this season's robot: the repo is public.
