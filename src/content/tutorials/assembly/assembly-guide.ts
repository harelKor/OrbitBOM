import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/assembly/ (page.tsx, Assembly.tsx: TopView, phone
// Branches), src/components/assembly/StepSlides.tsx (the robot's column, Finished, slides, Tap to show
// in 3D, Brings in, Parts in this step, Back to step N, not in a step yet), Branches.tsx,
// StepEditor.tsx (sub-assemblies made as steps), src/lib/assembly/view.ts (done, progress), ReadyLine.tsx,
// MissingWindow.tsx, KitList.tsx and src/lib/assembly/ready.ts (what can be built now, what's missing).
export default tutorial({
  slug: "assembly-guide",
  category: "assembly",
  title: "Follow the Assembly guide",
  summary:
    "The Assembly page is the robot's build guide: the robot in 3D coloured by sub-assembly, and step-by-step slides for each system and sub-assembly, with the parts each step adds.",
  who: ["everyone"],
  minutes: 4,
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
    "what is missing",
    "missing parts",
    "parts ready",
    "can we start wiring",
    "kit list",
    "what can we build now",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  help: ["/robots/*/assembly"],
  intro: `The **Assembly** page tells the Build Team how to put the robot together, one step at a time. The CAD Team writes the steps; everyone reads them and ticks them off.

It's a tree: the **robot** has its own steps, some of which stand for a whole **system**; a system has its steps, some of which stand for a whole **sub-assembly**. The CAD Team makes each system's sub-assemblies and puts parts in them; a part in none sits straight in the system.`,
  steps: [
    {
      title: "Open Assembly and look at the robot",
      body: `In the left panel press **Assembly**. It opens on the whole robot: on top the robot in 3D, each system in its own colour (inside a system, each sub-assembly). Hover a part to see which system it belongs to; click or tap it to jump to the step that uses it.

**CAD colours** shows the robot in Onshape's colours instead; **Assembly** brings the system colours back.`,
      video: "assembly-guide/1",
      shot: "PC. Left panel: click Assembly; the 3D robot in system colours; hover one part so its system's name shows; switch to CAD colours and back to Assembly.",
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

Tap the picture (**Tap for 3D**) to turn the step in 3D (the step in the middle of the screen turns live by itself); tap a part there, or in the list, to open its part window. **Brings in** lists earlier steps that join this one, each in its own colour.`,
      video: "assembly-guide/3",
      shot: "Phone. An opened sub-assembly: scroll through two slides, tap a slide's picture so it turns into live 3D, rotate it, tap a part so its window opens; close.",
      phone: true,
    },
    {
      title: "See what you can build now, and what's missing",
      body: `Under the name of the robot, a system or a sub-assembly, **Build now** lists the steps whose parts are all here. **Waiting for parts** lists the ones that can't start yet. Tap a number to go to that step.

Each step says it too: **Parts ready**, or **Waiting on 3 parts: 2 at the CNC, 1 on order**. Tap that line for **What's missing**: the step's missing parts and those of the steps before it, by where they are. A part waiting for QA isn't ready yet.

**Kit list** shows what to collect, drawer by drawer: the map icon shows where, and the ticks stay on your phone only.

**Parts** at the top lists every part of the robot, a system or a sub-assembly, the ones in no step too, with **−** and **+** for how many are in the robot.`,
      video: "assembly-guide/5",
      shot: "Phone. Opened system: point at Build now, tap a Waiting on line so What's missing opens, close it; tap Kit list, tick two parts and tap a map icon.",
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
      problem: "A step says it's waiting for a part that is already here",
      fix: "Its status or the shelf's count is behind. Tap the line, open the part and set its status, or correct the count in Inventory: the step turns ready by itself.",
    },
    {
      problem: "“The 3D view shows here once the robot's 3D model is exported (Update 3D model on the robot page).”",
      fix: "A CAD member presses **Update 3D model** on the robot dashboard. The steps' text works without it.",
    },
    {
      problem: "A part is in the wrong sub-assembly, or in none",
      fix: "The CAD Team edits the sub-assembly's step on the system's page and picks its parts again (see [Write assembly steps](/tutorials/assembly/assembly-write)).",
    },
    {
      problem: "“No steps written here yet.”",
      fix: "The CAD Team hasn't written this guide yet. See [Write assembly steps](/tutorials/assembly/assembly-write).",
    },
  ],
  related: ["assembly-tick", "assembly-write", "part-window"],
});
