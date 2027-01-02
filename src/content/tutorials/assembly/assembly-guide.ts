import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/assembly/ (page.tsx, Assembly.tsx: TopView, phone
// Branches), src/components/assembly/Steps.tsx (the cards), StepCard.tsx, StepFilm.tsx
// (the film), Tray.tsx (the parts tray, the flight out of it), StepSide.tsx (tools, check), MoveIt.tsx, Branches.tsx,
// StepEditor.tsx (sub-assemblies made as steps), src/lib/assembly/view.ts (done, progress), ReadyLine.tsx,
// PartsList.tsx and src/lib/assembly/ready.ts (what can be built now, what's missing).
export default tutorial({
  slug: "assembly-guide",
  category: "assembly",
  title: "Follow the Assembly guide",
  summary:
    "The Assembly page is the robot's build guide: the robot in 3D as far as it is built, and a card for each step, with a short film of the parts flying out of its parts tray into place, and the tools.",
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
    "film",
    "real size screw",
    "replay",
    "branches",
    "part number",
    "which parts go here",
    "what is missing",
    "missing parts",
    "parts ready",
    "can we start wiring",
    "parts list",
    "parts check",
    "fetch parts",
    "which drawer",
    "parts tray",
    "what can we build now",
    "what should i build",
    "i'm free",
    "instructions not clear",
    "can't see the picture",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  help: ["/robots/*/assembly"],
  intro: `The **Assembly** page tells the Build Team how to put the robot together, one step at a time. The CAD Team writes the steps; everyone reads them and ticks them off.

It's a tree: the **robot** has its own steps, some of which stand for a whole **system**; a system has its steps, some of which stand for a whole **sub-assembly**. The CAD Team makes each system's sub-assemblies and puts parts in them; a part in none sits straight in the system.`,
  steps: [
    {
      title: "Open Assembly and look at the robot",
      body: `In the left panel press **Assembly**. It opens on the whole robot as far as it is built: what is built is solid, what can be built now is orange, and the rest is see-through. Hover a part to see its step; click or tap it to go there.

The bar under it is the whole build. Drag it back to see how the robot got here, or forward to see what comes; **Play** shows it built step by step. **CAD colours** shows the robot finished, in Onshape's colours; **Build** goes back.`,
      video: "assembly-guide/1",
      shot: "PC. Left panel: click Assembly; the robot filling in; hover one part so its step's name shows; drag the bar back and forward, press Play; switch to CAD colours and back to Build.",
    },
    {
      title: "Pick a system or a sub-assembly",
      body: `**Branches** (on the right on a PC, a button on a phone) shows the robot and its systems like a tree. Systems are built side by side, so every group opens its own: tap a system to go there. On a PC the arrow beside its title folds it away, so the steps get more room.

A system whose steps are in **jobs** opens into them, its sub-assemblies among them, in the order they are built. A line runs from each job to the ones that wait for it: two that stand side by side can be built side by side. An orange dot is **Ready to build**, a green one with a check is done, and under the others it says which parts are missing or which job comes first. Tap a job to see only its steps; tap the system to see them all.

**Next steps**, above the cards, lists what can be built right now, one for each system or sub-assembly whose parts are here. Tap one to go straight to that step. **I'm free**, beside it, gives you one job: its parts are here, nobody is on it, and the most work waits for it. **Take it** opens it with your name on its first step; **Another** shows the next one.

A step with the layers icon is a whole sub-assembly, one with the cube icon a whole system. Opened, it lists its own steps with a tick on each one done and how far it has got, and **Open** goes into them: build it first, then it goes in here whole.`,
      video: "assembly-guide/2",
      shot: "PC. Assembly page: in Branches click Intake; point at Next steps, then click one so the page goes to that step.",
    },
    {
      title: "Scroll through the steps",
      body: `Each step is a card, one under the other, like LEGO instructions: just scroll. The cards start closed, showing only their title: press a title to open its card, press it again to close it. An open card is always laid out the same way: the film with its **Parts** tray right under it and what to do, then the **Tools** and **Check before you continue**.

- The film of the card in the middle of the screen plays by itself: each part flies out of its tile in the **Parts** tray under the film, its name beside it, and goes in the way it really does; a hex key turns the screws. A tile lights orange while its part goes in, and greys once all its copies are in.
- Point at a tile to light its part in the 3D, or at a part in the 3D to light its tile.
- A closed card says under its title what it takes: how many parts and screws, and the tools.
- **What to do**, beside the film (under it on a phone), is the step's lines in order. It goes through them by itself, the one playing now in orange; tap one to see it again.
- **Turn it over** on a line: turn the build over first. The film swings round slowly to show it from the other side.
- **Watch out**, in red, is the one mistake that is easy to make in that step. **Why now** says why the step comes at this point.
- The parts going in now are orange, the others have their own colours.
- Pause it with the round button, or drag the bar to move the parts slowly yourself.
- Turn the 3D with a finger (**Back to the view** puts it back), or tap a part to open its part window.
- Right-click the 3D (long press on a phone) → **Ghosts** shows the parts that go in later, see-through. The slider makes them clearer or fainter, all the way right makes them solid, ✕ takes them away.
- **Right way** and **Wrong way** show a part that is easy to put in wrong.
- Tap a screw in the **Parts** tray to see its picture. **Show at real size** there draws it as big as the real one, so you can hold yours against the screen. The first time, set the size once with a bank card or student card.

The dots on the right edge of the screen are the steps: hover one (or slide a finger along them) to see which step it is, and click to go there.

Inside a job or a sub-assembly the 3D stays in its place and the steps' lines scroll beside it (under it on a phone): the line in orange is the one the 3D shows. Scroll to go on, or press Play to see all of it as one film.

Steps already done are folded under **Finished**. Scrolled away? **Back to step 4** brings you to the first step still to do. After a sub-assembly's last card, **Continue in Intake** goes on to where it goes in its system.`,
      video: "assembly-guide/3",
      shot: "Phone. An opened sub-assembly: scroll to step 2; the parts slide in; pause it, drag the bar back and forth, tap its second line; tap a screw in the Parts tray, look at its picture and close it.",
      phone: true,
    },
    {
      title: "Something isn't clear? Press ?",
      body: `Every line of a step has a **?** beside it. Press it and pick what's wrong: **Can't see it**, **Which part?**, **Doesn't fit** or **Wrong order**. That's all: the CAD Team sees it on that line, with your name, and the picture gets fixed.

The **?** stays orange on your phone until they fix it. Got it after all? Press it again, then **It's clear now**.`,
    },
    {
      title: "See what you can build now, and what's missing",
      body: `**Next steps** lists what can be built now: all its parts are here. **Waiting for parts**, under the 3D, lists the ones that can't start yet. Tap a number to go to that step.

Each step says it too: **Parts ready**, or **Waiting on 3 parts: 2 at the CNC, 1 on order**. Tap that line to see them in the **Parts list**. A part waiting for QA isn't ready yet.

The **Parts** tray on each step is also a checklist: tick the box in a tile's corner once that part is in front of you. A clock marks a part that isn't here yet. Tap a part for the rest: its picture, its number, how many are here and the drawer it's in. The ticks stay on your phone only.

**Fetch for the next steps**, under Next steps, is one walk to the drawers: the parts those steps take, by the place they wait in, with its picture. The map icon flies to it. Tick each part as you take it: it's the same tick as in the step's **Parts** tray. **All that can be built** adds the steps after them.

**Parts list** at the top shows the sub-assemblies and how many parts each still misses. Tap one to see its parts, step by step, each with where it is now. **By where it is** groups them by machine, order or QA instead. Tap a part for more about it and the steps that take it, or a step to go to it.`,
      video: "assembly-guide/5",
      shot: "Phone. Opened system: point at Next steps, tap a Waiting on line so the Parts list opens on Missing, switch to By where it is, close it; tick two parts in the Parts tray and tap one to see its small window.",
      phone: true,
    },
    {
      title: "See the whole thing, and how it moves",
      body: `The 3D on top shows the robot or the system as far as it is built; **CAD colours** shows it finished. Tap a part there to jump to the step that uses it.

**Move it** shows how the mechanism should move, if the CAD has it. Then try the real one: it should move the same way, with nothing rubbing.

On a phone the path at the top (*Robot › System › Sub-assembly*) goes back up.`,
      video: "assembly-guide/4",
      shot: "Phone. Opened sub-assembly: tap Move it on the 3D on top, tap a part to jump to its step; tap the system's name in the path at the top.",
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
