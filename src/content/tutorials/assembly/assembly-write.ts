import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/assembly/StepSlides.tsx (Edit steps / Done editing, + Step, + Sub-assembly
// step, + System step, + Step here, ↑ ↓ Edit Delete, Rename, Sub-assemblies, "CAD changed…",
// countUnused), StepEditor.tsx (New step window: tap parts, PartSearch, Title, What to do, Critical
// step, Bring in earlier steps, Save step), SubsPanel.tsx (making sub-assemblies),
// src/app/(app)/robots/[robotId]/assembly/actions.ts (instruct), src/lib/assembly/subs.ts.
export default tutorial({
  slug: "assembly-write",
  category: "assembly",
  title: "Write assembly steps",
  summary:
    "Turn the CAD into a build guide: for each system and sub-assembly, add steps with the parts they add, a camera view, a short instruction, and place each sub-assembly in its system's order. CAD Team.",
  who: ["cad", "admin"],
  minutes: 4,
  keywords: [
    "write steps",
    "edit steps",
    "add step",
    "new step",
    "create assembly guide",
    "write assembly instructions",
    "sub-assembly step",
    "reorder steps",
    "delete step",
    "rename sub-assembly",
    "critical step",
    "bring in earlier steps",
    "step picture",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  intro: `Writing steps is for the CAD Team (and admins). Each step adds some parts, shows them from a good angle and says what to do. A system's own column lists its loose parts' steps and places its sub-assemblies in order; each sub-assembly gets its own steps on its own page.

> The robot has its own steps too: **+ System step** there stands for a whole system, so the robot's page says in which order systems are built and joined.`,
  steps: [
    {
      title: "Open a system and press Edit steps",
      body: `On **Assembly**, open the system or sub-assembly you want to write, and press **Edit steps** at the top. Every slide gets **↑ ↓**, **Edit** and **Delete**, a **+ Step here** line above it, and the bottom gets **+ Step** (and on a system's page with sub-assemblies, **+ Sub-assembly step**).

The note at the bottom says how many parts here aren't in a step yet (not every part needs one).`,
      video: "assembly-write/1",
      shot: "PC as CAD. Assembly page: open the Intake system, click Edit steps; point at the ↑ ↓ Edit Delete buttons, + Step here, and the + Step / + Sub-assembly step buttons at the bottom.",
    },
    {
      title: "Add a step: pick its parts",
      body: `Press **+ Step** (or **+ Step here** to put it before a slide). The **New step** window shows the system in 3D: parts not used yet are see-through, parts from earlier steps are grey.

Tap the parts this step adds: they turn orange. Or search for them in **Parts in this step** (COTS hardware is there too); the list shows which step already uses a part. Tap **✕** to drop one.`,
      video: "assembly-write/2",
      shot: "PC as CAD. Click + Step; in the New step window click three parts in the 3D (they turn orange), then search 'bearing' in Parts in this step and pick one; remove one with ✕.",
    },
    {
      title: "Set the view, the title and what to do",
      body: `Turn and zoom the 3D the way a builder should look at it: **Save** keeps that camera and a picture of the step.

- **Title**: short, like *Press bearings into the side plates*.
- **What to do**: order, orientation, torque, Loctite… a few clear lines.
- Tick **⚠ Critical step** when a mistake here is hard to undo.
- **Bring in earlier steps** draws a finished earlier step in one colour, so builders see where the new parts go.

Press **Save step**.`,
      video: "assembly-write/3",
      shot: `PC as CAD. In the New step window rotate the view, type "Press bearings into the side plates" as Title and two lines in What to do, tick Critical step, click Step 1 under Bring in earlier steps, press Save step; the new slide appears.`,
    },
    {
      title: "Make sub-assemblies",
      body: `On a system's page press **Sub-assemblies**. **+ New sub-assembly** adds one; type its name. Then put parts in it:

- Tap a sub-assembly's heading, then tap parts in the 3D on top (or drag a box over them): they go into it. Tapping one already in it takes it out.
- Or tap part cards (or drag a box over them) and pick **Move to…**.
- Or drag a card onto another sub-assembly (on a phone: hold it first).

**↑ ↓** set their order, **✕** deletes one (if it has steps, it says how many go with it; its parts go back to the system). Press **Save**; **Cancel** drops the changes.`,
      video: "assembly-write/4",
      shot: "PC as CAD. Intake system: click Sub-assemblies, + New sub-assembly, type 'Roller arm', click four parts in the 3D, select two cards and Move to… Roller arm, Save.",
    },
    {
      title: "Place sub-assemblies and systems in order",
      body: `On a system's page, **+ Sub-assembly step** adds a step that stands for a whole sub-assembly: pick it in **Sub-assembly** (already placed ones say so), optionally give it a title, set the view, and save. Builders tap it to open that sub-assembly's own steps. On the robot's page, **+ System step** does the same for a whole system.

On a sub-assembly's page in **Edit steps**, **Rename** changes its name.`,
      video: "assembly-write/5",
      shot: "PC as CAD. Intake system in Edit steps: click + Sub-assembly step, pick 'Roller arm', Save step; open that sub-assembly, click Rename, type 'Roller arm v2', OK.",
    },
    {
      title: "Reorder, edit, and finish",
      body: `Use **↑** and **↓** to move a step, **Edit** to change it, **Delete** to remove it (it asks first; it can't be undone). Press **Done editing** when you're finished.

When the CAD changes and a step's parts leave the BOM, the slide says *CAD changed: some of its parts left the BOM. Edit it to check.*`,
      video: "assembly-write/6",
      shot: "PC as CAD. In Edit steps, move a step up with ↑, open Edit on it and close, then click Done editing.",
    },
  ],
  tips: [
    "Write steps in the order the shop builds: loose parts and small sub-assemblies first, then bring them together.",
    "Short steps are easier to follow on a phone: two to six parts per step works well.",
  ],
  troubleshoot: [
    {
      problem: "“Only the CAD Team can write assembly steps.”",
      fix: "Writing is for the CAD Team and admins. Build members read and tick steps.",
    },
    {
      problem: "“Give the step a title.” / “Pick a sub-assembly.”",
      fix: "A normal step needs a title; a sub-assembly step needs its sub-assembly picked (make one first with **Sub-assemblies**).",
    },
    {
      problem: "“No 3D model yet: the step saves without a view.”",
      fix: "The robot's 3D model hasn't been exported. Press **Update 3D model** on the robot dashboard, then edit the step to add its view.",
    },
  ],
  related: ["assembly-guide", "assembly-tick", "sync-system"],
});
