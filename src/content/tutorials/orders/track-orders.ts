import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/cots/CotsCard.tsx (OrderStatusButton: To order, Seen, In Route, Arrived,
// In Stock, ↩ Send back with a reason; locked for CAD; struck-through In Stock), CotsView.tsx (Order
// List status filters, Arrived section, In stock section folded with ✕, Status bar),
// src/config/cots.ts (IN_STOCK_SHOWN_DAYS 7), src/lib/parts/changes.ts (arrived → cotsQa: Ready for
// QA), src/lib/parts/apply.ts (In Stock adds the amount ordered to the linked item's stock,
// recordOrderHistory), src/components/inventory/CotsOrderBox.tsx (delivery date in the item window).
export default tutorial({
  slug: "track-orders",
  category: "orders",
  title: "Track an order until it's on the shelf",
  summary:
    "On the Order List, each part has a big status button: To order, Seen, In Route, Arrived, In Stock. Setting In Stock adds the order to the shelf and sends the part to QA.",
  who: ["build"],
  minutes: 3,
  keywords: [
    "order list",
    "order status",
    "track order",
    "seen",
    "in route",
    "mark in route",
    "mark arrived",
    "on its way",
    "shipped",
    "arrived",
    "delivery",
    "received",
    "receive order",
    "in stock",
    "put on shelf",
    "send back",
    "wrong part",
    "clear in stock",
  ],
  open: { href: "/cots/order-list", label: "Open the Order List" },
  help: ["/cots/order-list"],
  intro: `The **Order List** is what the team is buying right now. Each card is pared down to what matters: the name (tap it for the product page), how many **To order**, the price for that amount, and one big status button.`,
  steps: [
    {
      title: "Filter by status",
      body: `The coloured buttons along the top, **In Order List**, **Seen** and **In Route**, each with a count, show only parts at that status. Tap one again to see everything. Parts that have arrived get their own **Arrived** section, outlined in teal.`,
      video: "track-orders/1",
      shot: "Phone. Order List: tap the In Route filter; only In Route parts show; tap it again.",
      phone: true,
    },
    {
      title: "Move the status as the order goes",
      body: `Tap a part's big status button and pick the next one:

- **Seen**: whoever buys has seen it.
- **In Route**: ordered and on its way.
- **Arrived**: it's in the shop, not counted yet.

**Status** in the toolbar sets many parts at once; a cart's own button sets all its parts.`,
      video: "track-orders/2",
      shot: "Phone. Order List: tap a To order card's big button, pick Seen; tap again, pick In Route; the card moves under the In Route filter count.",
      phone: true,
    },
    {
      title: "Receive it: set In Stock",
      body: `When the parts are counted and put away, pick **In Stock**. The card is crossed out and drops to **In stock** once you leave the page.

An order of more than one asks **How many arrived?**, with all of them typed in already. When only some came, type how many: those go on the shelf and the rest stays **In Route**. A whole cart asks the same for each of its parts, with **All of it came** on top.

If the part is linked to a shelf item, that item's stock goes up by what arrived by itself, so don't add it again on Inventory. The CAD Team then gets the part in **Ready QA** to check it's the right thing.`,
      video: "track-orders/3",
      shot: "PC. Order List, Arrived section: click a card's status button, pick In Stock; it's crossed out. Open Inventory to that item: its stock went up and its history says Received.",
    },
    {
      title: "Wrong part or better price? Send it back",
      body: `In the status menu, **↩ Send back** asks why (*wrong size, find a cheaper shop…*), then returns the part to **Released** with a red tag carrying your reason, so whoever orders next sees it.`,
      video: "track-orders/4",
      shot: "PC. Click a card's status button, click ↩ Send back, type \"wrong bore size\", press Send back; open Released to show the red tag.",
    },
    {
      title: "Clear the In stock section",
      body: `The folded **In stock** section at the bottom keeps parts for 7 days after they arrived. Press a card's **✕** to clear it sooner; the part itself stays as it is.`,
      video: "track-orders/5",
      shot: "PC. Open the In stock section at the bottom, click ✕ on one card; it leaves the section.",
    },
  ],
  tips: [
    "Orders that went In Route or arrived are kept in [Order History](/tutorials/orders/order-history), by vendor.",
    "A card linked to an inventory item opens that item's window with its order: amount, status and **Delivery date**.",
  ],
  troubleshoot: [
    {
      problem: "I can't open the status button",
      fix: "The Build Team, the CAD Team and admins move orders. Read-only members only see the Order List: ask an admin to put you on a team.",
    },
    {
      problem: "The shelf's count didn't go up after In Stock",
      fix: "The part isn't linked to an inventory item, so there's no shelf to add to. Link it in the part's window (Inventory), or add the stock on the item by hand.",
    },
  ],
  related: ["vendor-carts", "order-history", "how-ordering-works"],
});
