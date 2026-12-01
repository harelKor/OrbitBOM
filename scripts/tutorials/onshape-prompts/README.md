# Onshape recording prompts

Tutorial clips of steps that happen **inside Onshape** can't be recorded by the local harness
(`npm run tutorials:record`): there's no Onshape locally. Harel's decision (2026-12-01): a
different Claude account records them through the **Claude in Chrome** extension, one prompt per
clip. Each file here is a complete prompt for that Claude, which knows nothing of this repo.

The clip ids match the steps' `video` ids in `src/content/tutorials/onshape/` (`<slug>/<n>` →
`<slug>-<n>.md`); each step's `shot` note (starting with `onshape:`) says the same thing in short.

## How to run one

1. In Chrome with the Claude in Chrome extension, sign in to Onshape with the recording account
   (not a personal one) and open the OrbitBOM panel once to sign it in (Google, in the popup).
   The other Claude never signs in or types passwords.
2. Open a new chat with that Claude, paste the whole prompt file, and stay nearby: it stops and
   asks when something looks different, and the prompts below marked "needs OK" wait for your
   yes in that chat.
3. It saves `<slug>-<n>.gif` to Downloads. Put it in this repo as
   `scripts/tutorials/clips/<slug>/<n>.gif` (for example `sync-system-4.gif` →
   `scripts/tutorials/clips/sync-system/4.gif`). `npm run tutorials:manifest` (also run by
   `npm run tutorials:upload`) turns each one into the site's `<n>.mp4` + `<n>.jpg` poster and
   lists it in `src/content/tutorials/videos.json`.

Run the prompts of one tutorial in order: some continue where the one before stopped
(update-cad 2 → 3 → 4, basepart-final 1 → 2 → 3, geometry-sketches 1 → 2 → 3,
panel-comments 2 → 3 → 4).

## Need the Tutorial Demo set-up (15)

Harel's OK (2026-12-01): these run on a Tutorial Demo robot on the live site and a copied Onshape
document, using a non-personal Onshape recording account. Before running them, an admin creates
the **Tutorial Demo** robot on the live site (Robots panel → **+ New robot**) and the copied
document below; afterwards the robot is deleted (Settings → Recently deleted empties itself in 30
days).

These press something that changes OrbitParts or Onshape data or spends the team's Onshape calls
(Sync, Update, Commit, Insert, Save Geometry, Add comment), or open a page that lists sketches (1
call). They only run on:

- a **Tutorial Demo** robot in OrbitParts (production: create it, and delete it with its systems
  afterwards; its comments, versions and inserts go with it), and
- a **copy** of a real robot's Onshape documents made for this, its name starting with
  "Tutorial Demo", holding: an unlinked assembly ("Unlinked assembly"), an unlinked Part Studio
  ("Basepart studio") with sketches named "Geometry…" plus an assembly in the same document
  ("Basepart assembly"), an "Intake Final" assembly in a second document, and a Part Studio that
  may receive inserts. Before update-cad 2 and sync-system 5, make a small change (lengthen a
  plate, add a screw) so there's something to commit.

Rough cost: about 60–120 Onshape calls for all of them together (the hover popups show each
one), out of the team's 500 a day.

| Prompt | Tutorial | Step |
|---|---|---|
| [`sync-system-5`](sync-system-5.md) | Link and sync a system from Onshape | Check the changes and commit them |
| [`update-cad-2`](update-cad-2.md) | Update the CAD or the Basepart | Look through what changed |
| [`update-cad-3`](update-cad-3.md) | Update the CAD or the Basepart | New Onshape version, or a sub-version |
| [`update-cad-4`](update-cad-4.md) | Update the CAD or the Basepart | Commit CAD |
| [`basepart-final-1`](basepart-final-1.md) | Start a system from its Basepart (Part Studio) | Open the panel in the Part Studio |
| [`basepart-final-2`](basepart-final-2.md) | Start a system from its Basepart (Part Studio) | Pick the robot and the system |
| [`basepart-final-3`](basepart-final-3.md) | Start a system from its Basepart (Part Studio) | Press Sync as system Basepart |
| [`basepart-final-4`](basepart-final-4.md) | Start a system from its Basepart (Part Studio) | Later: replace it with the assembly |
| [`geometry-sketches-1`](geometry-sketches-1.md) | Show a Basepart's sketches in 3D (Geometry) | Open Geometry from the Basepart's panel |
| [`geometry-sketches-2`](geometry-sketches-2.md) | Show a Basepart's sketches in 3D (Geometry) | Tick the sketches to show |
| [`geometry-sketches-3`](geometry-sketches-3.md) | Show a Basepart's sketches in 3D (Geometry) | Save Geometry |
| [`insert-parts-3`](insert-parts-3.md) | Insert parts into Onshape from a robot or the shelf | Pick parts and press Insert |
| [`panel-comments-2`](panel-comments-2.md) | Comment on the design from inside Onshape | Write what should change |
| [`panel-comments-3`](panel-comments-3.md) | Comment on the design from inside Onshape | Add a snip of the model |
| [`panel-comments-4`](panel-comments-4.md) | Comment on the design from inside Onshape | Pick the part and add it |

## Look-only (12)

These only open, hover and scroll: they press nothing that saves or calls Onshape, and end with
the pointer resting on the button. They're still best recorded on the Tutorial Demo robot and
documents (clean names, no teammates' comments on screen); the ones showing comments must be.

| Prompt | Tutorial | Step |
|---|---|---|
| [`sync-system-2`](sync-system-2.md) | Link and sync a system from Onshape | Open the OrbitBOM panel in your assembly |
| [`sync-system-3`](sync-system-3.md) | Link and sync a system from Onshape | Link it to a robot and a system |
| [`sync-system-4`](sync-system-4.md) | Link and sync a system from Onshape | After a CAD change: Update system → Update BOM |
| [`update-cad-1`](update-cad-1.md) | Update the CAD or the Basepart | Press Update system, then Update CAD |
| [`update-cad-6`](update-cad-6.md) | Update the CAD or the Basepart | On a Basepart: Update Basepart |
| [`basepart-final-5`](basepart-final-5.md) | Start a system from its Basepart (Part Studio) | Link the Final for the BOM |
| [`insert-parts-1`](insert-parts-1.md) | Insert parts into Onshape from a robot or the shelf | Open Insert in the panel |
| [`insert-parts-2`](insert-parts-2.md) | Insert parts into Onshape from a robot or the shelf | Pick the robot and the version |
| [`insert-parts-4`](insert-parts-4.md) | Insert parts into Onshape from a robot or the shelf | Or take a library part from the shelf |
| [`insert-parts-5`](insert-parts-5.md) | Insert parts into Onshape from a robot or the shelf | Keep inserts up to date (Inserted here) |
| [`panel-comments-1`](panel-comments-1.md) | Comment on the design from inside Onshape | Open Comment in the panel |
| [`panel-comments-5`](panel-comments-5.md) | Comment on the design from inside Onshape | Read, answer and tick off comments |
