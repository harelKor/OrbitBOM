import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/cots/OrderAmount.tsx (yellow To order box, tap to type, ✎, ↺),
// src/lib/cots.ts (orderAmount: typed, else a restock card's shortfall, else quantity − covered;
// read by the vendor cart, Copy list, the item window's Ordering, receiving), CotsView.tsx
// (amountProps: a grouped line's typed amount goes on its first part), src/lib/parts/apply.ts
// (receiving adds the amount ordered to the shelf).
export default tutorial({
  slug: "order-amount",
  category: "orders",
  title: "Set how many to order",
  summary:
    "Each order line has a bright yellow To order number. The app works it out from what's needed and what the shelf has; tap it to type your own, for example to buy a full pack of 100.",
  who: ["build"],
  minutes: 2,
  keywords: [
    "how many to order",
    "order amount",
    "order quantity",
    "to order",
    "quantity",
    "amount",
    "buy more",
    "buy extra",
    "pack of",
    "spares",
    "change amount",
    "worked out",
  ],
  open: { href: "/cots/order-list", label: "Open the Order List" },
  intro: `On **Released** and the **Order List**, every card, row and table line has a yellow **TO ORDER** box. It's the first thing to read before you buy, and the number every other step uses: the vendor cart, **Copy list**, the item window's ordering, and what gets added to the shelf when the order arrives.`,
  steps: [
    {
      title: "Read the worked-out amount",
      body: `Untouched, the number is worked out for you:

- For a BOM part: how many the robot needs, less what the shelf already covers.
- For an item Inventory sent to restock: what the item still misses of its whole need right now, so it follows the season need if that changes.

A line made of the same part from several systems adds them up.`,
      video: "order-amount/1",
      shot: "PC. Order List in Cards: point at one card's yellow TO ORDER box (shows 6), then open its part to show quantity 8 and 2 on the shelf.",
    },
    {
      title: "Tap it to type your own",
      body: `Tap the yellow box, type the number (for example 100 because screws come in packs of 100) and press \`Enter\` or tap away. A **✎** shows it was typed by someone, not worked out.`,
      video: "order-amount/2",
      shot: "Phone. Order List, List view: tap a TO ORDER box, type 100, tap away; the box shows 100 ✎.",
      phone: true,
    },
    {
      title: "Go back to the worked-out amount",
      body: `Tap **↺** beside a typed amount, or empty the box, to let the app work it out again.`,
      video: "order-amount/3",
      shot: "Phone. Tap ↺ beside the 100 ✎ box; it goes back to the worked-out number.",
      phone: true,
    },
  ],
  tips: [
    "When the order arrives and is set **In Stock**, the shelf item linked to it goes up by the amount ordered (the typed one, if you typed one).",
    "Prices on the order pages are for the amount being ordered; the **$ / ₪** switch beside a price changes the currency.",
  ],
  troubleshoot: [
    {
      problem: "The amount is 0",
      fix: "The shelf already covers what's needed. Check the card's **In Stock?** question on Released, or type an amount if you want spares.",
    },
    {
      problem: "I can't tap the yellow box",
      fix: "Typing amounts is for members on a team. Read-only members see the number only.",
    },
  ],
  related: ["send-to-order", "vendor-carts", "restock-from-inventory"],
});
