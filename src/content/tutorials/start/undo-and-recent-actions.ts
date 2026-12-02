import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/shell/UndoRedo.tsx (buttons, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, this tab's
// stack), src/lib/actions/revert.ts (undoLatest: own part edits of the last day, messages),
// src/components/actions/RecentActions.tsx (boxes, X, Revert in Edit mode, re-apply, In fab / In system),
// src/lib/data/actions.ts (7 days), robot dashboard and system pages, InventoryView.tsx (its Recent actions).
export default tutorial({
  slug: "undo-and-recent-actions",
  category: "start",
  title: "Undo a mistake: Undo, Redo and Recent actions",
  summary:
    "Changed the wrong part? Undo puts back your last change. Recent actions shows what the team changed this week, and admins can revert any of it.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "undo",
    "redo",
    "ctrl z",
    "mistake",
    "wrong part",
    "oops",
    "take back",
    "go back",
    "revert",
    "recent actions",
    "history",
    "who changed",
    "what changed",
    "changed by mistake",
    "re-apply",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot dashboard" },
  steps: [
    {
      title: "Undo your last change",
      body: `Press **Undo** (the curved arrow in the top bar), or \`Ctrl Z\` on a PC. Your newest change to parts goes back, and a message at the bottom says what was undone. Press it again to go one more step back.

Undo only takes back **your own** part changes from the last day. If someone changed the same field after you, it's left alone and the message says so.`,
      video: "undo-and-recent-actions/1",
      shot: "Phone. On a system page, change a part's quantity from 2 to 3; tap Undo in the top bar; the message “Undid Quantity on 1 part.” shows and the quantity is back to 2.",
      phone: true,
    },
    {
      title: "Redo",
      body: `Undid too much? **Redo** (the arrow beside Undo), or \`Ctrl Shift Z\` / \`Ctrl Y\`, puts the undone change back.

Each browser tab keeps its own Undo list, so two open tabs never undo each other's work.`,
      video: "undo-and-recent-actions/2",
      shot: "PC. Right after an undo: click Redo; the quantity goes back to 3; the message “Redid Quantity on 1 part.” shows.",
    },
    {
      title: "See what the team changed: Recent actions",
      body: `**Recent actions** on the robot dashboard shows every page visit where someone changed parts in the last 7 days: who, what status they set, how many parts, how long ago, with the parts' pictures. Tap the title to fold it open.

Tap a box to jump to that page, at the first part that changed. Light blue boxes are **System updates** (a new BOM version from Onshape); they open the system's versions. The **×** hides a box for you only.`,
      video: "undo-and-recent-actions/3",
      shot: "PC. On the robot dashboard, click Recent actions to unfold it; point at one box (name, → status, part count, time); click it so the system page opens with that part highlighted; go back and click × on another box.",
    },
    {
      title: "On a system page and in Inventory",
      body: `A system's page has a **Recent actions** list beside its 3D view. Its title switches between **In fab** (status changes made on To Fab) and **In system** (every change to this system's parts).

Inventory has its own **Recent actions** for shelf items: tap one to open the item.`,
      video: "undo-and-recent-actions/4",
      shot: "PC. On a system page, click the Recent actions title, pick In system; the list changes. Then open Inventory and unfold its Recent actions.",
    },
    {
      title: "Admins: Revert someone's change",
      body: `In **Edit** mode each box has a small round **Revert** arrow beside its ×. It asks **Revert this change?** and then puts back everything that visit changed. Fields someone changed again since are kept, and listed in the message. Reverting a System update puts the system back on the version before it.

Changed your mind? The arrow turns blue: press it again to re-apply the change.`,
      video: "undo-and-recent-actions/5",
      shot: "PC. As an admin in Edit, on the dashboard's Recent actions, click the round Revert arrow on a box, confirm Revert; the message shows and the arrow turns blue; click it again to re-apply.",
    },
  ],
  tips: [
    "Undo and Recent actions cover BOM parts. For inventory stock moves, open the item's history; for changes made by someone's Claude, see [AI logs](/tutorials/team/ai-logs).",
    "Deleted a whole robot, system or item? It's not lost for 30 days: see [Bring back something deleted](/tutorials/team/recently-deleted).",
  ],
  troubleshoot: [
    {
      problem: "“Nothing left to undo.”",
      fix: "You have no part changes from the last day that this tab hasn't undone already. For older changes, ask an admin to revert them from Recent actions.",
    },
    {
      problem: "“Nothing changed: everything was edited again since.”",
      fix: "Someone changed those fields after you, so Undo left their work alone. Fix the part by hand, or talk to whoever changed it (Recent actions shows who).",
    },
    {
      problem: "I don't see Undo in the top bar",
      fix: "Undo is for members on a team. If you're read-only, there's nothing of yours to undo; ask an admin to put you on a team.",
    },
  ],
  related: ["app-tour", "search-and-shortcuts"],
});
