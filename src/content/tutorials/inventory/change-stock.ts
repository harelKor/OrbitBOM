import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/ItemCard.tsx (− / +, CountBox "Type the real count",
// PieceStepper "pieces ▾", NewSize "+ New size"), InventoryPopup.tsx (Stepper, Spread / SpreadPanel),
// ItemHistory.tsx (Counted "Set to 12 (was 9)"), src/app/(app)/inventory/actions.ts (adjustStock,
// countStock, editItemPieces), src/lib/inventory/moves.ts.
export default tutorial({
  slug: "change-stock",
  category: "inventory",
  title: "Take, add and count stock",
  summary:
    "Keep the shelf's numbers true: − when you take something, + when you put something back or it arrives, and type the real count after counting. Plates, tubes and shafts count in pieces.",
  who: ["build", "cad"],
  minutes: 3,
  keywords: [
    "take",
    "took",
    "used",
    "use one",
    "minus",
    "plus",
    "lower stock",
    "add stock",
    "stock count",
    "count",
    "recount",
    "wrong number",
    "fix the count",
    "pieces",
    "cut a piece",
    "offcut",
    "leftover",
    "half a sheet",
    "sheet",
    "plate",
    "tube",
    "shaft",
    "length",
    "spread",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  intro: `Every time something leaves or comes back to the shelf, change its count on the spot. The whole team sees the new number at once, and each change is kept in the item's **History**.

> − / + and typing a count need the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Tap − when you take one, + when you add one",
      body: `Find the item (search or its category). On its card, the big red **−** takes one off and the green **+** adds one. Each tap saves right away; you don't need to press anything else.

The same − / + are in the item's window, in **List** rows and in **Table** rows.

Taking it for a system or a team? Press **Take** beside the name instead: it also says who it's for, so orders stay right.`,
      video: "change-stock/1",
      shot: `Phone. Inventory: type "608" in the box, tap − twice on the bearing card (count goes 10 → 8), tap + once (→ 9).`,
      phone: true,
    },
    {
      title: "Counted them all? Type the real number",
      body: `Tap the count itself (the number with the dotted line), type how many are really there, and press Enter or tap away. OrbitParts saves the difference as a *Counted* change, so History shows, for example, *Set to 12 (was 9)*.

Type only what's in the drawer. When systems have some of the item, **Which of these did you count?** opens, already answered: units that arrived and nobody took are in the drawer, so they're part of your number; units taken or in the robot aren't, so they're added to it. 6 in the drawer and 4 in the robot is saved as 10. Change a tick if it's wrong (**One by one** shows each system), then press **Save**.

Use this after a stock check instead of tapping + many times.`,
      video: "change-stock/2",
      shot: "Phone. On a card, tap the count 9, type 12, tap away; the card shows 12. Open the item, open History: “Set to 12 (was 9)”.",
      phone: true,
    },
    {
      title: "Plates, tubes and shafts: pieces",
      body: `Raw Stock is counted in **pieces of a sheet** or lengths: *1 ¾* means one whole sheet and three quarters of another. On such a card, tap **pieces ▾** beside the count. A list of sizes opens:

- **−** takes one piece of that size, **+** puts one back.
- To add a size that isn't listed (a 430 mm tube offcut, a 200 × 150 plate), type it in **+ New size** and press **Add**.`,
      video: "change-stock/3",
      shot: "Phone. An aluminum plate card: tap pieces ▾, tap − on ½; then type 200 and 150 in + New size and tap Add; the list shows the new size.",
      phone: true,
    },
    {
      title: "Tidy the pieces in the item window: Spread",
      body: `Open the item and tap **Spread** beside the count. Every size is listed, biggest first, with − count +:

- Tap a size's count to type how many pieces of it there are.
- The pencil changes a size (a piece was cut shorter); **✕** removes it.
- **+ Length** (or **+ Size** for plates) adds a new size.`,
      video: "change-stock/4",
      shot: "PC. Open a box-tube item, click Spread, click a row's count and type 2, use the pencil to change 600 to 550, add + Length 300.",
    },
    {
      title: "Check what happened: History",
      body: `At the bottom of the item's window, tap **History**. It lists every change, newest first, with who did it and when: taken, received, counted, moved to another place, edited, and its past orders.`,
      video: "change-stock/5",
      shot: "Phone. In an item window, tap History; scroll the list showing a Counted line and a Received line.",
      phone: true,
    },
  ],
  tips: [
    "Two people tapping − on the same item at the same time both count: taps are saved as steps, not as a new total.",
    "An item kept in several conditions asks which one you take from when you tap − (see [Conditions and variants](/tutorials/inventory/conditions-variants)).",
    "The drawer is empty but the count says otherwise? Open the item and press **We're out**: the count goes to 0 and more is ordered.",
    "**Take** works at 0 too: it asks how many are really there first.",
    "Took a lot by mistake? Typing the real count fixes it in one go.",
  ],
  troubleshoot: [
    {
      problem: "“Couldn't save: …” after a tap",
      fix: "The phone lost the connection, so the change was undone on screen. Wait for the signal (the offline bar goes away) and tap again.",
    },
    {
      problem: "− is grey",
      fix: "The count is already 0, or the item has no whole piece left to take. Type the real count if the shelf actually has some.",
    },
    {
      problem: "The count went back to the old number after I typed one",
      fix: "It only takes a number, 0 or more. For sheets, write fractions like *1 3/4*. Anything else is dropped: tap the count and type it again.",
    },
    {
      problem: "There are no − / + buttons",
      fix: "You're read-only until you're on a team. Ask an admin to put you on one in **Members**.",
    },
  ],
  related: ["item-window", "conditions-variants", "browse-inventory"],
});
