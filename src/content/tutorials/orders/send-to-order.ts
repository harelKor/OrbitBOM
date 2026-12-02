import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/cots/CotsView.tsx (Released: General / In <robot> sections, In order list
// section, 🛒 Send to order bar, ⧉ Merge bar, Status bar, Vendors toggle, Cards / List / Table,
// category boxes, Add to: + search box for Edit mode), src/components/cots/CotsCard.tsx (card:
// name link, pencil, shelf count, grouped ⧉ card, Sent back tag), ShelfPill.tsx (In Stock?),
// src/app/(app)/cots/actions.ts (mergeOrderRows, addCotsFromItem), src/lib/cots.ts (MERGE_ITEMS_DIFFER).
export default tutorial({
  slug: "send-to-order",
  category: "orders",
  title: "Send released parts to the Order List",
  summary:
    "On Orders → Released, pick the bought parts the team is going to buy and send them to the Order List. Merge lines that are really one purchase, and skip what the shelf already has.",
  who: ["build"],
  minutes: 3,
  keywords: [
    "released",
    "send to order",
    "order list",
    "add to order list",
    "what to buy",
    "merge",
    "merge order",
    "one order",
    "general",
    "add cots part",
    "in stock?",
    "shelf has it",
    "sent back",
    "bulk status",
  ],
  open: { href: "/cots/released", label: "Open Released" },
  help: ["/cots/released"],
  intro: `**Released** lists every bought part whose design is final, in one section per robot (**In** *robot name*) plus **General** for parts that belong to no robot. The same part used in several systems shows as one card with the total.`,
  steps: [
    {
      title: "Find the parts",
      body: `Open **Orders → Released**. The small boxes at the top filter by kind: the inventory's groups (like **COTS & Motion** or **Raw Stock**), then their categories. **Cards**, **List** and **Table** change how the parts are shown; List is made for phones.

On a card linked to a shelf item, a count like **7/20** is what the shelf has against everything needed.`,
      video: "send-to-order/1",
      shot: "Phone. Orders → Released: tap a category box, switch to List, scroll the In Demo Bot section.",
      phone: true,
    },
    {
      title: "The shelf already has it? Mark it In Stock",
      body: `When the shelf has enough for a part, its card shows a green **✓ In Stock?**. Tap it: the part is marked In Stock with no order (and no QA, since it was already there). **✕** beside it hides the question on this device. (On a phone the pill reads **✓ Stock?**.)`,
      video: "send-to-order/2",
      shot: "PC. Released: a card with the green ✓ In Stock? pill; click it; the card leaves Released.",
    },
    {
      title: "Press Send to order and pick the parts",
      body: `Press the yellow **🛒 Send to order**. Tap the cards to buy (or **Select all**), then press **✓ Send to order list**. They move to the Order List as **To order**, and show in the small **In order list** section at the bottom of Released.

On a PC you can also drag a card onto **In order list**.`,
      video: "send-to-order/3",
      shot: "PC. Released: press 🛒 Send to order, tap three cards, press ✓ Send to order list; open the In order list section at the bottom to show them.",
    },
    {
      title: "Merge lines you'll buy as one",
      body: `Sometimes several BOM parts are one purchase, for example a tube cut into three lengths. Press **⧉ Merge**, tap those parts, type the name to order it under (or keep the one offered), and press **⧉ Merge**. They become one order line tagged **Merged**.

Parts linked to different inventory items can't be merged: their shelves count apart.`,
      video: "send-to-order/4",
      shot: "PC. Released: press ⧉ Merge, tap two tube cards, type \"Box tube 1x2 · 1000 long\", press ⧉ Merge; one Merged card shows both pictures.",
    },
    {
      title: "Change many statuses at once",
      body: `**Status** in the toolbar picks cards too: tap them and press the status to give them all (Released, In Order List, Seen, In Route, Arrived, In Stock). The bar closes by itself once you pick one.`,
      video: "send-to-order/5",
      shot: "PC. Released: press Status, tap two cards, press In Order List in the bottom bar; the bar closes.",
    },
  ],
  tips: [
    "Admins in Edit mode get a search box on Released (**Add a COTS part: type a name or paste a link**) with **Add to:** a robot or General, for buying something that isn't in the BOM.",
    "A card with a red tag was **sent back** from the Order List: the tag says why (wrong size, cheaper shop…).",
    "Tap a card linked to an inventory item to open that item's window with its order details.",
  ],
  troubleshoot: [
    {
      problem: "I don't see Send to order",
      fix: "Sending to order is for the Build Team and admins. The CAD Team can merge lines, make carts and type amounts; read-only members only see the lists.",
    },
    {
      problem: "“These parts are linked to different inventory items, so they can't be one order”",
      fix: "Merged parts must share one inventory item (or have none). Fix the items in the parts' windows first, or order them as separate lines.",
    },
  ],
  related: ["order-amount", "vendor-carts", "how-ordering-works"],
});
