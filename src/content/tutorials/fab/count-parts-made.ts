import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/PartCard.tsx (fabCounter − / +, FabFooter made/amount, post − / +
// and check), src/lib/fab.ts (fabCounts, countAt, FINISHED_STATUS), src/components/bom/MoveToQa.tsx
// (Move to QA? Yes / No, Move to QA), src/components/fab/FabView.tsx (Post Processing box, checkPost,
// countPost), PostProcessBox.tsx (dashboard Post Process box), src/lib/status.ts (stageOf),
// src/components/shell/mode.ts (BUILD_STATUSES).
export default tutorial({
  slug: "count-parts-made",
  category: "fab",
  title: "Count parts as you make them",
  summary:
    "Tap + on a Shop Fab card each time a piece comes off the machine. The count moves the part's status by itself: In Process while you work, then Ready QA (or post processing) when all are made.",
  who: ["build"],
  minutes: 3,
  keywords: [
    "count",
    "counter",
    "plus",
    "minus",
    "how many made",
    "pieces made",
    "one more",
    "done count",
    "mark done",
    "part status",
    "in process",
    "cutting",
    "machining",
    "move to qa",
    "ready for qa",
    "post processing",
    "post process",
    "to post process",
    "deburr",
    "tapping",
    "finish part",
  ],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["window:post-process"],
  intro: `Every part on Shop Fab shows how many are made of how many are needed, for example **3/8**. You never type a status by hand for this: the − / + buttons count pieces, and the count moves the part along.

> Counts are sent as "one more" or "one less", so two phones counting the same part both count.`,
  steps: [
    {
      title: "Tap + for each piece made",
      body: `On the part's card (on its own, or inside an open batch), tap **+** at the bottom right of the picture each time a piece is done. The number under the name goes up: **1/8**, **2/8**…

The first + moves the part to **In Process** (named after the machine: *Cutting* on the laser, *Machining* on the CNC). Tapped one too many? **−** at the bottom left takes the last one back.`,
      video: "count-parts-made/1",
      shot: "Phone. Shop Fab, open a batch, tap + on one part three times (0/4 → 3/4, status turns Cutting), then tap − once (2/4).",
      phone: true,
    },
    {
      title: "The last piece: Move to QA?",
      body: `When your + finishes the last piece the part needs, the card asks **Move to QA?**

- **Yes**: the part goes to **Ready QA**, where the CAD Team checks it. On Shop Fab it moves to **Finished**.
- **No**: the count is kept but the part stays where it is. A yellow **Move to QA** button stays on the card for later.

In Shop Fab's **Work**, the last piece or **All made** opens **Where do they go?** instead: pick QA or post processing first, and **Confirm** once they're in their drawer. **Move stage** on the card opens it again later.`,
      video: "count-parts-made/2",
      shot: "Phone. A part at 3/4: tap +, the card asks Move to QA?, tap Yes; the part turns Ready QA and the batch moves to Finished.",
      phone: true,
    },
    {
      title: "Parts that need post processing",
      body: `Some parts need work after the machine: deburring, tapping holes, sanding. Set those parts to **Post Processing** from their status (inside an open batch). They then also show in the glowing purple **Post Processing** box, left of the machines at the top of Shop Fab, in Work and in Plan.

There, **−** / **+** count the pieces finished (**2/8**). When all are done the part goes to **Ready QA**. For a part that's all done at once, tap its check mark instead: it's struck through and moves to Ready QA; tap again to undo.`,
      video: "count-parts-made/3",
      shot: "PC. Inside an open batch set one part to Post Processing; press the purple Post Processing box, tap + twice, then tap the check on another part (it's struck through).",
    },
    {
      title: "Or from the robot dashboard",
      body: `The robot dashboard has a **Post Process** box with how many parts wait. Tap it: a window lists every part in Post Processing, with the same − / + and check. **To Fab** at the bottom takes you to Shop Fab.`,
      video: "count-parts-made/4",
      shot: "Phone. Robot dashboard: tap the Post Process box, tap + on a part in the window, then tap To Fab.",
      phone: true,
    },
    {
      title: "Fix a status by hand when you must",
      body: `Inside an open batch, tap a part's status to pick another: **Released**, **In Process**, **Post Processing** or **Ready QA**. Use it to fix a mistake or send one part back while its batch moves on.

Dragging a part back to an earlier section starts its process over, so the app asks **Clear the pieces counted?** first. Picking an earlier status from the menu resets the count too, without asking.`,
      video: "count-parts-made/5",
      shot: "PC. Open a batch, tap one part's status pill, pick Post Processing; then drag another finished part back to In process and show the Clear the pieces counted? question, press Cancel.",
    },
  ],
  tips: [
    "The count on a part inside a batch is that part's own. The batch's status changes every part at once; the counters don't.",
    "A part set to a done status from the menu counts as fully made, so + does nothing and − takes one back.",
    "Need the part re-made? Pick **Reproduction** from its status and write why. Its batch moves back to **Batched**; to batch it on its own, press **Remove from batch** and it shows under **Released**.",
    "QA failed only some of the pieces? The part comes back with the good ones already counted, and a red cloud on its picture says how many to make again and why.",
    "QA failed a part and sent it to **Secondary Production** (change it, don't remake it)? It waits under **Released** too, with a red cloud on its picture saying why: the checker's note, the lines that failed and the size found. Tap the cloud to read all of it.",
  ],
  troubleshoot: [
    {
      problem: "There's no + on the card",
      fix: "Either you're read-only (ask an admin to put you on a team in **Members**), the part isn't at a machine yet (give it one in its part window), or its next process waits for QA: the card shows a yellow **QA before P2** tag until the CAD Team approves it. See [Parts with more than one process](/tutorials/fab/multi-process-parts).",
    },
    {
      problem: "I tapped No to Move to QA? by mistake",
      fix: "Tap the yellow **Move to QA** button that stayed on the card.",
    },
    {
      problem: "The count went back to 0",
      fix: "The part was moved back to an earlier section (Released / Batched), which starts the process over. Count again, or ask whoever moved it. **Undo** in the top bar can bring the old count back.",
    },
  ],
  related: ["shop-fab-batches", "multi-process-parts", "part-status"],
});
