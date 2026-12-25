# Assembly steps with pictures and Build mode

Harel, 2026-12-25. Builds on `plan/assembly-guides.md`. Four stages, each waits for his OK.

1. Clickable sketch: approved ("remove torque and loctite below tools. remove print.").
2. **The step page (built)**: one step at a time beside the list, always laid out the same: picture and action,
   screws, tools, check before you continue, right / wrong, parts, note.
3. Claude drafts the steps from the CAD through MCP and a skill; only CAD sees a draft until it's approved.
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
- "Move it" plays the first mechanism the model's mates allow.
