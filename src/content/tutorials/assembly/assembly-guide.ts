import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/assembly/ (page.tsx, Assembly.tsx: TopView, Overview,
// StepCard, phone Branches), src/components/assembly/StepSlides.tsx (Finished, slides, Tap to show in
// 3D, Brings in, Parts in this step, Back to step N), Branches.tsx, src/lib/assembly/groups.ts
// (subCodeOf: 1690-26-421-01 → "42"), src/lib/assembly/view.ts (done, progress).
export default tutorial({
  slug: "assembly-guide",
  category: "assembly",
  title: "Follow the Assembly guide",
  summary:
    "The Assembly page is the robot's build guide: the robot in 3D coloured by sub-assembly, and step-by-step slides for each system and sub-assembly, with the parts each step adds.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "assembly",
    "assembly page",
    "assembly guide",
    "build guide",
    "instructions",
    "how to build",
    "how to assemble",
    "build the intake",
    "build the drivetrain",
    "build a system",
    "steps",
    "sub-assembly",
    "subassembly",
    "slides",
    "branches",
    "part number",
    "which parts go here",
    "critical step",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  help: ["/robots/*/assembly"],
  intro: `The **Assembly** page tells the Build Team how to put the robot together, one step at a time. The CAD Team writes the steps; everyone reads them and ticks them off.

**Sub-assemblies come from the part number.** In *1690-26-421-01*, the *4* is the system and *42* is the sub-assembly, so every part numbered 42x lands in the same sub-assembly. A part numbered 40x sits straight in the system; parts with no number (most screws) belong to no sub-assembly.`,
  steps: [
    {
      title: "Open Assembly and look at the robot",
      body: `In the left panel press **Assembly**. On top, the robot in 3D, each sub-assembly in its own colour. Hover a part to light up its whole sub-assembly with its name; click or tap it to open that sub-assembly.

**CAD colours** shows the robot in Onshape's colours instead; **Assembly** brings the sub-assembly colours back.`,
      video: "assembly-guide/1",
      shot: "PC. Left panel: click Assembly; the 3D robot in sub-assembly colours; hover one part so its sub-assembly lights with its name; switch to CAD colours and back to Assembly.",
    },
    {
      title: "Pick a system or a sub-assembly",
      body: `Under the 3D, each system is a column of its steps in order, with a progress count. A step with the layers icon stands for a whole sub-assembly: tap it to open it. Sub-assemblies no step places yet come last, dashed.

Tap a system's name to open all of its steps.`,
      video: "assembly-guide/2",
      shot: "PC. Assembly page: point at the system columns and their progress, click a sub-assembly step (layers icon) so its page opens.",
    },
    {
      title: "Read the steps as slides",
      body: `An opened system or sub-assembly shows its steps one under another. Each slide has a picture of the step, a title, **what to do**, and the list of **Parts in this step**. A **⚠ Critical step** needs extra care.

Tap the picture (**Tap for 3D**) to turn the step in 3D (the step in the middle of the screen turns live by itself); tap a part there to open its part window. **Brings in** lists earlier steps that join this one, each in its own colour.`,
      video: "assembly-guide/3",
      shot: "Phone. An opened sub-assembly: scroll through two slides, tap a slide's picture so it turns into live 3D, rotate it, tap a part so its window opens; close.",
      phone: true,
    },
    {
      title: "Jump around",
      body: `- Steps already done when you opened the page fold into **Finished** at the top; tap it to see them.
- Scrolled away? **Back to step N** (↓ or ↑) brings you to the first step still to do.
- Tap a part in the 3D on top to jump to the next step that uses it.
- **Branches** (on the right on a PC, a button on a phone) shows the robot, its systems and their sub-assemblies like a tree: tap any row to go there. On a phone the path at the top (*Robot › System › Sub-assembly*) goes back up.`,
      video: "assembly-guide/4",
      shot: "Phone. Opened system: tap Branches, tap another sub-assembly; then scroll down and tap ↓ Back to step N; tap the robot's name in the path to go back to the overview.",
      phone: true,
    },
  ],
  tips: [
    "A sub-assembly's colour is always the same, on every page and every phone, so *the green one* means the same thing to everyone.",
    "Ticking steps as you build: see [Tick steps as you build](/tutorials/assembly/assembly-tick).",
  ],
  troubleshoot: [
    {
      problem: "“The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page).”",
      fix: "A CAD member presses **Update 3D model** on the robot dashboard. The steps' text works without it.",
    },
    {
      problem: "A part is in the wrong sub-assembly, or in none",
      fix: "Sub-assemblies come from the part number. Ask the CAD Team to fix the part's number in Onshape and sync the system.",
    },
    {
      problem: "“No steps written here yet.”",
      fix: "The CAD Team hasn't written this guide yet. See [Write assembly steps](/tutorials/assembly/assembly-write).",
    },
  ],
  related: ["assembly-tick", "assembly-write", "part-window"],
});
