import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/inventory/page.tsx, c/[category]/page.tsx, src/components/inventory/InventoryView.tsx
// (search row, group / category boxes, Cards | List | Table, Filters, Any condition / Any season,
// Other, Recent actions, All items, Export spreadsheet), ItemCard.tsx, src/components/shell/LeftNav.tsx,
// Shortcuts.tsx (Shift I / Shift V).
export default tutorial({
  slug: "browse-inventory",
  category: "inventory",
  title: "Find what's in the inventory",
  summary:
    "Check if the team has something before you buy or make it: search the whole shelf, open a group and a category, and narrow the cards down by size, condition or season.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "inventory",
    "do we have",
    "is it in stock",
    "how many",
    "shelf",
    "stock",
    "categories",
    "category",
    "group",
    "bearings",
    "gears",
    "screws",
    "filter",
    "bore size",
    "cards list table",
    "table view",
    "all items",
    "recent actions",
    "export spreadsheet",
    "condition filter",
  ],
  open: { href: "/inventory?tab=all", label: "Open Inventory" },
  help: ["/inventory?tab=all", "/inventory?group", "/inventory/c/*"],
  intro: `**Inventory** is the shop's shelf: every item the team owns, in **categories** (Bearings, Gears, Plates…) inside five **groups**: COTS & Motion, Raw Stock, Hardware & Assembly, Electrical & Control, and Shop & Machining Tools. Each item has a count, a place in the shop and a condition.

> Anyone can look. Changing counts and items needs the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Open Inventory",
      body: `In the left panel, tap **Inventory** (or press \`Shift I\` on a PC). On Inventory pages the groups and their categories are listed under it, so you can jump straight to, say, *Bearings*.

Inventory opens on **Find**, for one item: see [Find, order and count items](/tutorials/inventory/find-order-count). **All items** is the full shelf: it starts with the search box, the **Short for Season** and **Short for Robots** boxes, then one box per group.`,
      video: "browse-inventory/1",
      shot: "Phone. Open the left panel, tap Inventory; the page shows the search box, the two Short boxes and the group boxes. Then open the left panel again and tap the arrow beside Inventory to show the groups.",
      phone: true,
    },
    {
      title: "Ask the box: do we have it?",
      body: `Type in the box at the top: a name, a size, a bore, a vendor (*608*, *1/2 hex*, *REV*). The page shows only the items that match, from every category.

If you're on a team, the same box also adds items; the list under it shows **Already on the shelf**. Tap one to open it. See [Add an item](/tutorials/inventory/add-item).`,
      video: "browse-inventory/2",
      shot: `Phone. On Inventory, tap the box and type "608"; the matching cards show; tap the ✕ in the box to clear it.`,
      phone: true,
    },
    {
      title: "Open a group, then a category",
      body: `Tap a group box (for example **COTS & Motion**): its categories appear as boxes, each with how many items it has and, in red, how many are short. Tap a category to open its page.

The line at the top of a category page (*Inventory / COTS & Motion / Bearings*) takes you back up.`,
      video: "browse-inventory/3",
      shot: "PC. Inventory home: click the COTS & Motion group box, then the Bearings category box; the category page opens. Click COTS & Motion in the route line at the top to go back.",
    },
    {
      title: "Narrow it down with Filters",
      body: `On a category page, tap **Filters** beside the item count. A row of pills opens for each spec of that category (for bearings: ID, OD, thickness, type). Tap a value to keep only those items; each row only offers what the other picks leave.

The picks you use stay beside **Filters** when it's closed; tap a pick's ✕ to drop it, or **Clear** to drop them all. On a PC, the **Any condition** menu keeps one condition only (on a phone it's inside Filters).`,
      video: "browse-inventory/4",
      shot: "Phone. Bearings page: tap Filters, tap ID 8, then a Type value; the cards narrow. Close Filters; the two picks show as pills; tap Clear.",
      phone: true,
    },
    {
      title: "Cards, List or Table",
      body: `The switch at the right of the search row shows items as **Cards** (big pictures, good for phones), **List** (one line each) or **Table** (columns: In stock, Specs, Place, Needed for Season, Price). Your choice is kept on this device.

Each card shows the picture, the count (and *3 / 6* when a number is needed), the condition colour on its left edge, and tags for its category, condition and season. Tap a card to open its [window](/tutorials/inventory/item-window).`,
      video: "browse-inventory/5",
      shot: "PC. A category page in Cards; switch to List, then to Table; click one row so the item window opens; close it.",
    },
    {
      title: "Everything else on the home page",
      body: `Under the group boxes, the home page has three folds that open with a tap:

- **Other**: items with no category yet.
- **Recent actions**: inventory changes this week; tap one to open its item.
- **All items**: the whole shelf (or just the open group's), with **Any condition** and **Any season** menus to narrow it.`,
      video: "browse-inventory/6",
      shot: "PC. Inventory home: scroll down, open Recent actions, then All items; pick 2027 in Any season.",
    },
  ],
  tips: [
    "Search knows places too: the box matches an item's place, its specs and its store's name, not only its name.",
    "**Export spreadsheet** saves the whole shelf as a spreadsheet file (at the top of the list; not for the Build Team). Admins also have **Import spreadsheet**.",
    "A category page keeps last season's items (tagged **2026**) in their own fold under this season's, closed at first.",
  ],
  troubleshoot: [
    {
      problem: "“Nothing matches that.”",
      fix: "Try fewer or shorter words (*608* instead of *608zz bearing 8mm*), or check for a typo. Clear the place chip at the top if one is on.",
    },
    {
      problem: "The page shows fewer items than I expect",
      fix: "Something is filtering it: look for a place chip with ✕ beside the search box, picks beside **Filters**, or a condition in **Any condition**. Clear them.",
    },
    {
      problem: "I can't change anything, there are no − / + buttons",
      fix: "You're read-only until you're on a team. Ask an admin to put you on one in **Members**.",
    },
  ],
  related: ["item-window", "change-stock", "shop-map", "add-item"],
});
