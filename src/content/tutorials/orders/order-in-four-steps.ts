import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/cots/page.tsx, src/components/cots/work/ (OrdersWork.tsx: the four steps;
// OrderRow.tsx: a line; windows.tsx: BoughtWindow, ReceiveWindow, PutHereWindow, SendBackWindow),
// src/lib/parts/receive.ts (a box with parts missing), src/lib/orders/usual.ts (usual days).
export default tutorial({
  slug: "order-in-four-steps",
  category: "orders",
  title: "Buy parts, from released to the shelf",
  summary: "The Orders page is four steps: New, To buy, On the way, Put away. Pick what to buy, fill the vendor's cart, count in the box when it comes, and see where each thing goes.",
  who: ["build"],
  minutes: 2,
  keywords: ["buy", "how do i order", "orders page", "to buy", "on the way", "put away", "package arrived", "box came", "part missing from the box", "partial delivery", "fill the cart", "i bought these", "when will it arrive", "send back"],
  open: { href: "/cots", label: "Open Orders" },
  help: ["/cots", "/cots?step"],
  intro: "The number on each step is how many lines wait there. The full **Released list**, **Order List** and **Order History** are at the bottom of the page.",
  steps: [
    {
      title: "New: decide what to buy",
      body: `Bought parts show here when the CAD Team releases them. Press **Buy** on a line, or **Buy all**.

- **Already on the shelf**: press **Use it**, nothing is ordered.
- **Not in Inventory yet**: tap the part and link it first, so what arrives has a place to go.`,
    },
    {
      title: "To buy: one vendor at a time",
      body: `**Fill the cart** opens the vendor's site with these parts in its cart. Where a site can't do that, open each part's link or press **Copy the list**. Type over an amount to change it, and untick what you aren't buying now.

When you paid, press **I bought these** and pick when it should arrive. If the team has bought from that vendor before, it offers how long they usually take.`,
    },
    {
      title: "On the way: the box came",
      body: `Press **It's here** and check the box against the list. Is something missing? Lower its number and say what happens to the rest: **Still coming**, **Buy again** or **Not needed**.

What came goes onto the shelf's count at once.`,
    },
    {
      title: "Put it in its place",
      body: "The next window says where each thing goes, with a map button. Things with no place yet: open the item and pick one. **Put away** holds deliveries marked Arrived that nobody has counted in yet.",
    },
  ],
  tips: ["Wrong part, or too expensive? **⋮ → Send back to New…** asks why, and the CAD Team sees the reason on the part.", "Pressed too early? **Undo** at the top takes the whole step back, the shelf's count included."],
  troubleshoot: [{ problem: "I don't see Buy", fix: "Only the Build Team and admins order. The CAD Team sees the same steps without the buttons." }],
  related: ["how-ordering-works", "order-amount", "vendor-carts"],
});
