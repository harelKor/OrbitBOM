import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/cots/page.tsx (Released and Order List boxes, Order History box),
// src/app/(app)/cots/[list]/page.tsx (page texts), src/config/cots.ts (COTS_STATUSES,
// ORDER_STATUSES), src/components/cots/CotsCard.tsx (To order label), src/components/shell/LeftNav.tsx
// (Orders and its lists), src/components/shell/Shortcuts.tsx (Shift C), src/lib/parts/changes.ts
// (an arrived COTS part goes to QA), src/components/shell/mode.ts (who sets COTS statuses).
export default tutorial({
  slug: "how-ordering-works",
  category: "orders",
  title: "How ordering works",
  summary:
    "Bought parts (COTS: screws, bearings, motors…) aren't made in the shop, they're ordered. Orders follows each one from released in the BOM to the Order List to the shelf.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "orders",
    "cots",
    "commercial off the shelf",
    "bought parts",
    "buy",
    "purchase",
    "shopping",
    "order status",
    "orders page",
    "what is released",
    "in order list",
    "to order",
    "seen",
    "in route",
    "arrived",
    "in stock",
    "what is cots",
    "what does cots mean",
  ],
  open: { href: "/cots", label: "Open Orders" },
  help: ["/cots"],
  intro: `**COTS** means *commercial off the shelf*: parts you buy instead of make. In the BOM, the CAD Team marks a part COTS and releases it when its design is final. From then on it lives on the **Orders** pages (left panel, or \`Shift C\`), never on Shop Fab.`,
  steps: [
    {
      title: "The Orders page: three boxes",
      body: `- **Released**: bought parts whose design is released, waiting for someone to decide to order them.
- **Order List**: what's being bought now, and how many bought parts are in stock.
- **Order History**: every order that went on its way or arrived, by vendor.

Each box glows when it has parts you haven't seen yet. The left panel's **Orders** arrow opens the same three lists.`,
      video: "how-ordering-works/1",
      shot: "Phone. Left panel → Orders; the page shows Released, Order List and Order History boxes; tap the arrow beside Orders in the left panel to show the three lists.",
      phone: true,
    },
    {
      title: "The statuses a bought part goes through",
      body: `1. **Released**: the design is final.
2. **In Order List** (it reads **To order** on the Order List): someone decided to buy it.
3. **Seen**: whoever buys has seen it.
4. **In Route**: ordered and on its way (a delivery date can be set).
5. **Arrived**: it's in the shop.
6. **In Stock**: counted onto the shelf.

When a part reaches In Stock from the Order List, the CAD Team gets it in **Ready for QA** to check it's the right thing.`,
      video: "how-ordering-works/2",
      shot: "PC. Order List: open one card's big status button to show To order, Seen, In Route, Arrived, In Stock and Send back; close it.",
    },
    {
      title: "Who does what",
      body: `- The **CAD Team** marks parts COTS and releases them in the BOM. On the order pages it can merge lines, make carts and type amounts, but can't send parts to the Order List or move their statuses; from a part's status menu it can put a bought part back on the Order List, with a reason (wrong size, broke).
- The **Build Team** (and admins) send parts to the Order List, make carts, order, and move statuses up to In Stock.
- Admins can also add a COTS part straight on **Released** with its search box.

Anyone can look.`,
      video: "how-ordering-works/3",
      shot: "PC. Released page as a Build member: point at Send to order and Merge; switch to an admin in Edit mode to show the Add a COTS part search box.",
    },
  ],
  tips: [
    "Shop items that run low (Inventory) can be sent to Orders too: see [Restock an inventory item through Orders](/tutorials/orders/restock-from-inventory).",
    "A made part whose Process 1 is **COTS** (bought, then machined) is ordered here first, then goes to Shop Fab.",
  ],
  troubleshoot: [
    {
      problem: "A part I need to buy isn't on Released",
      fix: "It's not released or not marked COTS yet. Find it in its system's BOM and ask the CAD Team to set its type to COTS and release it.",
    },
  ],
  related: ["send-to-order", "track-orders", "order-history"],
});
