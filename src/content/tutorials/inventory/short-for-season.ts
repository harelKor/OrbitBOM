import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/InventoryView.tsx (the two toggles "Short for Season" / "Short for
// Robots", ?view=season|robots, multi-pick category boxes, the "Short for …" and "All items" folds,
// empty texts), ItemCard.tsx (standingTint red / orange / green, "3 / 6", CartButton "Send N to
// Released" / on order → its COTS card), InventoryPopup.tsx (SeasonBox), src/lib/inventory/season.ts,
// src/app/(app)/inventory/actions.ts (sendItemToReleased), src/app/(app)/inventory/short/page.tsx
// (redirects to ?view=robots).
export default tutorial({
  slug: "short-for-season",
  category: "inventory",
  title: "Short for the season and for the robots",
  summary:
    "See at a glance what the shelf is missing: items under the count the team wants for the season, and items the robots' parts need more of. One tap sends what's missing to the order pages.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "short",
    "shortage",
    "missing",
    "running low",
    "low stock",
    "out of stock",
    "season needs",
    "needed for season",
    "short for season",
    "short for robots",
    "used by robots",
    "reorder",
    "what to order",
    "what to buy",
    "cart",
    "send to released",
    "red cards",
  ],
  open: { href: "/inventory?view=season", label: "Open Short for Season" },
  help: ["/inventory?view", "/inventory?view=season", "/inventory?view=robots", "/inventory/short"],
  intro: `Two boxes at the top of **Inventory → All items** sort the shelf by what's needed:

- **Short for Season**: items with fewer on the shelf than their **Season needs** number.
- **Short for Robots**: items the active robots' parts need more of than the shelf has.

The big number on each box is how many items are short or already on order.`,
  steps: [
    {
      title: "Set how many the season needs",
      body: `Short for Season only knows what you tell it. Open an item and type a number in **Season needs** (for example 20 for M5 nuts). From then on the item's card shows *count / need*, like *12 / 20*.

To clear it, empty the box (or type 0).`,
      video: "short-for-season/1",
      shot: "Phone. Open an M5 nut item, tap Season needs, type 20, tap away; close the window; its card reads 12 / 20 and turns red.",
      phone: true,
    },
    {
      title: "Open a Short view",
      body: `Tap **Short for Season** or **Short for Robots**. The group and category boxes now count only that view's items (red is how many are short). Tap one or more category boxes to narrow it down; tap the toggle again to close the view.

Open the **Short for Season** fold to see the cards that are short or on order. Everything else in the view that's covered waits in **All items**.`,
      video: "short-for-season/2",
      shot: "PC. Inventory: click Short for Season (it turns amber); click the Hardware group box, then the Nuts and Screws boxes; open the Short for Season fold; open All items.",
    },
    {
      title: "Read the colours",
      body: `In these views, and on every card that has a need:

- **Red**: short. The shelf has less than needed.
- **Orange**: on order. It's on the order pages already.
- **Green**: covered.

For Short for Robots, the need is what the robots' parts linked to this item use, so it changes when the BOM does.`,
      video: "short-for-season/3",
      shot: "Phone. Short for Robots on: scroll past a red card, an orange one and (in All items) a green one.",
      phone: true,
    },
    {
      title: "Send what's missing to the order pages",
      body: `A short card has a **cart** on its picture. Tap it: OrbitParts sends the missing amount to **Released**, the first of the order pages, and says *Sent to orders*. The card turns orange.

Once it's on order, the orange cart opens its order card, so you can see its status and when it should arrive.`,
      video: "short-for-season/4",
      shot: "Phone. On a red card, tap the cart; the toast “Sent to orders: …” shows and the card turns orange; tap the orange cart; the order card on the COTS page opens.",
      phone: true,
    },
    {
      title: "Check this season's items: 2026 or 2027",
      body: `Each item wears a season tag. Red **2026** means it's still from last season's list; green **2027** means someone checked it for this season. Tap the tag on a card or in the window to flip it after checking the shelf.

**All items** at the bottom of the home page has an **Any season** menu to list only one season's items.`,
      video: "short-for-season/5",
      shot: "Phone. On a card with a red 2026 tag, tap it; it turns green 2027. Scroll to All items and pick 2026 in Any season.",
      phone: true,
    },
  ],
  tips: [
    "The robots' own view of this, part by part, is on each robot's inventory page: see [A robot's inventory](/tutorials/inventory/robot-inventory).",
    "What happens to the item on the order pages is in [Restock an inventory item through Orders](/tutorials/orders/restock-from-inventory).",
    "Hover over a Short box on a PC to see how many are short or on order and how many are covered.",
  ],
  troubleshoot: [
    {
      problem: "“No item has a Needed for Season count here. Set one in an item's window.”",
      fix: "No item in this category has a **Season needs** number yet. Open items and type how many the season needs.",
    },
    {
      problem: "“Nothing is short here: everything is covered.”",
      fix: "Good news: every item in the picked boxes has enough. Open **All items** to see them.",
    },
    {
      problem: "“Nothing is missing: the shelf already has what's needed.”",
      fix: "Someone added stock since the page loaded. Nothing needs ordering.",
    },
    {
      problem: "There's no cart on a short card",
      fix: "Sending to orders needs the Build Team or the CAD Team. Read-only members only see the orange cart of items already on order.",
    },
  ],
  related: ["robot-inventory", "item-window", "browse-inventory"],
});
