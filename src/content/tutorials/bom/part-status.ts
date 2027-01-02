import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/fields.tsx (StatusField, ConfirmReleaseDialog, StatusNoteDialog),
// PartCard.tsx (DoneCounter), MoveToQa.tsx, ReleaseBar.tsx, ReleaseChecklist.tsx, config/checklists.ts,
// src/components/shell/mode.ts (pickableStatuses, statusDenied, BUILD_STATUSES, NOTE_STATUSES),
// src/lib/status.ts (computeStatus), src/lib/parts/fabSetup.ts, cotsLink.ts, src/config/statuses.ts,
// src/components/qa/CardQa.tsx, QaBox.tsx, src/components/fab/PostProcessBox.tsx.
export default tutorial({
  slug: "part-status",
  category: "bom",
  title: "Change a part's status and count parts done",
  summary:
    "Move a part through the shop: release it, count pieces with − / +, send it to QA, and get it checked into In Stock. What each team may pick, and why a status sometimes moves by itself.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "status",
    "change status",
    "set status",
    "statuses explained",
    "released",
    "release",
    "release parts",
    "release checklist",
    "in process",
    "post processing",
    "ready for qa",
    "qa",
    "in stock",
    "reproduction",
    "secondary production",
    "remake",
    "check off",
    "approve qa",
  ],
  intro: `A part's **status** says where it is: *Not Started* → **Released** (ready to make) → **In Process 1** → (more processes, **Post Processing**) → **Ready QA** → **In Stock**. A bought (COTS) part goes *Released* → the Order List → *Arrived* → *In Stock*.

You can pick a status, but most of the time it **moves by itself** as pieces are counted. Each team sees only the statuses it may set:

- **Build Team**: Released, In Process 1, Released P2 / In Process 2 (and later processes), Post Processing, Ready QA, and Reproduction and Secondary Production (with a reason).
- **CAD Team**: Released (with the checklist), Reproduction and Secondary Production (with a reason), and the QA check.
- **Admins** in Edit mode: any status.`,
  steps: [
    {
      title: "Release parts so the shop can make them",
      body: `On a system page press **Release**, tap the parts that are ready, and press **Release** in the bar at the bottom. A checklist opens. Its top part fills in by itself: machine and material, drawings, inventory items. Under it is the system's own list (fits, distances and ratios, the whole robot, approvals): tick every line, the marked ones with a mentor or CAD lead, and press **Confirm Release**. The ticks stay for that BOM version with who made them, so the next release of the same version is already ticked.

Released parts appear on [Shop Fab](/tutorials/fab/shop-fab-batches) (or 3D Printing, Factory Fab, the Order list). Parts already released, parts with no machine or material, lathe parts with no drawing, and bought parts with no inventory item are left out, and the bar says why.`,
      video: "part-status/1",
      shot: "PC as CAD. System page: click Release, tap three Not Started cards, press Release in the bottom bar; in the checklist tick the lines left, press Confirm Release; the cards turn Released.",
    },
    {
      title: "Pick a status from the pill",
      body: `Tap the coloured **status pill** on a card (or in the part window) and pick from the list. Only your team's statuses are offered.

Releasing one part from its pill opens the same checklist (CAD Team) or asks **Confirm Release** (admins), because Shop Fab keeps the version the part is on at that moment.`,
      video: "part-status/2",
      shot: "Phone as Build. System page: tap a Released card's status pill, pick Cutting (In Process 1 at the laser); the pill and the card's tint change.",
      phone: true,
    },
    {
      title: "Count pieces with − and +",
      body: `Once a part is released, its card shows **− 2/4 +**: pieces done at the machine it's at now, out of the quantity. Press **+** for each piece you finish, **−** to take one back. Two phones counting the same part both count.

The status follows: the first piece moves the part to *In Process*; when every piece of the last process is done it is ready for QA. Taking every piece back puts it back to *Released*.`,
      video: "part-status/3",
      shot: "Phone as Build. A Released card with quantity 4: tap + twice (2/4, status In Process 1), tap − once (1/4).",
      phone: true,
    },
    {
      title: "Move to QA?",
      body: `The **+** that finishes the last piece before QA asks **Move to QA?** on the card.

- **Yes**: the part goes to **Ready QA**.
- **No**: the count is kept, but the part stays at its machine (to finish something first). The card then shows **Move to QA** so you can send it later.

On Shop Fab, a part with more processes shows **QA before P2** when the next process has to wait for a QA check.`,
      video: "part-status/4",
      shot: "Phone as Build. A card at 3/4: tap + (4/4), the Move to QA? question shows, tap No; the card shows Move to QA; tap it; the part turns Ready QA.",
      phone: true,
    },
    {
      title: "QA: check the parts off (CAD Team)",
      body: `Parts in **Ready QA** come first on their system page, each with a **QA** button, and collect in the dashboard's **Ready QA** box, where they have a big **check mark**. A CAD member taps either one to open the part's **QA** window: its drawing with the checklist under it on a phone, beside it on a computer. What to check is bold and coloured on the drawing. Tap a line to light up its place there, or tap the drawing to find the line. Give every line **Pass** or **Fail**, in any order.

- **Everything passed:** press **Approve**. The part goes to **In Stock**, or on to its next process, and from the dashboard's box the next part of that system waiting for QA opens by itself (**Undo**, or the check again, takes it back).
- **A line failed:** pick **Reproduction** (make it again) or **Secondary-P** (Secondary Production: change it, then release again). A window opens with the failed lines already in the note: add what's wrong, say **How many failed?** and press **Confirm**. Only the failed ones are made again; the good ones stay counted. Secondary-P is for all of them. A bought part has **Order again** instead.
- **Something else is wrong:** press **Fail** and write what.

The shop and the order card see why. The lines come from **Settings → QA checklists** (each type of part has its own), the drawing (thickness, every tolerance and fit, and anything marked **QA** in the drawing editor) and **This part's own lines** at the end of the list. Lines marked **Claude** were suggested for this part; tap one to read why. Approving the part confirms them, and **Put back** returns a line Claude took off.

Parts in **Post Processing** wait in the dashboard's **Post Process** box, where anyone on a team counts them off.`,
      video: "part-status/5",
      shot: "PC as CAD. System page with Ready QA parts first: click QA on one card, pass every line and approve it (In Stock), click Undo, then QA it once more.",
    },
    {
      title: "Something's wrong: Reproduction or Secondary Production",
      body: `If a part came out wrong the Build Team or the CAD Team picks **Reproduction** (make it again) or **Secondary Production** (change it, then make it) from its pill. A window asks **why**; the answer is saved in the part's note, so the shop sees it. **Confirm** stays grey until you write a reason. **Take photo** or **Upload** adds a picture of it: a small picture button in the part's cloud opens it. On a batch's own status, one reason goes to every part still being made in it.

For the CAD Team, the same choice on a bought part puts it back on the Order list.`,
      video: "part-status/6",
      shot: `PC as Build. Tap an In Stock part's status pill, pick Reproduction, type "Bearing bore came out oversize", press Confirm; the pill turns red and the note shows the reason.`,
    },
  ],
  tips: [
    "Parts made on a team 3D printer or at a partner factory use their own statuses (Sliced, Printing, In Factory…). See [3D Printing](/tutorials/fab/print-parts) and [Factory Fab](/tutorials/fab/factory-fab).",
    "Many parts at once? An admin can set one status on all of them with [Bulk edit](/tutorials/bom/bulk-edit); the CAD Team can bulk-release.",
    "Wrong tap? Press **Undo** in the top bar (`Ctrl Z`).",
  ],
  troubleshoot: [
    {
      problem: "“A part needs a machine and a material before it can be released.”",
      fix: "Open the part window and set its **Material** and **Process 1**, then release it.",
    },
    {
      problem: "“A lathe part needs a drawing before it can be released.”",
      fix: "In the part window press **Make drawing**, or upload the drawing file. A part with steps can't be drawn by the app: draw it in Onshape and use **Find drawing**.",
    },
    {
      problem: "“COTS parts must be linked to an Inventory item before releasing to COTS.”",
      fix: "Link the bought part to its shelf item first, in the inventory box of its part window.",
    },
    {
      problem: "“The Build Team can set Released, In Process, Post Processing or Ready QA, or send a part to Reproduction or Secondary Production.”",
      fix: "Other statuses (In Stock, Not Started) belong to the CAD Team's QA and to admins. Ask them.",
    },
    {
      problem: "“The CAD Team releases parts with Release, or sends them to Reproduction or Secondary Production.”",
      fix: "In-process statuses are the Build Team's. CAD members release, approve QA, or send parts back with a reason.",
    },
    {
      problem: "“Ask an admin to put you on a team (Build or CAD) to make changes.”",
      fix: "You're read-only until you're on a team. Ask an admin to put you on one in **Members**.",
    },
    {
      problem: "The − / + is gone from a card",
      fix: "Its next process waits for a QA check (on Shop Fab the card says **QA before P…**). Once CAD approves the QA, counting goes on.",
    },
  ],
  related: ["count-parts-made", "statuses-explained", "part-window", "bulk-edit", "shop-fab-batches", "robot-dashboard"],
});
