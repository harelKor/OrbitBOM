import { tutorial } from "@/lib/tutorials/types";

// Sources: src/config/statuses.ts (STATUSES, colours, MACHINE_STATUS_LABELS, FACTORY_STATUSES,
// PRINT_STATUSES), src/config/cots.ts (COTS_STATUSES, "To order" label in CotsCard.tsx),
// src/lib/status.ts (computeStatus / stageOf: counters move the status, processes, QA),
// src/components/shell/mode.ts (who sets which status).
export default tutorial({
  slug: "statuses-explained",
  category: "start",
  title: "Statuses explained",
  summary:
    "What every part status means, in the order a part goes through them: made parts from Not Started to In Stock, bought (COTS) parts from Released to the shelf.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "status",
    "statuses",
    "what does it mean",
    "colours",
    "colors",
    "status colors",
    "not started",
    "released",
    "gcoded",
    "in process",
    "post processing",
    "ready for qa",
    "qa",
    "in stock",
    "reproduction",
    "secondary production",
    "spare production",
    "in spare stock",
    "in factory",
    "in order list",
    "to order",
    "seen",
    "in route",
    "arrived",
    "sliced",
    "printing",
    "cutting",
    "done",
    "progress",
    "lifecycle",
  ],
  intro: `Every part on the BOM has one **status**: a coloured label saying where it is right now. The same colours are used everywhere: cards, tables, the Kanban, the robot's progress bars.

There are two kinds of parts, each with its own statuses: parts the team **makes** (in-house) and parts the team **buys** (COTS, "commercial off the shelf": bearings, motors, screws…).`,
  steps: [
    {
      title: "A made part, start to finish",
      body: `1. **Not Started**: the CAD Team is still designing it.
2. **Released**: the design is final and the part can be made. Someone on a team releases it with **Release** on the system page (a checklist comes first).
3. **Gcoded**: its machine file (G-code) is uploaded and ready.
4. **In Process 1**: someone is making it on its first machine.
5. **Post Processing**: made, but still needs finishing (deburring, tapping, painting…).
6. **Ready QA**: done; waits for a CAD member to check it.
7. **In Stock**: checked and ready to go on the robot.

**Ready QA** and **In Stock** both count as *done* in the robot's % complete.`,
      video: "statuses-explained/1",
      shot: "PC. A system page in Kanban view: pan slowly from the Not Started column to In Stock, pausing on each column header with a caption naming it.",
    },
    {
      title: "Parts made on more than one machine",
      body: `Some parts go to a second machine (cut on the laser, then bent, then countersunk). After Process 1 the part moves to:

- **Released P2** (P3, P4…): ready for its next machine;
- **In Process 2** (3, 4…): being worked on there.

The Kanban and filters group them as **Released P2+** and **In Process 2+**. A process can need QA before it starts: then the part stops at **Ready QA** in between.`,
      video: "statuses-explained/2",
      shot: "PC. Open a part window of a part with Laser then Bending: point at its processes, then at its status reading Released P2.",
    },
    {
      title: "When a part has to be made again",
      body: `- **Reproduction** (red): the part came out wrong or broke and must be made again.
- **Secondary Production** (orange): the part needs more work or a changed version.
- **In Robot** (purple): every copy of the part is built into the robot. It can only go back to **In Stock** (taken out) or to **Reproduction**.

Both teams must write why when they pick Reproduction or Secondary Production, so the shop knows what to fix.`,
      video: "statuses-explained/3",
      shot: "PC. As a CAD member, open a part's status menu, pick Reproduction; the window asks why; type “Hole too small”, press Confirm; the card turns red.",
    },
    {
      title: "The counters move the status for you",
      body: `You rarely pick In Process or Ready QA by hand. When the Build Team counts parts made (the **+** on a card), the status follows the count: the first one made puts the part **In Process**; when all of them are made it moves on to its next process or to **Ready QA** (the card asks **Move to QA?** first; **No** keeps it where it is for now).

Machines also rename the status to what's really happening: **Cutting** on the laser, **Machining** on the CNC, **Bending**, **Countersinking**, **Printing** (and **Sliced** instead of Gcoded) on a 3D printer.`,
      video: "statuses-explained/4",
      shot: "Phone. On Shop Fab, a Released card with quantity 4: tap + once (status becomes Cutting / In Process 1), then + three more times; the card asks Move to QA?, tap Yes (it moves on to Ready QA).",
      phone: true,
    },
    {
      title: "Factory and 3D printed parts",
      body: `Parts sent to a partner factory use a short list: **Not Started → Released → In Factory → Ready QA → In Stock**.

Parts on the team's 3D printers use **Not Started → Released → Sliced → Printing → Ready QA → In Stock**, plus **Reproduction** for a failed print.`,
      video: "statuses-explained/5",
      shot: "PC. Open Factory Fab, show a part card In Factory; then open 3D Printing and show a card Printing.",
    },
    {
      title: "A bought (COTS) part",
      body: `1. **Not Started**: not needed yet.
2. **Released**: the team says it's needed; it shows on **Orders → Released**.
3. **In Order List**: on the Order List, waiting to be bought (the Order List calls it **To order**).
4. **Seen**: whoever orders has seen it on the list, but it isn't ordered yet.
5. **In Route**: ordered and on its way. (Its menu also has **↩ Send back**, for a wrong or broken part.)
6. **Arrived**: it's in the shop.
7. **In Stock**: on the shelf, ready for the robot.`,
      video: "statuses-explained/6",
      shot: "Phone. On Orders → Order List, open a card's big status button to show To order, Seen, In Route, In Stock; close it without changing anything.",
      phone: true,
    },
  ],
  tips: [
    "Who may pick which status: the Build Team sets **Released**, **In Process**, **Post Processing** and **Ready QA**, and sends parts to Reproduction or Secondary Production with a reason; the CAD Team releases parts, sends them to Reproduction or Secondary Production, and approves Ready QA to In Stock; both move a bought part along the Order List; admins in Edit set anything. A made part, a factory part or a print gets In Stock only from its QA, unless an admin sets it. See [Your team and mode](/tutorials/start/modes-and-teams).",
    "Filter any part list by status from the filter boxes at the top of the page to see, for example, only what's In Process.",
  ],
  troubleshoot: [
    {
      problem: "I picked a status but the part shows another one",
      fix: "The done counters win: a part with some made is In Process whatever was picked. Fix the count on the part (or its batch) instead.",
    },
    {
      problem: "“The Build Team can set Released, In Process, Post Processing or Ready QA, or send a part to Reproduction or Secondary Production.”",
      fix: "That status belongs to the CAD Team or an admin. Ask them, or count the parts made and let the status move by itself.",
    },
  ],
  related: ["modes-and-teams", "app-tour"],
});
