import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/wiring/page.tsx (who sees it, no wiring yet), src/components/wiring/
// (Wiring.tsx: the tabs; TopView.tsx; tabs.tsx: Build, Cables, Map, Parts; rows.tsx: a cable's row and ticks;
// Robot3D.tsx: the 3D and its two lists; useTicks.ts), src/lib/wiring/ticks.ts (made / in the robot, what a changed
// cable loses), src/components/shell/LeftNav.tsx (Wiring in the left panel).
export default tutorial({
  slug: "robot-wiring",
  category: "assembly",
  title: "Wire the robot from the Wiring page",
  summary: "Every cable of the robot in 3D, how long to cut it, where it goes and in which order. Tick cables as they're made and as they go in, so two people never do the same one.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "wiring",
    "wire the robot",
    "wires",
    "cable",
    "cables",
    "electrical",
    "electronics",
    "pdp",
    "pdp channel",
    "which channel",
    "breaker",
    "awg",
    "wire length",
    "cut a wire",
    "crimp",
    "can bus",
    "can order",
    "can line",
    "terminator",
    "ethernet",
    "motors",
    "wiring weight",
    "show the wiring to the team",
  ],
  open: { href: "/robots/{robot}/wiring", label: "Open Wiring" },
  help: ["/robots/*/wiring"],
  intro: `**Wiring** is in the left panel under **Robot**, once the robot has one. The wiring is made with Claude after the CAD is finished; the page shows it, and you build from it.

The robot in 3D is on one side (on top on a phone), and five tabs are beside it: **Top view**, **Build**, **Cables**, **Map** and **Parts**.

> Everyone on the project can look. Ticking needs the Build Team or the CAD Team. Admins see a new wiring first, and the team sees it once an admin shows it.`,
  steps: [
    {
      title: "Top view: what's done, and what's next",
      body: `The bar on top counts everything to put on the robot. Under it, **Start:** or **Next:** opens the first step that still has something left.

Below are all the components: **Power**, **Control**, **CAN devices**, **Cameras** and **Motors**, then the list of steps. Press a component to see its cables and light them up in the 3D. Its tick says it's on the robot; a motor's tick says all its cables are in.

**Check place** means its exact place was guessed. Press it to read what was guessed, and check it on the real robot.`,
    },
    {
      title: "Cables: cut and crimp on the bench",
      body: `**Cables** lists every cable by kind: main power, power from the PDP, each CAN line and more. Type in **Find a cable or channel** to get to one fast.

Each row says where the cable goes, its thickness (AWG), its breaker, and the length to cut in mm. The spare is already in the length, so cut exactly that. A power cable has a red length and a black one. A dark number in a box is its channel on the PDP.

Tick it here once it's cut and crimped. In the other lists it then reads **Made, not in the robot yet**.`,
    },
    {
      title: "Build: put it in the robot, step by step",
      body: `**Build** shows one step at a time: what to do, and the boxes and cables that belong to it. The 3D moves to the right place and shows only this step's cables. The arrows go to the step before and the next one.

Tick each cable once it's in the robot, or press **Step done** to tick everything in the step and go on. **Not done** takes all the ticks of a step off again, after asking.

Your name is kept with each tick, and others see it within about 20 seconds. On a phone the screen stays on while this tab is open, up to 10 minutes without a touch.`,
    },
    {
      title: "Use the 3D",
      body: `- Press a cable or a box in the 3D, and its row lights up in the list. It works the other way too.
- The card at the bottom names the picked cable, and its **Step** button jumps to the step that lays it. ✕ shows all the cables again.
- The first list on top changes how the robot is drawn: **See-through**, **Solid**, **Wires only**, or only the chassis.
- **Go to…** jumps to a place on the robot.
- Where a mechanism moves, a slider moves it, so you can see that the cable is long enough.`,
    },
    {
      title: "Map: while you stand at the robot",
      body: `**Map** is for checking. **PDP channels** shows which cable sits in each channel, left and right as you see them from the front of the robot looking down.

**CAN order** lists each CAN line from its first device to its last. **120 Ω here** marks the device where the line ends and needs the resistor. Press a name to see its cable in the 3D.`,
    },
    {
      title: "Parts: what to prepare, and the weight",
      body: `**Parts** lists what the whole job takes: wire, connectors, ties and boxes. Get it all before you start.

Under it is the **Weight** of the wiring, which the CAD doesn't have. Some of it is estimated. Members of the CAD Team and admins can put one on a scale, press its weight and type the real one; every robot uses it from then on.`,
    },
    {
      title: "Admins: show it to the team",
      body: `A new wiring says **Only admins see this version**. Look through it, then find **Versions** at the bottom of **Top view** and press **Show to the team**. **Hide** takes it away from the team again.

When a newer wiring is shown, cables that didn't change keep their ticks. A cable that changed starts without one, so you can see what to redo.`,
    },
  ],
  tips: [
    "Two ticks for two jobs: in **Cables** it means made, in **Build** it means in the robot. One person can cut on the bench while another wires.",
    "No signal beside the robot? Open the page before you walk over. If the 3D doesn't load, the lists still work.",
  ],
  troubleshoot: [
    {
      problem: "“This robot has no wiring yet. It's made with Claude once the CAD is finished.”",
      fix: "Nobody made one for this robot, or an admin hasn't shown it to the team yet. Ask an admin.",
    },
    {
      problem: "“The CAD changed since this wiring was made, in …”",
      fix: "Something in those systems may have moved. Check their cables on the real robot before you cut, and ask the CAD Team whether a new wiring is coming.",
    },
    {
      problem: "“The 3D view couldn't load. The lists still work.”",
      fix: "Press **Try again** when the connection is better. Everything you need to cut and connect is in the lists.",
    },
    {
      problem: "A cable I made has no tick any more",
      fix: "A newer wiring changed it: another length, channel or end. Compare it with its row before you use it.",
    },
  ],
  related: ["assembly-guide", "assembly-tick", "robot-issues", "design-check"],
});
