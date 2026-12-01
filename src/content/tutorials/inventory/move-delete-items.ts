import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/InventoryView.tsx (long press → "N selected" bar with Edit / Move /
// Delete, box select, "Category: keep", "Keep location" / "No location", "✓ Confirm move", Select all,
// Cancel, the delete question; Edit mode's toolbar: Import spreadsheet, Export spreadsheet, Move,
// Delete behind ⋮ on phones), src/components/ui/useBoxSelect.ts, InventoryPopup.tsx (pencil → Delete),
// src/app/(app)/inventory/actions.ts (bulkMoveItems, bulkDeleteItems messages), src/lib/trash.ts,
// src/components/shell/mode.ts ("discard": every team).
export default tutorial({
  slug: "move-delete-items",
  category: "inventory",
  title: "Move, edit or delete items",
  summary:
    "Tidy the shelf in bulk: hold an item to select it, add more with taps or a drag, then move them to another category or place, edit one, or delete them. Deleted items can come back for 30 days.",
  who: ["build", "cad"],
  minutes: 2,
  keywords: [
    "move items",
    "move several",
    "bulk move",
    "change category",
    "wrong category",
    "recategorize",
    "select",
    "select all",
    "long press",
    "hold",
    "delete item",
    "delete from inventory",
    "remove item",
    "trash",
    "recently deleted",
    "restore item",
    "undelete",
    "duplicate",
    "edit",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  intro: `Any team member can tidy the inventory: move items to another category or place, and delete the ones the shop doesn't have any more. A deleted item isn't gone: an admin can bring it back from **Settings → Recently deleted** for 30 days.`,
  steps: [
    {
      title: "Hold an item to start selecting",
      body: `Press and hold any card or row for a moment. It gets a tick and a bar appears at the bottom: *1 selected* with **Edit**, **Move** and **Delete**.

Tap more items to add them. To grab many at once, hold and then drag across them (or drag with the mouse on a PC): every item the box touches is added. **Select all** takes every item on screen; **Cancel** (or \`Esc\`) stops.`,
      video: "move-delete-items/1",
      shot: "Phone. On a category page, hold a card until it's ticked and the bar shows 1 selected; tap two more cards; hold again and drag across a row of cards; the count goes up.",
      phone: true,
    },
    {
      title: "Move them to another category or place",
      body: `Press **Move**. Two menus appear in the bar:

- **Category: keep** → pick a new category, or leave it.
- **Location: keep** → pick a new place on the shop map, or **No location**.

Press **✓ Confirm move**. A note says *Moved N items.*`,
      video: "move-delete-items/2",
      shot: "Phone. With 3 selected, tap Move, pick Spacers in the category menu, tap the location button and choose a drawer on the map; tap ✓ Confirm move; “Moved 3 items.” shows.",
      phone: true,
    },
    {
      title: "Edit one item",
      body: `With exactly one item selected, **Edit** opens its window straight on the full form: name, category, specs, quantity, place, condition, photo and store links. Press **Save**.

You can also open any item and tap its pencil.`,
      video: "move-delete-items/3",
      shot: "Phone. Hold one card, tap Edit; the item window opens on its form; change the name and tap Save.",
      phone: true,
    },
    {
      title: "Delete the ones that are gone",
      body: `Select the items and press **Delete**. OrbitParts asks first, and warns you when some are linked to robot parts (those parts stop drawing from the shelf). Press **Delete** again to confirm.

To delete one item from its window: tap the pencil, then **Delete** at the bottom of the form.`,
      video: "move-delete-items/4",
      shot: "PC. Select two items, click Delete; the question “Delete 2 items from the inventory?” shows; click Delete; the note says they can be brought back from Settings → Recently deleted.",
    },
  ],
  tips: [
    "Two items that are really the same thing? Add the count of one to the other with **+** (or type the total), then delete the extra one.",
    "Admins in Edit mode also have a toolbar with **Import spreadsheet**, **Export spreadsheet**, **Move** and **Delete** (behind **⋮** on a phone).",
    "Restoring from **Settings → Recently deleted** is an admin's job; see [Bring back something deleted](/tutorials/team/recently-deleted).",
  ],
  troubleshoot: [
    {
      problem: "Holding a card opens it instead of selecting it",
      fix: "Hold a little longer without moving your finger. Read-only members can't select: ask an admin to put you on a team in **Members** first.",
    },
    {
      problem: "**Edit** is grey",
      fix: "Edit works on one item at a time. Untick the others.",
    },
    {
      problem: "**✓ Confirm move** is grey",
      fix: "Pick a new category or a new place first: with both on *keep* there's nothing to move.",
    },
    {
      problem: "I deleted the wrong item",
      fix: "Ask an admin to restore it from **Settings → Recently deleted** (within 30 days).",
    },
  ],
  related: ["shop-map", "browse-inventory", "item-window"],
});
