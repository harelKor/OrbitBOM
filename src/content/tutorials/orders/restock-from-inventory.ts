import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/ItemCard.tsx (CartButton: "Send N to Released", orange when on
// order and opens the COTS card, toast "Sent to orders"), src/app/(app)/inventory/actions.ts
// (sendItemToReleased: a General COTS card, restock), src/components/cots/CotsCard.tsx (restock card
// shows the item: picture, name, shelf stock, ⋮), ItemOrderMenu.tsx (Change name, Add / Change link,
// Remove from orders), src/app/(app)/cots/actions.ts (removeFromOrders → Recently deleted),
// src/lib/cots.ts (orderAmount for restock), ShelfPill.tsx (In Stock? when the shelf has all).
export default tutorial({
  slug: "restock-from-inventory",
  category: "orders",
  title: "Restock an inventory item through Orders",
  summary:
    "When a shelf item runs short, its cart button on Inventory sends what's missing to Orders → Released. It's ordered like any bought part, and arriving adds it back to the shelf.",
  who: ["build"],
  minutes: 2,
  keywords: [
    "restock",
    "refill",
    "running low",
    "low stock",
    "short",
    "out of stock",
    "order more",
    "reorder",
    "inventory to order",
    "send to released",
    "remove from orders",
    "change link",
    "add link",
    "change name",
  ],
  open: { href: "/inventory?view=season", label: "Open Inventory: short for the season" },
  intro: `Not everything bought comes from a robot's BOM. Screws, glue, filament and plates run out on the shelf. When an inventory item is **short** (it has less than the season or the robots need), you can send it to Orders from Inventory, and the Order List takes it from there.`,
  steps: [
    {
      title: "Send the item to Orders from Inventory",
      body: `On Inventory, a short item's card has a **cart** button on its picture (*Send 12 to Released*, say). Tap it: a card for what's missing goes to **Orders → Released**, under **General**, and you see *Sent to orders*.

Once it's on its way, the same button turns orange; tapping it opens that order on the Orders pages.`,
      video: "restock-from-inventory/1",
      shot: "Phone. Inventory → Short for the season: tap the cart button on a short item's picture; the Sent to orders toast shows; tap it again (now orange) and it opens Orders → Released at that card.",
      phone: true,
    },
    {
      title: "It shows as the item itself",
      body: `On the order pages a card Inventory sent looks like the item: its picture, its name and its shelf stock. Its yellow **TO ORDER** number is what the item still misses right now, so it follows the season need if someone changes it.

From here it goes the usual way: [send it to the Order List](/tutorials/orders/send-to-order), [put it in a cart](/tutorials/orders/vendor-carts), [track it](/tutorials/orders/track-orders). Setting it **In Stock** adds what was ordered to the shelf.`,
      video: "restock-from-inventory/2",
      shot: "PC. Released, General section: point at the restock card (item picture, shelf stock, TO ORDER box).",
    },
    {
      title: "Rename it, link it, or take it off",
      body: `The card's **⋮** has:

- **Change name**: the name used on the order pages only.
- **Add link** / **Change link**: the product page to buy it from; the card then moves to that vendor.
- **Remove from orders**: takes the card off the order pages. The item and its stock stay as they are on Inventory, and the card can be brought back from **Recently deleted** for 30 days.`,
      video: "restock-from-inventory/3",
      shot: "PC. On a restock card open ⋮, click Add link, search the product, pick it; then open ⋮ again and point at Remove from orders.",
    },
  ],
  tips: [
    "If the shelf gets refilled another way, the card shows **✓ In Stock?** when the shelf has all that's needed: tap it to close the order.",
  ],
  troubleshoot: [
    {
      problem: "“Nothing is missing: the shelf already has what's needed”",
      fix: "The item isn't short, so there's nothing to order. Set its **Needed for season** on Inventory first if the team needs more.",
    },
    {
      problem: "There's no cart button on the item",
      fix: "It shows only on items that are short (or already on order), and only for members on a team.",
    },
  ],
  related: ["order-amount", "send-to-order", "track-orders"],
});
