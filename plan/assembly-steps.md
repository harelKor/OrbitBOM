# Assembly steps with pictures

Harel, 2026-12-25. Builds on `plan/assembly-guides.md`. Four stages, each waits for his OK.

1. Clickable sketch: approved ("remove torque and loctite below tools. remove print.").
2. **The step page (built)**: a card a step down the page, always laid out the same: picture and action,
   screws, tools, check before you continue, right / wrong, parts, note.
3. **Claude drafts (built)**: steps from the CAD through MCP and the skill `/assembly-steps`; only CAD sees a draft
   until it's approved.
4. "Unclear step" from the shop, and updating only the steps a CAD change touches.

## How it works

- `assembly_steps.guide` (jsonb, null = a step as before: one view, title, note). Shape and maths in
  `src/lib/assembly/guide.ts`; every write goes through `cleanGuide`.
- A picture (`StepShot`) = camera, what slides in and from where (mm, model axes), labels, cut, see-through,
  hidden, words in both languages. `sceneOf` turns it into what the viewer draws, with earlier steps grey.
- `src/components/viewer/shots.ts` draws it from the kept 3D model. `wayOut` tries the model's axes and the part's
  own and takes the one where fewest points hit something.
- Cameras are kept for a 16:10 picture; `cover` widens them for a phone.
- Stills are drawn in the CAD member's browser on Save and kept in R2; a missing one is drawn on the spot.
  "Pictures only" (and "reduce motion") uses them.
- Real-size screws: the size is read from the name (`fastenerSize.ts`); the screen is set once per device with a card.
- Getting around (Harel, 2026-12-26): the steps are cards you scroll through, like LEGO instructions; no Next / Back and
  no full-screen "Start building". `Branches.tsx` holds only systems and sub-assemblies, side by side because different
  students build them at once. "Next steps" above the cards lists what can be built now, one per system or sub-assembly.
- `StepDots.tsx`: a dot a step at the right edge of the screen. A step folds; its pictures, when several, are closed at
  first (`StepCard`).
- The picture nearest the middle goes live once scrolling rests. Cards more than about a screen away hold only their
  kept stills (`useNear`), so a long system doesn't work out every step's 3D.
- "Move it" (`MoveIt.tsx`, on the whole view) plays the first mechanism the model's mates allow.

## Drafts

- `assembly_steps.draft`. `loadAssembly` leaves drafts out unless asked (`{ drafts: true }`, only for `instruct`), with a
  sub-assembly whose own step is a draft and all in it (`published` in `view.ts`). So ticking, stock, To Fab and
  builders never meet one. Approve (page only, no MCP tool) also approves the draft sub-assembly a step is in.
- MCP `draft_assembly_steps` adds drafts and changes only drafts. Changing a step that is already approved waits for stage 4.
- `npm run cad -- steps <folder>` (`scripts/cad/steps.ts`): Claude writes `steps.json` with part numbers and words; the
  script works out copies, cameras, the free way in and label points, draws every picture, and sends.
- Checks (`src/lib/assembly/check.ts`): forgotten and repeated copies, something in the way of a part going in, a part
  shut in by earlier ones, no room for a key, a part that touches nothing yet. Rays from both sides; faces slid along
  and 0.3 mm of overlap are let pass. Straight ways only, so a part that must be tilted in is reported too.
- A draft has no stills; the first CAD member who opens it draws them in the browser and they are kept (`useFillStills`).

## The film and the Parts list (Harel, 2026-12-26)

- A step plays as one film through its pictures, like the LEGO app: the parts wait on a dark bench, go in one by one, a hex
  key turns the screws. A line per picture under it; tap one to play it. Orange = going in now.
- The Parts list replaced the Parts window, the Kit list and What's missing. Every part under the step that takes it, or by
  where it is, with a five-part bar: not started, being made or ordered, at QA, here, in the robot.
- A step's Parts check is a checklist; its ticks stay on the device.
