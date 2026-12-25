import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/assembly/ (page.tsx, Assembly.tsx: TopView, phone
// Branches), src/components/assembly/Steps.tsx (the list, Whole view, one step at a time), StepPicture.tsx
// (pictures, Replay), StepSide.tsx (screws, tools, check, parts), BuildMode.tsx, Branches.tsx,
// StepEditor.tsx (sub-assemblies made as steps), src/lib/assembly/view.ts (done, progress), ReadyLine.tsx,
// MissingWindow.tsx, KitList.tsx and src/lib/assembly/ready.ts (what can be built now, what's missing).
export default tutorial({
  slug: "assembly-guide",
  category: "assembly",
  title: "Follow the Assembly guide",
  summary:
    "The Assembly page is the robot's build guide: the robot in 3D coloured by sub-assembly, and one step at a time for each system and sub-assembly, with pictures that move, the parts, the screws and the tools.",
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
    "start building",
    "build mode",
    "real size screw",
    "replay",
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
      body: `The robot's own steps are listed beside the 3D. A step with the cube icon stands for a whole system, one with the layers icon for a whole sub-assembly: **Open** goes into it. Systems or sub-assemblies no step stands for yet are listed under **Whole view**, dashed; tap one to open it.

**Branches** (under the steps on a PC) goes straight to any system or sub-assembly.`,
      video: "assembly-guide/2",
      shot: "PC. Assembly page: point at the robot's steps and a system step (cube icon), click Open Intake so its page opens.",
    },
    {
      title: "Read one step at a time",
      body: `Tap a step in the list: only that step shows, always laid out the same way. The picture and what to do in it, then the **Screws**, the **Tools**, **Check before you continue** and **Parts in this step**. A **⚠ Critical step** needs extra care.

- A step can have several pictures: tap the small ones to go through them. New parts are orange, parts from earlier steps grey.
- Parts slide in the way they really go in. **Replay** shows it again; drag the bar beside it to move them slowly yourself.
- Turn the 3D with a finger, or tap a part to open its part window. **Pictures only** shows still pictures, which is easier on an old phone.
- **Right way** and **Wrong way** show a part that is easy to put in wrong.
- **Show at real size** draws a screw as big as the real one, so you can hold yours against the screen. The first time, set the size once with a bank card or student card.

**Next step** and **Back** go through the steps.`,
      video: "assembly-guide/3",
      shot: "Phone. An opened sub-assembly: tap step 2; the parts slide in; tap Replay, drag the bar back and forth, tap picture 2; tap Show at real size and close it.",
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
      title: "Build with your hands full: Start building",
      body: `**Start building** fills the screen with big buttons, for a phone on the bench. It starts with the finished picture, the tools and the parts to collect. Then **Next** goes picture by picture, and **Done** ticks the step and goes on. A step that has to wait: **Skip**.

At the end you see the last picture again, and **Move it** shows how the mechanism should move, if the CAD has it.

- **Whole view** goes back to the whole robot, system or sub-assembly. Tap a part there to jump to the step that uses it.
- **Branches** (a button on a phone) shows the robot, its systems and their sub-assemblies like a tree: tap any row to go there. On a phone the path at the top (*Robot › System › Sub-assembly*) goes back up.`,
      video: "assembly-guide/4",
      shot: "Phone. Opened sub-assembly: tap Start building, tap Start, tap Next through the pictures of a step, tap Done; at the end tap Move it; tap Close.",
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
