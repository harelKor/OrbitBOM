import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/PartDetails.tsx (MadeRows: Process rows, Now, QA after, + Add
// process), src/components/bom/fields.tsx (MachineField: COTS as Process 1, "— Remove this process —";
// QaNeededField; AddProcessField), src/lib/status.ts (stageOf, releasedAfterQa, qaGate,
// statusAtProcess), src/lib/fab.ts (fabStage, fabCounts), src/components/bom/PartCard.tsx
// (FabProcesses chain, QaGateChip), src/lib/parts/apply.ts (back from QA leaves its batch),
// src/components/qa/QaBox.tsx, src/config/statuses.ts (Released P2+, In Process 2+).
export default tutorial({
  slug: "multi-process-parts",
  category: "fab",
  title: "Parts with more than one process",
  summary:
    "A part can go through several machines in order, for example laser first, then the CNC. Set the processes in the part window; Shop Fab counts each one in turn and can stop for QA in between.",
  who: ["build", "cad"],
  minutes: 3,
  keywords: [
    "process 2",
    "second process",
    "two machines",
    "add process",
    "multi process",
    "released p2",
    "in process 2",
    "qa after",
    "qa before",
    "next process",
    "laser then",
    "one after another",
    "countersink",
    "bending after",
    "cots process",
    "bought then machined",
  ],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  intro: `Many parts need more than one machine: a plate cut on the laser, then countersunk; a tube cut, then drilled on the CNC. Each machine is a **process**: **Process 1**, **Process 2**, and so on. A part's card on Shop Fab shows the whole chain, like **Laser → CNC**, with the one it's at now highlighted.`,
  steps: [
    {
      title: "Add the next process in the part window",
      body: `Open the part (tap its card) and look at the **Process 1** row: that's its first machine. Under the last process, tap **+ Add process** and pick the next machine. Repeat for a third.

To take one away, tap its machine and pick **— Remove this process —**. Anyone on a team can set processes.`,
      video: "multi-process-parts/1",
      shot: "PC. Open a laser part's window, scroll to Process 1 (Laser), tap + Add process, pick CNC; a Process 2 row appears. Close it; the card shows Laser → CNC.",
    },
    {
      title: "Ask for QA between processes, if needed",
      body: `On a process's row, tick **QA after** when the CAD Team must check the part before the next machine starts (for example, check the laser cut before spending CNC time on it).

Without the tick, the part goes straight from one machine to the next.`,
      video: "multi-process-parts/2",
      shot: "PC. In the part window, on the Process 1 row, tick QA after; hover it to show the tooltip.",
    },
    {
      title: "Count at the first machine",
      body: `On Shop Fab, the part is batched and counted at **Process 1** as usual: **+** counts pieces made on the laser. The highlighted machine in the chain is where + counts.

When all pieces are done there, the part moves on by itself: its status becomes **Released P2** and it stays in its batch under **In process**, now counting at the next machine.`,
      video: "multi-process-parts/3",
      shot: "Phone. A Laser → CNC part at 3/4 in a laser batch: tap +, it reads Released P2 and CNC is highlighted in the chain; tap + again, it reads In Process 2.",
      phone: true,
    },
    {
      title: "With QA after: wait for the CAD Team",
      body: `If **QA after** is ticked, the last piece at Process 1 asks **Move to QA?**; **Yes** sends the part to **Ready for QA** instead, and the card shows a yellow **QA before P2** tag and its **+** greys out. The CAD Team checks it from the dashboard's **Ready for QA** box.

Once they approve it, the part comes back under **Released**, out of its old batch, ready to be batched for the next machine with [＋ Fab](/tutorials/fab/shop-fab-batches).`,
      video: "multi-process-parts/4",
      shot: "PC. A part with QA after at 4/4 shows QA before P2 under In process; switch to the dashboard, approve it in Ready for QA; back on Shop Fab it's a loose Released card at CNC.",
    },
    {
      title: "Bought first, then made",
      body: `Process 1 can be **COTS**: the part is bought, for example a shaft ordered long and then cut and turned on the lathe. It goes through [Orders](/tutorials/orders/how-ordering-works) first; when it arrives it's checked at QA, then it shows on Shop Fab for its next process.`,
      video: "multi-process-parts/5",
      shot: "PC. Part window: set Process 1 to COTS, + Add process → LATHE; the card's chain reads COTS → LATHE.",
    },
  ],
  tips: [
    "The batch's status menu sets each part at the process it's at, so a CNC batch's **In Process** doesn't wipe the laser counts.",
    "In the part window each process row shows its own count (**3/4**) and the one it's at now says **Now**.",
  ],
  troubleshoot: [
    {
      problem: "The + is gone and the card says QA before P2",
      fix: "Process 2 waits for the CAD Team's QA. Ask them to approve it in **Ready for QA** on the robot dashboard; the + comes back after that.",
    },
    {
      problem: "The part didn't come back to Released after its first machine",
      fix: "Without **QA after**, it stays in its batch under **In process** and counts at the next machine there. Only a part approved at QA comes back as a loose Released card.",
    },
  ],
  related: ["count-parts-made", "shop-fab-batches"],
});
