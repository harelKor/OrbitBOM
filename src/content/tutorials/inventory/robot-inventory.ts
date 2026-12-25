import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/inventory/page.tsx, ../RobotInventory.tsx (Units covered,
// Items short, Items used, All items / Short, "Send shortages to Order List", part list per card),
// src/components/rawStock/RawStockPlanner.tsx (cards: to order, from the shelf, on order, Order N; "N parts
// aren't counted"; PlannerWindow: Stock piece, custom size + Use, To order / From the shelf / Material used /
// Already cut, "doesn't fit on a … piece", Parts · N), RobotsSwitch.tsx (This robot | Both robots),
// src/app/(app)/robots/[robotId]/page.tsx (the dashboard's Inventory row),
// src/app/(app)/inventory/actions.ts (sendShortagesToOrder messages).
export default tutorial({
  slug: "robot-inventory",
  category: "inventory",
  title: "A robot's inventory and raw-stock planner",
  summary:
    "One page per robot: how much plate and tube to order for the parts still to cut, after the shelf and what's on order, and every shelf item its parts draw from. Robot A and Robot B can be shown together.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "robot inventory",
    "raw stock",
    "raw stock planner",
    "stock planner",
    "nesting",
    "how many sheets",
    "how much aluminum",
    "order plate",
    "order sheets",
    "both robots",
    "plate",
    "tube",
    "box tube",
    "material needed",
    "stock piece",
    "piece size",
    "units covered",
    "items short",
    "send shortages",
    "shortages to order list",
    "what the robot uses",
  ],
  open: { href: "/robots/{robot}/inventory", label: "Open the robot's inventory" },
  help: ["/robots/*/inventory"],
  intro: `Open it from the robot's dashboard: the **Inventory** row (*N items short · covered units*). The page has two parts: **Raw stock** on top and **Items** below.

On a season's Robot A and Robot B, **This robot | Both robots** at the top shows the two together. Until Robot A has all of Robot B's systems, the raw stock of the missing ones is counted twice.

> Anyone can look. Changing a stock piece size, ordering and sending shortages to the Order List need the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Open the robot's inventory",
      body: `On the robot's dashboard, tap the **Inventory** row near the bottom. It already says how many items are short and how many units the shelf covers.`,
      video: "robot-inventory/1",
      shot: "Phone. Robot dashboard: scroll to the Inventory row (“2 items short · 40/46 units covered by the shelf”), tap it; the robot's inventory page opens.",
      phone: true,
    },
    {
      title: "Raw stock: how many pieces to order",
      body: `Each card under **Raw stock** is one material and thickness (or one tube size), for example *6 mm aluminum*. The parts still to cut are laid out on the shelf's pieces first (small offcuts before full ones), then on what's already on order. The big number is what's left **to order**; **Enough** means nothing is.

A part stops counting once its cutting starts. Parts cut at Zivudim or Beth El don't count: they use their own sheets. Parts with no material or no size are listed above the cards as **not counted**.

The layout uses the parts' real outlines (their boxes until the 3D shapes load). Real batches waste a little more, so take the number as the least you need.`,
      video: "robot-inventory/2",
      shot: "PC. Robot inventory page: hover over the Raw stock cards, pointing at a plate card's picture, its number to order and the line under it.",
    },
    {
      title: "Order it",
      body: `On a card with something to order, set the amount with **−** and **+** and press **Order**. It goes to Orders → Released; if a card for that material is there and nobody bought it yet, its amount goes up instead. The card then says how many are on order.

An order adds full pieces of the item's own size to the shelf, so an item with no size asks you to set it first.`,
      video: "robot-inventory/6",
      shot: "PC. On the 6 mm aluminum card press + once, click Order 3; the note “Sent 3 to Orders.” shows and the card changes to “3 on order”.",
    },
    {
      title: "Try another stock piece size",
      body: `Tap a card. Its window shows every piece with its parts, coloured by status, and four numbers: **To order**, **From the shelf**, **Material used** and **Already cut**. Each piece says whether it's on the shelf, on order or to order.

Under **Stock piece**, tap another size (sizes on the shelf say how many there are), or type your own (*600×400*) and press **Use**. The layout and the count follow at once.`,
      video: "robot-inventory/3",
      shot: "PC. Click the 6 mm aluminum card; in the window click another Stock piece size; the pieces re-lay out; type 600x400 and click Use; click one part on a piece so its window opens.",
    },
    {
      title: "Items: what the robot draws from the shelf",
      body: `Under **Items**, each card is a shelf item this robot's parts use, with *covered / needed*: amber when short, green when covered. Tap a card to list its parts (*System › Part*) and how many of each the shelf covers; tap the item's name to open its window.

**Short** shows only the short ones.`,
      video: "robot-inventory/4",
      shot: "Phone. Scroll to Items, tap Short, tap a card to open its parts list, tap the item's name; its window opens.",
      phone: true,
    },
    {
      title: "Send the shortages to the Order List",
      body: `Press **Send shortages to Order List**. Every short COTS part of this robot that isn't ordered yet goes onto the Order List, so whoever orders sees it.`,
      video: "robot-inventory/5",
      shot: "PC. Click Send shortages to Order List; the green note “Sent 3 parts to the Order List.” shows.",
    },
  ],
  tips: [
    "A plate or tube part shows under Raw stock once its material is a Raw Stock item. Set the material in the part's window.",
    "The numbers at the top count units (screws, bearings…), not sheets: plates and tubes are in Raw stock.",
  ],
  troubleshoot: [
    {
      problem: "“No plate, tube or box tube parts yet.”",
      fix: "None of the robot's parts has a Raw Stock item as its material. Give the plate and tube parts their material in their part windows.",
    },
    {
      problem: "“No parts of this robot are linked to inventory yet.”",
      fix: "On a COTS card, use the inventory pill to link the part to a shelf item (or add it to the inventory).",
    },
    {
      problem: "A part “doesn't fit on a … piece”",
      fix: "The part is bigger than the stock piece picked. Pick a bigger **Stock piece**, or type one.",
    },
    {
      problem: "“Nothing to order: the shelf covers every part or it's already on the Order List.”",
      fix: "Nothing is left to send. Check the Order List itself in [Track an order until it's on the shelf](/tutorials/orders/track-orders).",
    },
  ],
  related: ["short-for-season", "change-stock", "item-window"],
});
