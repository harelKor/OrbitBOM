import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/assembly/ (page.tsx, Assembly.tsx: TopView, phone
// Branches), src/components/assembly/StepSlides.tsx (the robot's column, Finished, slides, Tap to show
// in 3D, Brings in, Parts in this step, Back to step N, not in a step yet), Branches.tsx,
// SubsPanel.tsx (sub-assemblies made by the team), src/lib/assembly/view.ts (done, progress).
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

It's a tree: the **robot** has its own steps, some of which stand for a whole **system**; a system has its steps, some of which stand for a whole **sub-assembly**. The CAD Team makes each system's sub-assemblies and puts parts in them; a part in none sits straight in the system.`,
  steps: [
    {
      title: "Open Assembly and look at the robot",
      body: `In the left panel press **Assembly**. It opens on the whole robot: on top the robot in 3D, each system in its own colour (inside a system, each sub-assembly). Hover a part to light up its system with its name; click or tap it to jump to the step that uses it.

**CAD colours** shows the robot in Onshape's colours instead; **Assembly** brings the system colours back.`,
      video: "assembly-guide/1",
      shot: "PC. Left panel: click Assembly; the 3D robot in system colours; hover one part so its system lights with its name; switch to CAD colours and back to Assembly.",
    },
    {
      title: "Pick a system or a sub-assembly",
      body: `Under the 3D are the robot's own steps. A step with the cube icon stands for a whole system, one with the layers icon for a whole sub-assembly: **Open** goes into it. Systems or sub-assemblies no step stands for yet are listed under the steps, dashed; tap one to open it.

**Branches** (on the right on a PC) goes straight to any system or sub-assembly.`,
      video: "assembly-guide/2",
      shot: "PC. Assembly page: point at the robot's steps and a system step (cube icon), click Open Intake so its page opens.",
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
      shot: "Phone. Opened system: tap Branches, tap another sub-assembly; then scroll down and tap ↓ Back to step N; tap the robot's name in the path to go back to the robot's steps.",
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
      fix: "The CAD Team puts parts in sub-assemblies: on the system's page, **Sub-assemblies**, then move the part (see [Write assembly steps](/tutorials/assembly/assembly-write)).",
    },
    {
      problem: "“No steps written here yet.”",
      fix: "The CAD Team hasn't written this guide yet. See [Write assembly steps](/tutorials/assembly/assembly-write).",
    },
  ],
  related: ["assembly-tick", "assembly-write", "part-window"],
});
