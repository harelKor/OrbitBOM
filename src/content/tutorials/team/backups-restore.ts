import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/settings/BackupsSettings.tsx (Back up now, Download, Restore… window:
// Inventory / BOM, "Also remove what was added since", safety copy "Before a restore"),
// src/lib/storage/restore.ts (RESTORE_SCOPES texts), src/lib/storage/backup.ts.
export default tutorial({
  slug: "backups-restore",
  category: "team",
  title: "Back up and restore the BOM and inventory",
  summary:
    "OrbitParts saves the whole BOM and inventory every night. Download a copy, make one now, or put things back the way they were on an earlier night.",
  who: ["admin"],
  minutes: 3,
  keywords: [
    "backup",
    "backups",
    "back up now",
    "restore",
    "restore backup",
    "restore from backup",
    "download backup",
    "nightly backup",
    "lost data",
    "data gone",
    "everything disappeared",
    "go back to yesterday",
    "disaster",
  ],
  open: { href: "/settings?tab=backups", label: "Open Settings → Backups" },
  help: ["/settings?tab=backups"],
  intro: `A restore changes everyone's data at once. Before you use it for one wrong part, try [Undo or Recent actions](/tutorials/start/undo-and-recent-actions); for something deleted, [Recently deleted](/tutorials/team/recently-deleted).`,
  steps: [
    {
      title: "Open Backups",
      body: `In **Settings** (Edit mode), open the **Backups** tab. Every night the whole BOM and inventory is saved, and the last 30 days are kept. The list shows each copy with its date, time and size, newest first.`,
      video: "backups-restore/1",
      shot: "PC. As an admin in Edit: ☰ → Settings → Backups; the list of nightly copies shows.",
    },
    {
      title: "Back up now, or keep your own copy",
      body: `Press **Back up now** before a big change (a bulk rename, a new season's import): it adds a copy of how things are right now.

**Download** saves any copy as a file on your computer.`,
      video: "backups-restore/2",
      shot: "PC. Backups: click Back up now; a new copy appears at the top; click Download on it (stop before the file save dialog).",
    },
    {
      title: "Restore: choose what goes back",
      body: `Press **Restore…** on the night you want. Tick what to put back:

- **Inventory**: items, stock and stock moves, categories and their fields, materials, bores, places and conditions.
- **BOM**: robots, systems, parts with their status, counts and notes, fab batches with their sheets, times and stickers, merges, file and drawing links, robot issues and pit lists.

Everything changed since then **in what you tick** goes back. Things added since stay, unless you tick **Also remove what was added since**.`,
      video: "backups-restore/3",
      shot: "PC. Click Restore… on yesterday's copy; the Restore from backup window shows; tick BOM, untick Inventory; point at Also remove what was added since and the orange note; click Cancel.",
    },
    {
      title: "Press Restore, and undo it if needed",
      body: `Press **Restore**. First, a copy of how things are **now** is saved, marked **Before a restore** in the list. If the restore was a mistake, restore that copy to get back to where you were.`,
      video: "backups-restore/4",
      shot: "Local test database only. Restore… on a copy, tick Inventory, click Restore; the success note shows and a copy marked Before a restore is at the top of the list.",
    },
  ],
  tips: [
    "A restore only changes OrbitParts: nothing in Onshape is touched.",
    "Copies older than 30 days are dropped; download one now and then if you want a copy of your own that never expires.",
  ],
  troubleshoot: [
    {
      problem: "“No backup yet. The first one is saved tonight, or press Back up now.”",
      fix: "Nothing was saved yet (a new setup). Press **Back up now** to make the first copy.",
    },
    {
      problem: "Restore stays grey",
      fix: "Tick at least one of **Inventory** or **BOM**.",
    },
  ],
  related: ["recently-deleted", "undo-and-recent-actions", "settings-lists"],
});
