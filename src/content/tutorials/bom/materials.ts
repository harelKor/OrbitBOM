import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/fields.tsx (MaterialField: inventory items, Raw Stock first, box button
// → useInventoryPopup), options.ts (materialOptions, pickMaterial), PartListRow.tsx ("+ Material"),
// FilterPills.tsx, PartDetails.tsx (Suggest, "Rounded to nearest"), BulkEditBar.tsx,
// src/lib/parts/bomGroups.ts (sheet group cards), CLAUDE.md "A BOM part's material is an inventory item".
export default tutorial({
  slug: "materials",
  category: "bom",
  title: "Give a part its material",
  summary:
    "A made part's material is a shelf item, like 6 mm Aluminum sheet or 20×20 box tube. Pick it from the list so the shop knows what to cut it from, and see how much of it is on the shelf.",
  who: ["build", "cad"],
  minutes: 2,
  keywords: [
    "material",
    "set material",
    "change material",
    "raw stock",
    "aluminum",
    "polycarbonate",
    "plate",
    "sheet",
    "thickness",
    "tube",
    "box tube",
    "shaft",
    "filament",
    "what is it made of",
    "material stock",
    "how much material",
    "suggest material",
    "no material",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot, then a system" },
  intro: `In OrbitParts a made part's **material is an inventory item**: the exact sheet, tube or shaft on the shelf it is cut from. That ties the BOM to the shelf: you can see how much stock is there, batches on Shop Fab group parts by it, and the system's group cards sort sheets by it.`,
  steps: [
    {
      title: "Open the material list",
      body: `Tap the **material** pill on a part card (in the List view a part with none shows a dashed **+ Material**), or the **Material** row in the part window.

The list starts with **Raw Stock** (plates, tubes, shafts), then the other inventory categories. Type to search: *6 mm*, *20x20*, *poly*.`,
      video: "materials/1",
      shot: "Phone as Build. System page in List view: tap a dashed + Material pill, type '6 mm', the list narrows to the 6 mm sheets.",
      phone: true,
    },
    {
      title: "Pick it",
      body: `Tap the right item. The part now shows its name, and is linked to that shelf item.

Many parts at once? Use [Bulk edit](/tutorials/bom/bulk-edit) → **Material**.`,
      video: "materials/2",
      shot: "Phone. Tap '6 mm Aluminum 6061' in the list; the card's material pill shows it.",
      phone: true,
    },
    {
      title: "See how much is on the shelf",
      body: `In the part window, the small **box** button beside the material opens that inventory item over the page: how much is in stock, where it lives, and what else uses it. Members who can't edit the part tap the material name itself.`,
      video: "materials/3",
      shot: "PC. Part window: click the box button beside Material; the inventory item window opens on top with its stock; close it.",
    },
    {
      title: "Let Suggest guess it (CAD Team)",
      body: `CAD members can press **Suggest** in the part window: it reads Onshape's material and the 3D model's size and proposes a material and machines. When it rounds a size (*Rounded to nearest: 40 mm tube (part is 41.59 mm)*) it says so in amber.

The suggestion waits for **Approve** or **Reject**, here or on the [AI review](/tutorials/bom/ai-review) page.`,
      video: "materials/4",
      shot: "PC as CAD. Part window of a part with no material: click Suggest; the Material row shows old → new with the amber rounding note; click Approve.",
    },
  ],
  tips: [
    "The **Material** pill in the bar above the parts filters the list by material; it lists only materials this system uses.",
    "If the stock you need isn't in the list, add it to Inventory under Raw Stock first: see [Add an item to the inventory](/tutorials/inventory/add-item).",
  ],
  troubleshoot: [
    {
      problem: "“A part needs a machine and a material before it can be released.”",
      fix: "Pick the material here and a machine for **Process 1**, then release.",
    },
    {
      problem: "I can't open the material list",
      fix: "Setting materials needs a team (Build or CAD). Read-only members can only look.",
    },
  ],
  related: ["part-window", "bulk-edit", "ai-review", "part-status"],
});
