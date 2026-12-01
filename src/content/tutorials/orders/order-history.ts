import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/cots/history/page.tsx, src/components/cots/OrderHistoryView.tsx (Total with
// $ / ₪, Cards / List, a folding section per vendor newest first, No vendor last; card: amount, ✕,
// name links to the product page, "DD/MM → DD/MM", "-" click to type; click opens the item's
// window), src/app/(app)/cots/actions.ts (dismissOrderHistory, setOrderHistoryDateText: work),
// src/lib/parts/apply.ts (recordOrderHistory on In Route / arrival).
export default tutorial({
  slug: "order-history",
  category: "orders",
  title: "Look up past orders (Order History)",
  summary:
    "Order History keeps every order that went In Route or arrived, by vendor: how many, when it shipped and arrived, and what it cost. Use it to reorder from the same shop or see what the season spent.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "order history",
    "past orders",
    "previous order",
    "what we bought",
    "when did it arrive",
    "how much did we spend",
    "total spent",
    "budget",
    "price",
    "reorder",
    "vendor history",
  ],
  open: { href: "/cots/history", label: "Open Order History" },
  help: ["/cots/history"],
  steps: [
    {
      title: "Open Order History",
      body: `Open **Orders → Order History** (or the long box at the bottom of the Orders page). Orders are grouped by **vendor**, the one with the newest order first and **No vendor** last. Tap a vendor's heading to fold it.

**Total** at the top is what every order on the page cost; the **₪** / **$** button beside it switches the currency.`,
      video: "order-history/1",
      shot: "Phone. Orders page: tap Order History; scroll the vendor sections; tap the ₪ button beside Total.",
      phone: true,
    },
    {
      title: "Read an order card",
      body: `Each card shows the item's picture with the amount in bold, its name (tap it for the product page), and when it went **In Route → arrived**, like *03/11 → 09/11*. Tap the card to open the item's window, where it also shows under its past orders.

**Cards** and **List** at the top switch the view; List fits more on a phone.`,
      video: "order-history/2",
      shot: "PC. Order History: point at one card's amount and dates, click its name (new tab starts, stop), then click the card to open the item window.",
    },
    {
      title: "Fill in a missing date, or remove a card",
      body: `A date that was never recorded shows **-**: tap it and type what you know (*early Nov*). The **✕** on a card removes it from Order History (and the item's past orders); the item itself isn't touched.`,
      video: "order-history/3",
      shot: "PC. Order History: click a card's - date, type \"early Nov\", press Enter; then click ✕ on another card; it disappears.",
    },
  ],
  tips: [
    "An order shows here as soon as it's set **In Route** or arrives on the Order List.",
  ],
  troubleshoot: [
    {
      problem: "“No orders yet”",
      fix: "Only parts that went **In Route** or arrived on the Order List show here. Parts marked In Stock straight from the shelf were never ordered.",
    },
    {
      problem: "I can't type a date or press ✕",
      fix: "Changing Order History is for members on a team; anyone can look.",
    },
  ],
  related: ["track-orders", "how-ordering-works"],
});
