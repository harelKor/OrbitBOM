import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/cots/CotsView.tsx (Order List: Vendors toggle and vendor boxes, 🛒 Cart
// picking bar: New cart, cart name for parts with no link, ✓ Create cart / ✓ Add to cart; Carts
// section), CartCard.tsx (cart title, CartButton: Cart opens the vendor's site, greyed when the
// site can't fill a cart, Copy list; DeliveryPill: date moves parts to In Route, red when late;
// CartStatus), src/components/fab/BatchCard.tsx (cart card: Delete cart, Remove from cart),
// src/app/(app)/cots/actions.ts (saveCotsCart, deleteCotsCart), src/lib/cots.ts (copyListText).
export default tutorial({
  slug: "vendor-carts",
  category: "orders",
  title: "Buy from one vendor with a cart",
  summary:
    "On the Order List, group the parts you'll buy from one shop into a cart. Its Cart button opens the vendor's site with them already in the cart; a cart of parts with no link gets Copy list for WhatsApp or email.",
  who: ["build"],
  minutes: 3,
  keywords: [
    "cart",
    "vendor cart",
    "create cart",
    "shopping cart",
    "vendor",
    "vendors",
    "rev",
    "wcp",
    "andymark",
    "thriftybot",
    "ctre",
    "copy list",
    "whatsapp",
    "email list",
    "no link",
    "supplier",
    "delivery date",
    "delete cart",
  ],
  open: { href: "/cots/order-list", label: "Open the Order List" },
  intro: `On the **Order List**, parts are grouped by **vendor**: the shop in their first product link. A **cart** is a group of one vendor's parts you're buying in one order. Carts show at the top, under **Carts**, until every part in them has left the list.`,
  steps: [
    {
      title: "Look at the parts by vendor",
      body: `Open **Orders → Order List**. **Vendors** is on at first: a box per vendor along the top, and one section per vendor below. Tap a vendor's box to see only its parts; tap it again to see them all.`,
      video: "vendor-carts/1",
      shot: "PC. Order List: point at the vendor boxes, click one; only its section shows; click it again.",
    },
    {
      title: "Press Cart and tap that vendor's parts",
      body: `Press the yellow **Cart** button and tap the parts to buy together. The first one you tap sets the vendor; only that vendor's parts can join after it, and **All of** that vendor picks the rest of them. Keep **New cart** (or pick one of that vendor's carts to add to) and press **✓ Create cart**.`,
      video: "vendor-carts/2",
      shot: "PC. Order List: press Cart, tap three parts in one vendor's section (others go pale), press ✓ Create cart; the cart appears under Carts.",
    },
    {
      title: "Open the vendor's site with the cart filled",
      body: `On the cart card, press the yellow **Cart** button: the vendor's site opens in a new tab with these parts and amounts in its cart. Check it and pay there as the team usually does. When a part can't go in by itself (no size picked, say), a page lists it with its link first, then opens the cart with the rest.

If the button is grey, that vendor's site has no link that fills a cart: open each part's own link from its name instead.`,
      video: "vendor-carts/3",
      shot: "PC. On a vendor's cart card, hover the yellow Cart button, click it; a new tab starts opening (stop before the vendor page loads).",
    },
    {
      title: "Parts with no link: name the cart and copy the list",
      body: `Parts with no product link (a plate from a mentor's supplier, say) can make a cart too. Press **Cart**, tap them, type a name in **Name the cart** and press **✓ Create cart**.

Its button is **Copy list**: it copies the parts and how many as a plain list (*4 × Aluminum plate 5mm · 900×500*) to paste into WhatsApp or an email.`,
      video: "vendor-carts/4",
      shot: "Phone. Order List: press Cart, tap two parts under No vendor, type \"Plates – mentor's supplier\", press ✓ Create cart; tap Copy list on the new cart; the Copied toast shows.",
      phone: true,
    },
    {
      title: "Set the delivery date when you've ordered",
      body: `Tap **Delivery date** on the cart's picture and pick the date the shop gave you. Parts still at To order or Seen move to **In Route** by themselves. The date turns red if it passes and the order isn't here yet.

The cart's own status button sets every part in it at once (In Stock asks what came); see [Track an order until it's on the shelf](/tutorials/orders/track-orders).`,
      video: "vendor-carts/5",
      shot: "Phone. On a cart card tap Delivery date, pick a date three days ahead; the cart's status turns In Route.",
      phone: true,
    },
  ],
  tips: [
    "Tap a cart to open it and see each part. **Remove from cart** under a part takes it out; **Delete cart** removes the cart only. Either way the parts stay on the Order List.",
    "A part already in another cart moves when you add it to a new one.",
    "On a phone, while picking, a long press and drag draws a box over several cards.",
  ],
  troubleshoot: [
    {
      problem: "A card turns pale when I press Cart",
      fix: "It's from another vendor than the first part you tapped (or it has a link and you started with parts that don't). Make one cart per vendor.",
    },
    {
      problem: "✓ Create cart stays grey for parts with no link",
      fix: "Type a name in **Name the cart** first.",
    },
    {
      problem: "“This browser didn't let the list be copied”",
      fix: "Allow clipboard access for the site, or open the cart and copy the names by hand.",
    },
  ],
  related: ["order-amount", "track-orders", "no-vendor-stock-kinds"],
});
