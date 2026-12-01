import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/settings/RecentlyDeleted.tsx (list, Bring back, admins only),
// src/lib/trash.ts (KEEP_DAYS, what goes with each kind), SettingsView.tsx (tab).
export default tutorial({
  slug: "recently-deleted",
  category: "team",
  title: "Bring back something deleted",
  summary:
    "Deleted robots, systems, manual parts and inventory items stay in Settings → Recently deleted for 30 days, with everything that went with them. An admin can bring them back.",
  who: ["admin"],
  minutes: 1,
  keywords: [
    "recently deleted",
    "deleted",
    "undelete",
    "bring back",
    "recover",
    "trash",
    "recycle bin",
    "deleted by mistake",
    "deleted robot",
    "deleted system",
    "deleted item",
    "deleted part",
  ],
  open: { href: "/settings?tab=deleted", label: "Open Recently deleted" },
  help: ["/settings?tab=deleted"],
  steps: [
    {
      title: "What lands here",
      body: `Deleting is never instant and final. These go to **Recently deleted** for 30 days:

- a **robot** or a **system** (deleted by an admin from its settings);
- a **part** added by hand (a manual part);
- an **inventory item** (any team member can delete one from Inventory).

The delete window says so: *It stays in Settings → Recently deleted for 30 days.*`,
      video: "recently-deleted/1",
      shot: "PC. As an admin in Edit, delete a test inventory item from Inventory (confirm the window); then open Settings → Recently deleted and point at its new row.",
    },
    {
      title: "Open Recently deleted",
      body: `In **Settings** (Edit mode), open the **Recently deleted** tab. It lists what was deleted in the last 30 days: its name, what it was (**Robot**, **System**, **Part**, **Inventory item**), when, who deleted it, and how many rows went with it.

A robot takes its systems and parts with it, with their history, versions and files; an item takes its stock moves and its links to parts.`,
      video: "recently-deleted/2",
      shot: "PC. As an admin in Edit: Settings → Recently deleted; the list shows a deleted system and an inventory item with their kind tags, time, name and row counts.",
    },
    {
      title: "Press Bring back",
      body: `Press **Bring back** on the row. It all comes back the way it was, with everything that went with it, and the row leaves the list.`,
      video: "recently-deleted/3",
      shot: "PC. Click Bring back on the inventory item; it reads Bringing back… then the success note shows and the row is gone; open Inventory to show the item is back.",
    },
  ],
  tips: [
    "After 30 days a deleted thing is gone for good. After that, only a [backup](/tutorials/team/backups-restore) from before the delete can bring it back, and backups are kept 30 days too.",
  ],
  troubleshoot: [
    {
      problem: "“Nothing deleted in the last 30 days.”",
      fix: "Nothing was deleted lately, or it was more than 30 days ago. Check the nightly backups instead.",
    },
    {
      problem: "There's no Bring back button",
      fix: "Only admins can bring something back. Ask one, and tell them the row's name and time.",
    },
  ],
  related: ["backups-restore", "undo-and-recent-actions"],
});
