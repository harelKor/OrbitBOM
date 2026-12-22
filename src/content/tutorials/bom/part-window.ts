import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/PartDetails.tsx (title bar, 3D / Thumbnail / Locate in robot, NotesBox,
// rows, MadeRows / CotsRows, InventoryLink, useSuggest, MoreMenu, Delete part), fields.tsx
// (NameField manage, TypeField classify, QuantityField / StatusField / MaterialField / MachineField /
// AddProcessField / QaNeededField work), PartDetailsHost.tsx, PartCard.tsx (DownloadMenu),
// src/components/versions/PartVersionsWindow.tsx, src/components/shell/mode.ts (RESET_SPECS).
export default tutorial({
  slug: "part-window",
  category: "bom",
  title: "The part window: everything about one part",
  summary:
    "Tap a part card to open its window: the part in 3D and where it sits in the robot, its note, every property (status, material, machines, counts), its inventory item, its versions, drawings and downloads.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "part window",
    "part details",
    "open part",
    "part info",
    "part properties",
    "note",
    "add a note",
    "locate in robot",
    "thumbnail",
    "cad files",
    "quantity",
    "process 1",
    "add process",
    "second process",
    "qa after",
    "inventory link",
    "link inventory item",
    "where to buy",
    "price",
    "part versions",
    "update fab version",
    "open in onshape",
    "reset part",
    "delete part",
  ],
  help: ["window:part"],
  intro: `Every part has a window with everything about it. Open it by tapping a part card anywhere except its pills and buttons (in the List view, the row; in the Table, the part's name). In a 3D view, right-click the part (long-press on a phone) and pick **Open part**.

What you can change depends on your team: anyone on a team sets the status, quantity, material, machines and note; the CAD Team also sets the type and makes drawings; admins can rename parts.`,
  steps: [
    {
      title: "See the part in 3D, and where it sits",
      body: `The left side shows the part in 3D: right-drag to turn it on a PC (one finger on a phone). The expand button at its top left opens it big.

- **Locate in robot** shows the whole robot with this part lit up, so you can see where it goes. **Part only** goes back.
- **Thumbnail** shows its flat picture instead; **3D** goes back.
- The **download** button at the bottom right has the CAD files from Onshape (STEP, a DXF for plates and sheet metal), the drawing, and any attached files.`,
      video: "part-window/1",
      shot: "PC. Open a part window: drag the 3D part, click Locate in robot (the robot shows with the part lit), Part only, then open the download menu to show STEP / DXF; close it.",
    },
    {
      title: "Read and write the note",
      body: `Under the 3D sits the yellow **note**. Write anything whoever makes or orders the part should know: *drill to 8 mm after cutting*, *buy the long version*. It saves when you leave the box.

When the CAD Team sends a part to **Reproduction** or **Secondary Production**, the reason they typed is added to the note too.`,
      video: "part-window/2",
      shot: `Phone. Part window: tap the yellow note, type "Deburr both faces", tap outside; the note stays.`,
      phone: true,
    },
    {
      title: "Check and change its properties",
      body: `On the right, each row is one property; tap a value to change it.

- **Name** (admins) and **Type**: **COTS**, **In-House** or **Undefined** (CAD Team and admins).
- **Quantity** and **Status**: see [Change a part's status and count parts done](/tutorials/bom/part-status).
- **Material**: an inventory item. The box button beside it opens that item's stock. See [Give a part its material](/tutorials/bom/materials).
- **Process 1**, **Process 2**…: the machine for each step, with how many are done there (*3/4*). The step the part is at now says **Now**. **+ Add process** adds another step at the end; **QA after** asks for a QA check before the next step starts.

A bought part has **Where to buy**, **Price** and **Stock** instead of material and machines. **Last edited** says when and by whom.`,
      video: "part-window/3",
      shot: "PC as Build. Part window of a made part: open Material and pick 6 mm Aluminum, open Process 1 and pick Laser, click + Add process and pick Bending, tick QA after; point at Last edited.",
    },
    {
      title: "Link it to an inventory item",
      body: `Under the properties, the inventory box shows which shelf item this part is (for a bought part: the item to order and count). Search for an item, paste a product link, or add a new item from there.

Once linked, the part shows on that item's page under *Used in*, and the shelf's count covers the part.`,
      video: "part-window/4",
      shot: `PC. Part window of a COTS bearing: in the inventory box type "608", pick the 608 bearing item; the linked item shows.`,
    },
    {
      title: "The buttons in the title bar",
      body: `Next to the part's name:

- The **arrow** takes you to the part on its system page.
- **Versions** lists the BOM versions that changed this part, with before and after. Once the part is released, a **Fab: V…** tag beside the name shows which version Shop Fab makes (red when the BOM has changed since). While it's on Shop Fab, a red **Changed after release** box at the top of the window says what changed; **Update in Shop Fab** gives Shop Fab the newest version.
- **Onshape** opens the part in Onshape at the BOM's version.
- **View drawing** when the part has one, and for the CAD Team **Make drawing** (or **Open drawing**), **Find drawing** and **Add drawing file**.
- The **map** button, when the system has a drawer for parts in this status, flies the shop map to it.

On a phone the drawing buttons, Suggest and the map button are in the **⋮** menu.`,
      video: "part-window/5",
      shot: "PC as CAD. Part window title bar: hover the arrow, click Versions (the Part versions window shows before / after), close; point at the Fab tag and the Changed after release box; hover Onshape and View drawing.",
    },
    {
      title: "Start over or delete (CAD Team and admins)",
      body: `The round arrow at the end of the **Name** row resets the part: its type, status, material, machines, inventory link and counts all go back to blank. It asks first.

A **manual part** (added by hand, not from Onshape) has **Delete part** under the note for admins. It goes to Settings → Recently deleted for 30 days.`,
      video: "part-window/6",
      shot: "PC as admin. Part window: hover the reset arrow on the Name row, click it so the Reset question shows, press Cancel. Open a manual part and point at Delete part.",
    },
  ],
  tips: [
    "Changed something by mistake? Press **Undo** in the top bar, or `Ctrl Z`.",
    "A window can open another one on top (a part from a drawing, an inventory item). Closing the top one brings you back to the one under it.",
    "When a suggestion waits for review, the rows it changed show *old → new*, with **Approve** and **Reject** at the bottom. See [Approve automatic changes in AI review](/tutorials/bom/ai-review).",
  ],
  troubleshoot: [
    {
      problem: "Tapping a value does nothing",
      fix: "Your team can't change that field: names are for admins, the type for the CAD Team and admins. Read-only members (no team yet) can't change anything; pick a team on **Profile** or ask an admin.",
    },
    {
      problem: "“No thumbnail yet”",
      fix: "Pictures are drawn from the 3D model after a sync. They appear by themselves once a CAD member opens a page with the 3D view.",
    },
  ],
  related: ["part-status", "materials", "bom-versions", "system-bom"],
});
