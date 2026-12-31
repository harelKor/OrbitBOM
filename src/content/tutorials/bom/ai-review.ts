import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/review/page.tsx (AI review, Type check),
// src/components/review/ReviewView.tsx (Suggest setup, system boxes, batches, BulkButtons, ReviewCard,
// DismissButton, InventorySection), src/app/(app)/robots/[robotId]/review/actions.ts (review cap),
// src/components/bom/BomView.tsx (To review chip, Suggest mode), SuggestBar.tsx,
// src/components/bom/PartDetails.tsx (useSuggest: Approve / Reject in the part window),
// src/components/shell/LeftNav.tsx, Shortcuts.tsx (Shift R).
export default tutorial({
  slug: "ai-review",
  category: "bom",
  title: "Approve automatic changes in AI review",
  summary:
    "When Suggest setup, auto-link or a member's Claude sets up parts for you, the changes wait on AI review. Check each one, then Approve to keep it or Reject to put the old values back.",
  who: ["cad", "admin"],
  minutes: 4,
  keywords: [
    "ai review",
    "to review",
    "review",
    "approve",
    "reject",
    "approve all",
    "reject all",
    "suggest",
    "suggest setup",
    "auto setup",
    "automatic",
    "auto-link",
    "claude changes",
    "ai changes",
    "suggestions",
    "type check",
    "set up parts automatically",
  ],
  open: { href: "/robots/{robot}/review", label: "Open AI review" },
  help: ["/robots/*/review"],
  intro: `Setting up a hundred parts by hand is slow, so OrbitParts can do a first pass: **Suggest setup** guesses each part's material and machines (from Onshape's material, the 3D model's size, and what the team usually does), **auto-link** finds the shelf item for bought parts, and members' Claude can set parts up too. None of that is final until a person checks it on **AI review**.

> Approving and rejecting is for the CAD Team and admins. Everyone else can look.`,
  steps: [
    {
      title: "Open AI review",
      body: `In the left panel, press **AI review** (or \`Shift R\`). The top line says how many parts wait for their designer, and how many inventory changes.

Parts are grouped in a big box per **system**, and inside it by **run**: each Suggest setup, auto-link or Claude session is its own group, newest first. The system boxes start folded: tap a title to open it.`,
      video: "ai-review/1",
      shot: "PC as CAD. Left panel: click AI review; point at the count line, fold and unfold one system box, point at a run's title (Suggest setup, Claude).",
    },
    {
      title: "Read a card",
      body: `Each card shows the part, who set it (Suggest setup, Auto-link, or the member's Claude by name), and every field it changed as **old → new**: material, Process 1, type, the inventory link. A link marked **· on Approve** is made only when you approve. The grey line under it says why.

Tap the card to open the part window and check the part in 3D before deciding.`,
      video: "ai-review/2",
      shot: "PC. AI review: hover one card's old → new rows and its reason line, then click the card so the part window opens with the change; close it.",
    },
    {
      title: "Approve or Reject",
      body: `- **Approve** keeps the change.
- **Reject** puts the old values back.
- The card's **✕** only takes it off AI review, leaving the part as it is now.

To decide many at once, each run and each system box has **Approve all** and **Reject all** (Reject always asks first; Approve asks when there are more than 20). Filter a run by **material** or **machine** first and the buttons say **Approve shown** / **Reject shown**.`,
      video: "ai-review/3",
      shot: "PC as CAD. AI review: click Approve on one card (it disappears), Reject on another; in a run pick 'Laser' in the machine filter, click Approve shown N.",
    },
    {
      title: "Run Suggest setup",
      body: `Press **Suggest setup** at the top and pick **All systems** or one system. It looks at every part with no material or processes and suggests a setup; the results land here as a new run.

On a system page, **What's left** → **Set up** shows alike parts together with their suggestion filled in, and one **OK** answers for all of them. For fresh suggestions there, open the **⋯** menu, press **Suggest**, pick any parts (or **Select undefined**), and press **Suggest setup for N parts**. In a part window, **Suggest** does it for that one part.`,
      video: "ai-review/4",
      shot: "PC as CAD. AI review: click Suggest setup, pick Intake; the notice says how many parts got suggestions and a new run appears. Then on the Intake system page click Suggest, Select undefined, Suggest setup for N parts.",
    },
    {
      title: "Review on the system page",
      body: `On a system page, the **To review** chip in the bar shows only that system's parts with a suggestion waiting. Their cards show **✓** (Approve) and **✕** (Reject); their part windows show the change as old → new with **Approve** and **Reject**, so you can decide while looking at the BOM.`,
      video: "ai-review/5",
      shot: "PC as CAD. System page: click the To review chip (list narrows), open one card's part window showing old → new rows, click Approve.",
    },
  ],
  tips: [
    "A **Type check** box at the top lists parts marked COTS that look like they're really made. It's only a warning: fix the part's type in its window.",
    "Changes a member's Claude made to inventory items and new categories wait in an **Inventory** box here too, with the same Approve and Reject.",
    "Every change a Claude made is also listed, with Revert, on **AI logs**.",
  ],
  troubleshoot: [
    {
      problem: "“Every part already has a material and processes.”",
      fix: "Suggest setup only fills parts that aren't set up. To get fresh suggestions for set-up parts, use **Suggest** in the system page's **⋯** menu and pick them.",
    },
    {
      problem: "“… parts have no Onshape material or 3D measurement: press Update 3D model on the robot page, then Suggest again.”",
      fix: "Suggest needs the robot's 3D model to measure parts. A CAD member presses **Update 3D model** on the robot dashboard, then tries again.",
    },
    {
      problem: "There are no Approve or Reject buttons",
      fix: "Deciding is for the CAD Team and admins; other members see the page read-only.",
    },
  ],
  related: ["materials", "part-window", "system-bom"],
});
