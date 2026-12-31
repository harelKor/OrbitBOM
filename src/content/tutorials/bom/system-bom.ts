import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/systems/[systemId]/page.tsx (header, ReviewChip, 3D View,
// Recent actions), src/components/bom/BomView.tsx (Type dropdown, To review chip, Status select,
// view picker, mode buttons), FilterPills.tsx, GroupCards.tsx, filter.ts (matchesTopBar),
// src/lib/parts/bomGroups.ts (groups, matchesType), PartCard.tsx, PartListRow.tsx, TableView.tsx,
// KanbanView.tsx.
export default tutorial({
  slug: "system-bom",
  category: "bom",
  title: "Find parts on a system's BOM page",
  summary:
    "A system's page lists every part from its Onshape assembly. Search it, tap a group card (Bearings, Screws, 6 mm Aluminum…), filter by process or status, and switch between Cards, List, Table and Kanban.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "bom",
    "bill of materials",
    "system page",
    "parts list",
    "list of parts",
    "find a part",
    "search parts",
    "filter",
    "cots",
    "in-house",
    "in factory",
    "process filter",
    "status filter",
    "group cards",
    "bearings",
    "screws",
    "gears",
    "belts",
    "3d prints",
    "tubes",
    "shafts",
    "sheet",
    "not set up",
    "cards",
    "list view",
    "table view",
    "kanban",
    "drag card to status",
    "system",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot, then a system" },
  help: ["/robots/*/systems/*"],
  intro: `A **system** (Intake, Drivetrain…) is one Onshape assembly. Its **BOM page** (bill of materials) holds one card per part: its picture, name, quantity, status, material and machines. Everything you need to find a part is in the bar at the top of the list, which stays put while you scroll.`,
  steps: [
    {
      title: "Open a system",
      body: `In the **Projects** panel, tap a system under the robot. Its page opens.

At the top: the system's name, how many parts are done with a coloured bar by status, **Open in Onshape ↗**, and, for systems linked to Onshape, **Versions**, the CAD chip (open comments on this system's CAD page), and for CAD members **Update System**.`,
      video: "system-bom/1",
      shot: "PC. Projects panel: click the Intake tile under Demo Bot; the system page opens. Hover the progress bar, then the Versions button and the CAD chip.",
    },
    {
      title: "Search with the top bar",
      body: `Type in the **search box in the top bar**: the list keeps only the parts that match every word you type, in any order. It looks at the part's name, its part number, its material and its machines, so *alu 6*, *1690-26-421* or *laser* all work. Hebrew shop words work too.

Clear the box to see every part again.`,
      video: "system-bom/2",
      shot: `Phone. A system page: tap the top bar search, type "bearing"; the cards narrow down; clear the search.`,
      phone: true,
    },
    {
      title: "Filter by process or status",
      body: `In the bar above the parts:

- **Process** lists only the machines this system's parts use, and **COTS** for bought parts. **Clear** removes it. It stays set when you move to another system.
- **All statuses** shows only parts in one status.

The count above the parts says how many are shown, for example *12 of 85 parts*. For one kind of part or one material, tap its **group card** (next step).`,
      video: "system-bom/3",
      shot: "PC. System page bar: open Process and pick one; point at the '… of … parts' count; press Clear; pick Released in the status menu, then All statuses.",
    },
    {
      title: "Tap a group card",
      body: `Above the parts, **group cards** sort the system into kinds: **Bearings**, **Gears**, **Belts**, **Screws**, **COTS**, **3D prints**, **Shafts**, **Tubes**, **Box tubes**, one card per sheet (for example *6 mm Aluminum*) and **Not set up** for parts with no type or material yet. Each card shows a few part pictures, how many parts and how many pieces.

Tap a card to see only those parts; tap it again, or its **✕**, to see everything. A card with a chevron (lots of screws, many sheets) opens into smaller cards: by thread, or by thickness.

On a phone the cards are one row you swipe sideways.`,
      video: "system-bom/4",
      shot: "Phone. System page: swipe the group cards row, tap Bearings (list narrows), tap its ✕, tap Screws so it opens into threads, tap M5, then the back chevron.",
      phone: true,
    },
    {
      title: "Pick a view: Cards, List, Table or Kanban",
      body: `The menu at the right end of the bar switches the view:

- **Cards**: a big picture per part. Best on a phone.
- **List**: one compact row per part.
- **Table** (CAD Team and admins): a spreadsheet with Type, Qty, Material, Process 1, Then, Status, Files, Notes and who edited it last.
- **Kanban** (CAD Team and admins): one column per status; drag a card to another column to change its status (the CAD Team can only drag to Released).

Your browser remembers Cards or List.`,
      video: "system-bom/5",
      shot: "PC as CAD. System page: open the view menu at the bar's right end, pick List, then Table (scroll it sideways), then Kanban and drag one Not Started card to Released; back to Cards.",
    },
    {
      title: "Read and use a part card",
      body: `A card shows the part's picture with its quantity and type tag (**COTS**, **IN FACTORY**, or **UNDEFINED** before anyone set it; a part the team makes has none), its name, its **status** pill, its **material** and its machines in order (the one it's at now is highlighted).

- Tap the status, material or a machine to change it (if your team may).
- Released parts show **− n/N +**: how many are done at the machine they're at.
- Tap anywhere else on the card to open the [part window](/tutorials/bom/part-window).

The **3D View** above the list shows only this system; right-click a part there (long-press on a phone) and pick **Open part** to open its window.`,
      video: "system-bom/6",
      shot: "PC. System page in Cards: point at the type tag, status pill, material and machine pills of one card, then click the card's picture so the part window opens; close it; right-click a part in the 3D View and pick Open part.",
    },
    {
      title: "Set the BOM up with What's left (CAD Team)",
      body: `Above the parts, **What's left** counts the jobs this system still needs, in the order you do them: **Set up**, **Name**, **Draw**, **Release**. The filled button is the next one. A press opens that job with exactly those parts; a finished job gets a tick, and when all of them are done the line is gone.

**Set up** opens a window where alike parts share one row, for example five hex shafts of one size. The app's suggestion is filled in: change the type, material or machine if it's wrong, then **OK** sets up every part in the row. Open a row to see its parts, and **Take out** one that is different.

After an Update BOM, a small line says what that version left to do. The same counts are on the robot dashboard, one row per system.`,
    },
  ],
  tips: [
    "Parts with a red **Name collision** tag share a part number with a different shape. Tap it to see them side by side and **Dismiss** the one that isn't used (admins and the CAD Team): it's dimmed at the end of the page, counts nowhere, and **Use again** brings it back. If they are really one part, **Merge** shows them as one card. Or rename one in Onshape. An amber **Type?** tag means a part marked COTS looks like it's really made.",
    "A link to a part (`#part-…` at the end of the address) scrolls to its card and outlines it.",
    "**Recent actions** beside the 3D View lists the latest changes to this system: the arrow in its title switches between To Fab changes and every change.",
  ],
  troubleshoot: [
    {
      problem: "“No parts yet. The CAD Team clicks Update System to pull this system's parts from Onshape.”",
      fix: "The system is linked but was never synced. Ask the CAD Team, or see [Link and sync a system from Onshape](/tutorials/onshape/sync-system).",
    },
    {
      problem: "A part I know is there doesn't show",
      fix: "Check the bar: a **Process** or status filter, a picked group card, or words in the top bar search may be hiding it. The count says *N of M parts* while something filters.",
    },
    {
      problem: "I don't see Table or Kanban",
      fix: "Those two views are for the CAD Team and admins. Everyone has Cards and List.",
    },
  ],
  related: ["part-window", "part-status", "bulk-edit", "bom-versions"],
});
