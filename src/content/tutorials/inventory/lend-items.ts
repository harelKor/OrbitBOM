import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/lending/ (LendingView.tsx: the page, cards and tiles; LendWindow.tsx: the window,
// custom parts; share.ts; giveBack.ts; LendingBox.tsx), src/app/(app)/inventory/lending/ (page.tsx, pick/page.tsx,
// actions.ts), src/components/inventory/InventoryView.tsx (picking), ItemCard.tsx (the lent / borrowed tag),
// TakeWindow.tsx (+ New team, + New project, + Else), src/lib/inventory/lends.ts, src/lib/push/events.ts (overdue).
export default tutorial({
  slug: "lend-items",
  category: "inventory",
  title: "Lend items, borrow, and get them back",
  summary: "Write down what leaves the shelf for another team or one of our projects, and what other teams lend us. The counts follow by themselves, and nothing is forgotten.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "lend",
    "lent",
    "lending",
    "lent items",
    "loan",
    "borrow",
    "borrowed",
    "borrow from another team",
    "give to another team",
    "other team",
    "lend to project",
    "return",
    "give back",
    "return date",
    "overdue",
    "who has it",
    "custom part",
    "share on whatsapp",
    "whatsapp",
  ],
  open: { href: "/inventory/lending", label: "Open Lent items" },
  help: ["/inventory/lending", "/inventory/lending/pick"],
  intro: `**Lent items** is in the left panel under **Stock & orders**, and in a box at the bottom of **Inventory**. Each card is one lend: who has it, since when, and until when.

> Everyone can look and share. Lending and taking back need the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Pick what goes",
      body: `Press **Lend to team**, or **Lend to project** for one of our own projects. The shelf opens: search, open a category or use **Scan**, and tap each item that goes. **+** on a card takes more of the same one.

The bar at the bottom counts what you picked. Press **Next**.

Only what's free on the shelf can go. What the robots' systems hold stays, and so do sheets cut into pieces and PC stations.`,
    },
    {
      title: "Say who takes it, and until when",
      body: `Write the **Team number or name**, or pick a project (**+ New project** lets you type a new name). Then:

- **Lent on** is today; change it if it went earlier.
- **Return by** is worth filling in: after that day the card turns red, and members with notifications on get a reminder.
- **In contact with the team** is the member to ask about it. For a project it's **Who has it**.
- **Add note** is for anything else.

Press **Confirm**. The items leave the shelf's count, and each one wears a **lent** tag in Inventory that opens this lend.`,
    },
    {
      title: "Not on the shelf? + Custom part",
      body: `Some things aren't in Inventory, like a motor that already has its pinion. While you pick, press **+ Custom part** in the bottom bar: write its name, how many, and add a picture if you can.

It's on the lend by name only and changes no count. Tap its picture later to add or change it.`,
    },
    {
      title: "Open a lend, add to it, or fix it",
      body: `Tap a card to open it. Each item shows how many are out.

- **Add items**, the big **+**, picks more for the same lend.
- **×** on an item takes it off the lend, and it goes back on the shelf.
- The pencil on the card changes the name, the dates, the note and the contact. **Delete** there removes the whole lend, after what's still out goes back on the shelf.`,
    },
    {
      title: "It came back: Return",
      body: `Open the card and press **Return** on the item. If more than one went, type how many came back; the rest stays out. The shelf's count goes up again.

Everything came back? Press the pencil, then **Return all**. The card moves to **Returned** at the bottom of the page.

Returned by mistake? Open it there and press **Back to lent**.`,
    },
    {
      title: "Another team lends us something",
      body: `Press **Lend to us**. Tap what they're lending and set how many. Something our shelf has never had? Press **+ New item** and fill in its card. Then **Next**, the team's name, and **Give back by**.

The items come onto our shelf with a yellow **borrowed** tag, so nobody forgets they aren't ours. The card is under **Borrowed from teams**.

When they go home, press **Give back**. An item that was added only for this borrow and is back to 0 asks whether to keep it at 0 or delete it.`,
    },
    {
      title: "Send a message about it",
      body: `Open the card and press **Share**. It makes a short message: the team, the dates and what's still out. A phone opens its share list, so you can send it on WhatsApp. On a computer it's usually copied, and you paste it.`,
    },
    {
      title: "One item only? Take",
      body: `When you're already on an item, **Take** is quicker. Under **What for** pick a team, **+ New team** or **+ New project**. **+ Else** is for something that isn't a team, like a school open day: its card here wears an **In use** tag and is returned the same way.`,
    },
  ],
  tips: [
    "Write it down before the box leaves the shop. Afterwards nobody remembers how many went.",
    "A project's card is green, one from another team says **Lent to us**, and one past its return date has a red frame.",
  ],
  troubleshoot: [
    {
      problem: "I can't pick as many as the card says are on the shelf",
      fix: "The rest belongs to the robots' systems, so it isn't free to lend. If the count itself is wrong, fix it in Inventory first.",
    },
    {
      problem: "“None of those items has anything on the shelf to lend.”",
      fix: "Their count is 0. Count what's really in the drawer, fix it in Inventory, and lend again.",
    },
    {
      problem: "After Give back: some “weren't on the shelf, so they're still on the borrow”",
      fix: "Our count has fewer than we owe: some were used or taken. Find them, fix the count, and press **Give back** again for the rest.",
    },
    {
      problem: "“There's none of it on the shelf to lend again.”",
      fix: "**Back to lent** takes it off the shelf again, and the count there is 0. Fix the count in Inventory first.",
    },
  ],
  related: ["change-stock", "item-window", "scan-item", "pit-packing"],
});
