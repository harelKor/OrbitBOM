import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/cots/StockKinds.tsx (big kind cards, ‹ back, kindsOf for the table),
// src/components/cots/CotsView.tsx (No vendor section by stock kind; table view header rows that
// fold), src/lib/parts/bomGroups.ts (groupParts with stock: plates by material, tubes, box tubes,
// shafts, bearings, screws…), src/lib/cots.ts (stockSize / withStockSize: "· 900×500", "· 1000 long"),
// src/components/cots/ItemOrderMenu.tsx (Add link).
export default tutorial({
  slug: "no-vendor-stock-kinds",
  category: "orders",
  title: "Order parts with no vendor (by stock kind)",
  summary:
    "Parts with no product link sit under No vendor on the Order List, sorted into big cards by kind: plates by material, tubes, box tubes, shafts, bearings, screws. Raw stock names carry their size.",
  who: ["build"],
  minutes: 2,
  keywords: [
    "no vendor",
    "no link",
    "stock kind",
    "raw stock",
    "plates",
    "aluminum plate",
    "tubes",
    "box tube",
    "shafts",
    "bearings",
    "screws",
    "sheet size",
    "material to buy",
  ],
  open: { href: "/cots/order-list", label: "Open the Order List" },
  intro: `Not everything is bought from a web shop with a link. Plates, tubes and shafts often come from a local supplier. On the **Order List** (and on Released with **Vendors** on) those parts are in the **No vendor** section, sorted by kind so the shop can read it at a glance.`,
  steps: [
    {
      title: "Open a kind",
      body: `Scroll to **No vendor**. Each big card is one kind, with how many lines it holds: for example *Aluminum plates*, *Box tubes*, *Bearings*. Tap one to see its parts; the big **‹** at the top goes back.`,
      video: "no-vendor-stock-kinds/1",
      shot: "Phone. Order List: scroll to No vendor, tap the Aluminum plates card; its parts show; tap ‹ to go back.",
      phone: true,
    },
    {
      title: "Read the size in the name",
      body: `On the order pages, raw stock names carry the piece size to buy: *10 mm Aluminum plate · 900×500*, *Round tube · 1000 long*. Together with the yellow **TO ORDER** number that's the whole order line.`,
      video: "no-vendor-stock-kinds/2",
      shot: "Phone. Inside Aluminum plates, zoom on one card's name ending in · 900×500 and its TO ORDER box.",
      phone: true,
    },
    {
      title: "In the table, kinds fold",
      body: `Switch to **Table**: each kind is a header row with a **▸** that folds its lines, handy on a PC to see everything at once.

To buy them, make a named cart and use **Copy list**: see [Buy from one vendor with a cart](/tutorials/orders/vendor-carts).`,
      video: "no-vendor-stock-kinds/3",
      shot: "PC. Order List: switch to Table, scroll to No vendor, fold and unfold the Box tubes header row.",
    },
  ],
  tips: [
    "Found a shop for one of them? An inventory item's **⋮** has **Add link**; once linked, the part moves to that vendor's section.",
  ],
  related: ["vendor-carts", "order-amount"],
});
