import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/inventory/page.tsx, src/components/inventory/work/ (InventoryHome.tsx: the
// tabs; FindStep.tsx; LowStep.tsx: Missing; CountStep.tsx), src/lib/inventory/work.ts (counted this month).
export default tutorial({
  slug: "find-order-count",
  category: "inventory",
  title: "Find, order and count items",
  summary: "Inventory opens on what you came for: Find an item and take it, see what's Missing and order it, or Count a drawer. All items is the full shelf.",
  who: ["build"],
  minutes: 2,
  keywords: ["take an item", "bring back", "where is it", "find an item", "missing items", "order what's missing", "stocktake", "count a drawer", "count the shelf", "inventory day", "how many are left"],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["/inventory", "/inventory?tab"],
  steps: [
    {
      title: "Find: take one or bring it back",
      body: "Type what you need, or press **Scan**. The map button shows where it is. Press **−** for each one you take and **+** for each one you bring back, so the count stays right.",
    },
    {
      title: "Missing: order it",
      body: "**The robots are missing** is what the robots' parts need and the shelf doesn't have. **Under the season's count** is what fell below its **Season needs**. **Order** sends the missing amount to [Orders](/tutorials/orders/order-in-four-steps). What's on its way already isn't ordered twice.",
    },
    {
      title: "Count: one place at a time",
      body: `Tap a zone or a drawer on the map. Type a number only where it's different, then press **The rest is right as it says**: everything there is marked as counted today.

The bar on top shows how much of the shelf was counted this month.`,
    },
  ],
  tips: ["Categories, filters, the table and the spreadsheet export are under **All items**."],
  related: ["browse-inventory", "change-stock", "shop-map"],
});
