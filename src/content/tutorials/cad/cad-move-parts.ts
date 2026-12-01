import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/viewer/motion.ts, kinematics.ts (drag along mates, the base is the part
// Onshape fixes), MotionPanel.tsx (Move bar, Exploded view, "Moved (not in CAD) · Reset
// positions"), picking.ts / ReviewScreen.tsx (rotation lock on phones), src/lib/model/mates.ts.
export default tutorial({
  slug: "cad-move-parts",
  category: "cad",
  title: "Move parts: drag mechanisms, Move and Exploded view",
  summary:
    "Drag an arm or an intake along its Onshape mates to see how it moves, slide or turn parts out of the way, or explode the robot to see how it goes together.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "mates",
    "drag part",
    "move part",
    "mechanism",
    "range of motion",
    "simulate",
    "articulate",
    "explode",
    "exploded view",
    "reset positions",
    "slide",
    "rotation lock",
  ],
  intro: `OrbitParts reads the assembly's **mates** (and their limits) from Onshape, so mechanisms move here the way they do in Onshape. Moving parts never changes the CAD: it's only on your screen.`,
  steps: [
    {
      title: "Drag a mechanism along its mates",
      body: `Left-drag a part that moves (an arm, a wrist, a slide): it follows its mates and stops at their limits, and the parts attached to it come along. The part Onshape fixes stays put.

On a phone one finger turns the view, so tap the **lock** button bottom left first (*Rotation locked: drag a part to move it*); tap it again to unlock.`,
      video: "cad-move-parts/1",
      shot: "PC. /dev/viewer with a sample model that has a revolute mate: left-drag the arm up and down to its limits; release.",
    },
    {
      title: "Move parts by hand",
      body: `Pick parts, right-click → **Move**. The bar at the bottom (**Move N parts**) has **Slide** and **Turn**: drag the arrows or rings in the view. Press **✓** or \`Esc\` when done.`,
      video: "cad-move-parts/2",
      shot: "PC. /dev/viewer: pick a bumper part, right-click → Move; drag the slide arrow out; switch to Turn and turn it a little; press ✓.",
    },
    {
      title: "Explode the robot",
      body: `Right-click empty space (or the view cube's menu) → **Exploded view**. Drag the slider to pull the parts apart; **Reset** puts them back, **✓** keeps the explosion while you look around.`,
      video: "cad-move-parts/3",
      shot: "PC. /dev/viewer: right-click empty space → Exploded view; drag the slider to about half; turn the view; press Reset.",
    },
    {
      title: "Put everything back",
      body: `While anything is moved, a chip says **Moved (not in CAD)**. Press **Reset positions** to put every part back where the CAD has it.`,
      video: "cad-move-parts/4",
      shot: "PC. /dev/viewer after dragging the arm: point at the Moved (not in CAD) chip and press Reset positions; the arm snaps back.",
    },
  ],
  tips: [
    "The Design check measures parts where the CAD puts them: reset moved or exploded parts before you run it.",
    "A comment keeps your view, including where you dragged a mechanism, so a teammate who opens it sees the arm in the same place.",
  ],
  troubleshoot: [
    {
      problem: "A part won't move when I drag it",
      fix: "It has no free mate (it's fixed, or welded to the fixed part). Use right-click → **Move** to slide it by hand.",
    },
    {
      problem: "On my phone, dragging turns the whole robot",
      fix: "Tap the lock button bottom left so one finger moves parts instead of turning the view.",
    },
  ],
  related: ["cad-3d-view", "cad-hide-section-measure", "design-check"],
});
