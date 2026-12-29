import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/fab/BatchLayoutDialog.tsx (Gap, Margin, Sheet: Best from the shelf /
// pieces / Custom width…, Re-nest, Nested size, Advisor, drag / arrows / R / Turn 90°, double-click
// 3D face preview with Flip / Automatic, Not in the layout, Layout DXF for laser), OnshapeLayoutButton.tsx
// (Onshape Layout → Update Onshape Layout, Open Layout, Export STEP), BatchCard.tsx (Auto Layout
// button on an open batch, download menu's Layout), src/lib/fab/layout.ts (DEFAULT_GAP 8,
// DEFAULT_MARGIN 10), src/lib/fab/batchLayout.ts (missing reasons).
export default tutorial({
  slug: "auto-layout",
  category: "fab",
  title: "Lay out a batch on a sheet (Auto Layout)",
  summary:
    "See a batch's parts laid flat and nested on the smallest plate on the shelf that fits them. Move or turn them, then get the whole sheet as one DXF, or as an assembly in Onshape.",
  who: ["build"],
  minutes: 4,
  keywords: [
    "auto layout",
    "layout",
    "nest",
    "nesting",
    "sheet",
    "plate",
    "which plate",
    "plate to cut from",
    "stock plate",
    "recommended stock",
    "gap",
    "margin",
    "rotate part",
    "turn part",
    "flip part",
    "zoom",
    "remove from batch",
    "doesn't fit",
    "layout dxf",
    "onshape layout",
    "layout step",
    "export step",
    "fit on sheet",
  ],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["window:auto-layout"],
  intro: `**Auto Layout** takes a batch's parts, lays each one flat (pockets up; sheet metal as its flat pattern), and packs every copy onto one sheet. It also tells you which plate on the shelf to grab. It uses the 3D shapes already saved, so it costs no Onshape calls (except reading a sheet metal part's flat pattern the first time), and whatever you change is saved on the batch.`,
  steps: [
    {
      title: "Open Auto Layout from the batch",
      body: `On Shop Fab, tap a batch to open it and press **Auto Layout** (or pick **Layout** in its download menu). The window shows *Laying the parts flat…* for a moment, then the sheet.`,
      video: "auto-layout/1",
      shot: "PC. Shop Fab: open a laser batch of 4 plates, press Auto Layout; the window opens with the parts nested on a sheet.",
    },
    {
      title: "Check the recommended plate",
      body: `The box above the sheet says **Recommended stock on shelf**, for example *500×450mm (½ sheet) — 3 available*. The map icon beside it shows where that stock is in the shop.

If it says **No single piece on the shelf fits all the parts**, it tells you how many sheets the batch splits over, or that a part is bigger than the biggest piece. The button at the right of that line names the part to take out, for example **Remove 1690-27-411-02A so the rest fits**: one press takes it out of the batch and nests the rest again.`,
      video: "auto-layout/2",
      shot: "PC. In Auto Layout, point at the Recommended stock on shelf line, then click its map icon; the shop map flies to the shelf.",
    },
    {
      title: "Set the gap, margin and sheet",
      body: `- **Gap**: space between the parts' real edges, in mm (8 at first).
- **Margin**: space around the sheet's edge (10 at first).
- **Sheet**: **Best from the shelf**, one of the plate sizes in stock, or **Custom width…** to type your own.

Each change nests the parts again, by their real outline: a part can sit in another's corner. A layout saved before keeps its places until you press **Re-nest**. **Nested size** on the right shows how much of the sheet the parts take.`,
      video: "auto-layout/3",
      shot: "PC. In Auto Layout change Gap from 8 to 5, then pick Custom width… and type 600; the parts re-nest and Nested size changes.",
    },
    {
      title: "Move and turn parts by hand",
      body: `Drag a part to move it. With a part picked, \`←\` / \`→\` turn it 5° (hold \`Shift\` for 1°) and \`R\` (or **Turn 90°**) turns it a quarter. Parts too close together or off the sheet turn red; the line under the sheet counts them.

The wheel (or a two-finger pinch) zooms in; then drag the empty sheet to move around. **Reset** in the corner fits the whole sheet again.

Right-click a part (hold it on a phone) for **Open part window**, **Flip** and **Remove from batch**.

**Re-nest** throws away your moves and packs the parts again.`,
      video: "auto-layout/4",
      shot: "PC. In Auto Layout drag one part to an empty corner, press R, then → twice; drag it onto another part to show red, then press Re-nest.",
    },
    {
      title: "Pick the face a part lies on",
      body: `Double-click (or double-tap) a part to see it in 3D. The **green** face is the one lying on the sheet. Click another flat face to lay it on that one, or press **Flip**. **Automatic** goes back to the app's choice. Every copy of that part follows, in the layout, the DXF and the Onshape assembly.`,
      video: "auto-layout/5",
      shot: "PC. Double-click a part in the layout; the 3D window opens with the green face; press Flip, close it; the part's outline on the sheet changes.",
    },
    {
      title: "Get the sheet as one DXF (laser)",
      body: `On a laser batch, press **Layout DXF** at the bottom of the window: one DXF file with every copy where you placed it, ready for the laser's software.`,
      video: "auto-layout/6",
      shot: "PC. In Auto Layout of a laser batch press Layout DXF; the file downloads.",
    },
    {
      title: "Or make it an assembly in Onshape",
      body: `Press **Create layout in Onshape**: it makes a *Batch* assembly in Onshape, every part flat where you placed it. Onshape can take a minute or two; you can close the window meanwhile. Use it when a machine's CAM works from Onshape or a STEP of the whole plate.

After that, the window shows **Open Layout** (the assembly) and **Export STEP** (the whole layout as one STEP file). The batch's download menu has the STEP too. Changed the layout since? **Update layout in Onshape** appears; press it.`,
      video: "auto-layout/7",
      shot: "PC. In Auto Layout of a CNC batch press Create layout in Onshape; wait until Open Layout and Export STEP light up; press Open Layout (stop recording before Onshape loads).",
    },
  ],
  tips: [
    "Bent parts lay flat only when they're **Sheet Metal** in Onshape; otherwise they're tagged **not flat** and lie on their biggest face.",
    "The layout is saved on the batch: close the window and open it again, and your moves are still there.",
    "Hold or hover over **Create layout in Onshape** or **Export STEP** to see how many Onshape calls it uses. Auto Layout itself uses none, except a sheet metal part's flat pattern the first time it's read.",
  ],
  troubleshoot: [
    {
      problem: "“No part in this batch has a saved 3D shape yet”",
      fix: "Open one part's 3D preview (its part window) once, then reopen Auto Layout. The **Not in the layout** list under the sheet says why each missing part is left out.",
    },
    {
      problem: "“Sheet metal: its flat pattern isn't saved yet”",
      fix: "Open Auto Layout again: the flat pattern is read from Onshape once and kept. If it still says so, connect Onshape on your **Profile**, or ask an admin to turn on **Let members without Onshape use mine** on theirs.",
    },
    {
      problem: "“No inventory item is linked for … so there's no stock plate to suggest”",
      fix: "The parts' material isn't linked to an inventory item. Pick the material again in a part window from the Raw Stock list, or ask whoever runs Inventory to add it.",
    },
    {
      problem: "There's no Layout DXF button",
      fix: "Layout DXF is for laser batches. For other machines use **Create layout in Onshape** and **Export STEP**, or each part's files from the batch's download menu.",
    },
  ],
  related: ["shop-fab-batches"],
});
