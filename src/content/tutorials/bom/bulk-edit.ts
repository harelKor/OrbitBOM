import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/BomView.tsx (Bulk edit button: manage, or shape on a system page;
// long press; useBoxSelect; 3D selection events), BulkEditBar.tsx (FIELDS, Apply, Select all,
// Reset specs, Done), src/components/ui/useBoxSelect.ts, src/components/dashboard/RobotViewer.tsx and
// src/components/viewer/picking.ts (3D box select), src/components/shell/mode.ts (shape, classify).
export default tutorial({
  slug: "bulk-edit",
  category: "bom",
  title: "Change many parts at once: Bulk edit and box select",
  summary:
    "Pick a group of parts on a system page (tap them, draw a box around them, or box them in the 3D view) and set one type, material, process or status on all of them in one go.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: [
    "bulk edit",
    "bulk",
    "edit many",
    "many parts",
    "multiple parts",
    "several parts",
    "select parts",
    "select all",
    "box select",
    "drag select",
    "lasso",
    "select in 3d",
    "set material for all",
    "set status for all",
    "change all",
    "reset specs",
    "long press",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot, then a system" },
  help: ["window:bulk-edit"],
  intro: `**Bulk edit** sets the same value on many parts at once: all the 6 mm plates to the laser, every screw to COTS, a whole sub-assembly to Released.

> Bulk edit is on a system's page, for the CAD Team and admins.`,
  steps: [
    {
      title: "Turn on Bulk edit",
      body: `On a system page, right-click the parts (on a phone, tap **⋯** at the end of the bar above them) and pick **Bulk edit** (Cards, List or Table view). Right-clicking a part starts with that part picked. A bar opens at the bottom of the screen.

On a phone, **press and hold a part card** instead: Bulk edit starts with that part already picked.`,
      video: "bulk-edit/1",
      shot: "PC as CAD. System page in Cards: click Bulk edit; the bottom bar shows '0 selected'.",
    },
    {
      title: "Pick the parts",
      body: `Tap each card (or row) you want; tap again to drop it. The bar counts them.

To pick many at once, **draw a box**: with a mouse, drag from an empty spot across the cards; on a phone, hold still for a moment, then drag. Every card the box crosses is added. **Select all** picks every part shown, so filter first (Type, Material, a group card) to pick, say, all the bearings.`,
      video: "bulk-edit/2",
      shot: "PC. Bulk edit on: click two cards, then drag a box from empty space across a row of cards (they all turn picked); open Type → COTS and press Select all.",
    },
    {
      title: "Or pick them in the 3D view",
      body: `While Bulk edit is on, the system's **3D View** picks whole parts: click a part to add or remove it, and picked parts turn green. Drag a box from empty space: left to right takes the parts fully inside it, right to left every part it touches. On a phone, hold still, then drag.

It's the quickest way to pick *everything on the left side plate*.`,
      video: "bulk-edit/3",
      shot: "PC. Bulk edit on, system 3D View: click a part (turns green, its card is picked), then drag a box right to left over a group of parts; the bottom bar count jumps.",
    },
    {
      title: "Pick the field and the value, then Apply",
      body: `In the bar, choose what to change:

- **Type (COTS / In-House)**
- **Material**: searchable, the same list as a part's material.
- **Process 1**: a machine, **COTS (bought)**, or **— None —**.
- **+ Add process**: adds a machine after each part's last process (tick **QA before it** if needed), or **— Remove the added processes —**.
- **Status** (the CAD Team can set Released)

Pick the value and press **Apply**. The cards change at once.`,
      video: "bulk-edit/4",
      shot: "PC. Bulk edit with 6 plates picked: choose Material, search '6 mm', pick it, Apply; then choose Process 1, pick Laser, Apply; the cards show the new material and machine.",
    },
    {
      title: "Reset, or finish",
      body: `**Reset specs** puts the picked parts' type, status, material, machines, inventory link and counts back to blank (it asks first).

Press **Done** (or \`Esc\`) to leave Bulk edit.`,
      video: "bulk-edit/5",
      shot: "PC. Bulk edit bar: hover Reset specs, click Done; the bottom bar closes.",
    },
  ],
  tips: [
    "Merging duplicate rows uses the same picking: see [Add manual parts and merge rows](/tutorials/bom/manual-parts).",
    "Every Bulk edit is one entry in Recent actions: **Undo** in the top bar takes the whole change back.",
    "Box select works the same way in Shop Fab, Orders and Inventory select modes.",
  ],
  troubleshoot: [
    {
      problem: "There's no Bulk edit button",
      fix: "It's on a system's page (not the robot dashboard), for the CAD Team and admins, and not in the Kanban view.",
    },
    {
      problem: "Status didn't change on some parts",
      fix: "Released P2 / In Process 2 and later only apply to parts that have that process; others are left as they are. Check the part's processes in its window.",
    },
  ],
  related: ["system-bom", "part-status", "materials", "manual-parts"],
});
