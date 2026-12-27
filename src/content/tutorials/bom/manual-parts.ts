import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/ManualPartDialog.tsx (Add Manual Part), MergeBar.tsx (Merge, the
// different-names warning), PartCard.tsx (MergedBadge → Unmerge, EditMenu → Delete part),
// BomView.tsx (toolbar for manage, or shape on a system page), PartDetails.tsx (Delete part),
// src/components/shell/mode.ts (shape).
export default tutorial({
  slug: "manual-parts",
  category: "bom",
  title: "Add manual parts and merge rows",
  summary:
    "Put a part on the BOM that isn't in Onshape (glue, a cable, a spare), and merge rows that are really the same part into one card with the summed quantity.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: [
    "manual part",
    "add part",
    "add manual part",
    "part not in onshape",
    "extra part",
    "merge",
    "merge parts",
    "combine parts",
    "duplicate parts",
    "same part twice",
    "unmerge",
    "split merged",
    "delete manual part",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot, then a system" },
  intro: `Most parts come from Onshape. Two tools on a system page fix the rest:

- **Manual part** adds a part by hand.
- **Merge parts** turns several rows that are the same part into one.

> Both are in the bar above the parts, for the CAD Team and admins.`,
  steps: [
    {
      title: "Add a manual part",
      body: `On the system page right-click the parts (on a phone, tap **⋯** at the end of the bar above them) and pick **Manual part**. In the **Add Manual Part** window fill in:

- **Part name** (needed). It also searches as you type, like the box on Inventory: tap an item **On the shelf** and the part is that item, bought and linked, and only the quantity is left to set. Not on the shelf? Pick a product from the shops, or press **Search the web**: it's added to the inventory and becomes the part. For a part of your own just type its name.
- The **quantity**.
- **Material** (optional): the same list as a part's material.
- **Process 1** and **Process 2** (optional): the machines, or **COTS (bought)**.

Press **Save**. The part shows with the others: an inventory item with its own name and picture (tap the name to open the item), any other part marked *Manual part* where its picture would be.`,
      video: "manual-parts/1",
      shot: `PC as CAD. System page: click + Manual part, type "Zip ties" as the part name, quantity 20, Process 1 → COTS (bought), Save; the new card shows 'Manual part'.`,
    },
    {
      title: "Merge rows that are the same part",
      body: `Right-click the parts (on a phone, tap **⋯** at the end of the bar above them) and pick **Merge parts**, then tap two or more cards. The bar shows how many you picked and their **total quantity**. Type the merged part's name (or keep the one suggested) and press **Merge**.

If the names differ, a window lists them and asks you to check they really are the same part; press **Merge anyway** if so.`,
      video: "manual-parts/2",
      shot: "PC as CAD. System page: click Merge parts, tap two '608 bearing' cards (bar shows total quantity 8), press Merge; one card with '⧉ Merged · 2' remains.",
    },
    {
      title: "Work with a merged card, or unmerge it",
      body: `A merged card has a **⧉ Merged · N** tag. Its status, material and counts change all its rows together, and counted pieces are spread over them.

Tap the tag and press **Unmerge** to put each row back on its own card, with its own status and counts.`,
      video: "manual-parts/3",
      shot: "PC. Click the ⧉ Merged · 2 tag on a card; the popover explains it; click Unmerge; two cards are back.",
    },
    {
      title: "Delete a manual part (admins)",
      body: `Only manual parts can be deleted; Onshape parts leave the BOM when they leave the assembly. An admin opens the card's **⋮** menu (or the part window) and presses **Delete part**. It stays in Settings → Recently deleted for 30 days.`,
      video: "manual-parts/4",
      shot: "PC as admin. Manual part card: open its ⋮ menu, click Delete part, confirm; the card goes.",
    },
  ],
  tips: [
    "Picking for Merge works like Bulk edit: tap cards, or drag a box across them.",
  ],
  troubleshoot: [
    {
      problem: "Merge stays grey",
      fix: "Pick two or more parts.",
    },
    {
      problem: "I don't see Manual part or Merge parts",
      fix: "They're in the right-click menu (⋯ on a phone) of a system page (not the robot dashboard), for the CAD Team and admins. Merge parts hides in the Kanban view: switch to Cards or List.",
    },
  ],
  related: ["bulk-edit", "system-bom", "part-window"],
});
