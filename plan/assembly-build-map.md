# Assembly page: the build map (2027-01-01)

Approved by Harel, 2027-01-01: "looks good, make sure its not confusing and that the general structure is simple
like before". Stages 1 to 5 are built (see "Built" at the end); 6 is not. Harel asked for a deep look at the Assembly page: the best and coolest Claude-made
instructions, a better Branches and navigation, and anything else worth improving. The mockup is a
private artifact ("Assembly page: the build map"), built on a real system with 65 steps.

## What the page gets wrong today

- **"Can start" is a guess.** `ready.ts` knows the list order and the parts' stock. With every part here
  and nothing built it calls 36 of 36 main steps ready, the last one included. With one tube missing, 4.
- **The order is a line, the work isn't.** From the kept 3D (what each part touches, whose way in it would
  close): 22 jobs can start with nothing built. Counted in pictures of work, a line takes 140 for one
  pair and 105 for two or more; the real order takes 71 for two pairs, 48 for three, 42 for four, and no less
  after that. Pictures aren't minutes, and this is one system.
- **Nothing says where you are.** 36 closed cards that look alike, 36 dots, chips of bare step numbers,
  and Branches doesn't show where a sub-assembly goes in.
- **On a phone** the first step starts below a full screen of other things, and an open step is taller
  than the screen, so the film and its sentence aren't seen together.

## The proposal

1. **Jobs, not one long list.** A job is what one pair takes to one bench (Frame, Gearbox, Drum…): a
   sub-assembly, or a run of steps with a name. 65 steps are 14 jobs.
2. **The build map replaces Branches**, the dots, the number chips, Ready and "What opens more steps". Each job is a
   stop; lines show what it waits for and where it joins. Green = built, orange = can start, grey = waits
   (and for what), a face = somebody is on it. It fits one screen.
3. **The page opens on the robot being built**: built parts solid, what can start now glowing orange, the rest
   a blue ghost. A time bar plays the whole build, past and future. Tap a part: its step.
4. **I'm free**: one press gives the job that opens the most work, with parts here and nobody on it.
5. **Reading a job**: the 3D stays, the sentences scroll beside it (PC) or under it (phone), and the sentence
   on the reading line is what the 3D does. One camera that glides, never a new picture per card. Play runs the whole
   job as one film. Still read by scrolling, no Next button.
6. **"?" on every sentence**: Can't see it / Which part? / Doesn't fit / Wrong order. Goes to CAD, and Claude's next
   session fixes those pictures.

## Claude's part

- Writes the jobs and what each step needs with the first draft: from the 3D, plus rules the 3D can't
  know ("square the frame before anything rides on it"). CAD corrects by dragging a line.
- Checks itself: no step starts before what it stands on, no way in closed, the new part seen in its picture.
- Reads the "?" reports first thing in a session.
- After Update CAD, redraws only the steps whose parts changed.
- Part names a builder can say ("pulley cap", not 421-05A) in the tray.

## Stages

Each can ship alone.

1. What each step needs: a column on `assembly_steps`, the 3D reader in `scripts/cad`, `ready.ts` on it,
   editable. Without it the map would lie.
2. Jobs and the build map, instead of Branches, `StepDots`, `OpensList` and `ReadyLine`.
3. The reader: 3D that stays, one film, `StepFilm` driven by the scroll; stills stay for weak phones.
4. The opening page: the robot filling in, the time bar, I'm free.
5. "?" reports, and redrawing only what CAD changed.
6. Guides for the season's systems (`/assembly-steps`), once 1 and 2 are in.

Free: no new services, no Onshape calls, the 3D is the kept model.

## Changes to earlier decisions (need Harel's yes)

- Branches never holds steps (2026-12-26): the open job would show its steps under it.
- Cards start closed (2026-12-26): inside a job the steps are open, since the 3D no longer sits in them.
- Each card has its own film: one film for the job.

Kept: reading by scrolling, no Next / Back, no torque, Loctite or print, parts tray, Done at the end, Fetch,
I'm on it, Take it apart, orange = going in now.

## Not known yet

- Speed on the shop's phones: every copy is its own mesh. To try on a real phone before stage 3.
- The needs are worked out on one system, with the squaring rule added by hand.
- Nobody has built from this page yet, so nothing here is tested on a real build.

## Built (stages 1 and 2)

Kept simpler than the proposal, as he asked: the page's structure didn't change. Branches is the same list at the side
(a sheet on a phone); under the open system its jobs stand in place of its sub-assemblies, with the lines. A job opens
like a sub-assembly does: its steps only, its parts orange in the 3D. Three states with words (Ready to build, N parts
missing, after X) and done. No lines to drag, no faces, `StepDots` and the robot's `OpensList` stay.

- `assembly_steps.needs` (null = every step before it, as it was) and `job` (en / he). A system with no jobs looks as before.
- `lib/assembly/ready.ts` goes by the needs; `jobs.ts` (jobs, states, lanes), `needs.ts` (needs from touching parts and closed
  ways in), `scripts/cad/needs.ts` (reads the 3D), MCP `draft_assembly_steps` `plan`, the step editor's Job and Can start after.
- Existing guides have neither until somebody sends them (`npm run cad -- needs <folder> --send --apply`).

## Built (stages 3 to 5)

Same rule: the page is laid out as it was, nothing new to learn before building.

- **The reader** (`components/assembly/Reader.tsx`, rules `lib/assembly/reading.ts`): inside a job or a sub-assembly one 3D view
  stays (beside the steps on a PC, above them on a phone) and plays the sentence on the reading line. Scrolling is still how it is
  read; Play runs it all as one film. The system's whole column and the step editor keep a film per card.
- **The opening page** (`TopView.tsx`, `lib/assembly/timeline.ts`): built solid, what can start now orange, the rest a ghost; a bar over the
  whole build, past in the order it was ticked. **I'm free** (`FreeWindow.tsx`, `free.ts`): one job, parts here, nobody on it, most work behind it.
- **"?"** (`Asks.tsx`, `lib/assembly/asks.ts`, table `assembly_asks`): one open question a member and a picture. Closed by Fixed, or by saving that
  picture changed. Builders see only the "?"; CAD sees it under the sentence and in one "to look at" bar.
- **What CAD changed** (`drawn.ts` pure, `drawnSave.ts`): `assembly_steps.drawn_of` keeps each step's parts as they were when its pictures were
  drawn (shape, amount, place); compared with the kept 3D model, no Onshape calls. A whole system that moved together (up to 30 mm) is
  nothing. A step with nothing kept is kept the first time a CAD member opens the page, so it starts clean.
- **Pictures drawn again** wait in `next_guide` beside the ones everybody builds from, until CAD presses Use them.
- Claude: `npm run cad -- fix <folder>` first, then `steps --redraw`; `pull` writes steps.json from the page. MCP `get_assembly_to_fix`, and
  `draft_assembly_steps` action `redraw`.
- Not tried yet: a real phone in the shop, and a real Update CAD between two drawings.
