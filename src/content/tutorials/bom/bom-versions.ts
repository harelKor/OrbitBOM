import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/versions/VersionsWindow.tsx (VersionBox: Current / Latest, counts,
// Revert / Back to latest, sync capability), UpdateSystem.tsx (Back to latest (V…), Last committed),
// VersionTag.tsx (Up to date pill, Outdated window → Update), PartVersionsWindow.tsx (Part versions,
// Fab badge, Update fab version), src/app/(app)/versions-actions.ts (revertToVersion: sync),
// src/components/actions/RecentActions.tsx (system updates open Versions).
export default tutorial({
  slug: "bom-versions",
  category: "bom",
  title: "BOM versions: see what changed, revert, back to latest",
  summary:
    "Every Update System that was committed is a version of the system's BOM (V1, V2…). See what each one added, changed or removed, put the system back on an older version, and bring single parts up to date.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "versions",
    "version history",
    "bom version",
    "history",
    "what changed",
    "changes",
    "revert",
    "revert system",
    "roll back",
    "go back to old version",
    "back to latest",
    "outdated",
    "up to date",
    "part versions",
    "fab version",
    "changed after release",
    "update in shop fab",
    "changed tag",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot, then a system" },
  help: ["window:versions"],
  intro: `Each time the CAD Team commits an update from Onshape, the system gets a new **version**, named like *V7* (and on Onshape a matching *V7 BOM release*). Versions let anyone see what changed and when, and let the CAD Team undo a bad update without touching Onshape.

> Getting changes from Onshape is in [Link and sync a system from Onshape](/tutorials/onshape/sync-system). Reverting is for the CAD Team and admins.`,
  steps: [
    {
      title: "Open Versions",
      body: `On a system page, press **Versions** beside the system's name. The window lists every version, newest first: its label, its name, when, and who committed it, with how many parts were **modified**, **added** and **removed**.

The version the system is on now is marked **Current**.`,
      video: "bom-versions/1",
      shot: "PC. System page: click Versions; the window lists V3, V2, V1 with counts; point at the Current tag.",
    },
    {
      title: "See what a version changed",
      body: `Tap a version to unfold it: each part it touched, with its change. Tap a part to see it **before** and **after** side by side.

The first version says *The parts as they were before version control* when the system existed before versions did.`,
      video: "bom-versions/2",
      shot: "PC. Versions window: click V3 to unfold it, click one Modified part to show its before / after pictures; fold it.",
    },
    {
      title: "Revert to an older version (CAD Team and admins)",
      body: `Press **Revert** on an older version and confirm. The system's parts go back to how they were in that version; Onshape isn't changed.

The newer version stays at the top marked **Latest**, and the Versions button shows **Outdated**. To undo the revert, press **Back to latest** (in the window, or **Back to latest (V…)** at the top of the page).`,
      video: "bom-versions/3",
      shot: "PC as CAD. Versions window: click Revert on V2, confirm; V3 is marked Latest and the button reads Outdated; then click Back to latest.",
    },
    {
      title: "A part's own tag: Up to date or Outdated",
      body: `On a system page, each card has a small version tag on its picture. The blue one (*V7*) means the part is up to date; tap it to see the version the part last changed in.

A red **Outdated** tag means the part missed an update (its change wasn't committed with the others, or a revert held it back). Tap it: **Missed update** opens that change, and CAD members press **Update** to bring just this part up to date.`,
      video: "bom-versions/4",
      shot: "PC. System page: click a blue V3 tag on a card (popover shows Last updated), then click a red Outdated tag; the Outdated window shows Missed update and Update.",
    },
    {
      title: "One part's history and its fab version",
      body: `In a part window, **Versions** shows only the versions that changed that part, each with before and after. A **Fab: V…** tag beside the name says which version Shop Fab makes it from: releasing a part locks its version, so later CAD changes don't surprise the shop (while it's on Shop Fab, its card there and on the BOM shows a red **Changed** tag, the part window a red **Changed after release** box, and the top of Shop Fab lists it). Tap **Changed** or use the box: **Update in Shop Fab** gives Shop Fab the latest version; the part keeps its status. When someone updates a part from outside Shop Fab, Shop Fab shows who and when until you close it with ×.`,
      video: "bom-versions/5",
      shot: "PC as CAD. Open a released part with a Changed tag: point at Fab: V2 by the name and the red Changed after release box, click Versions (Part versions window), close, click Update in Shop Fab; the box goes.",
    },
  ],
  tips: [
    "Committed updates show as light blue boxes in **Recent actions**: tap one to open Versions.",
    "To undo a single edit you made (a status, a material), use **Undo** in the top bar (`Ctrl Z`) instead of a revert. Revert is for a whole update from Onshape.",
  ],
  troubleshoot: [
    {
      problem: "“No versions yet. Update system checks Onshape for the first one.”",
      fix: "Nothing was committed for this system yet. A CAD member runs **Update System**: see [Link and sync a system from Onshape](/tutorials/onshape/sync-system).",
    },
    {
      problem: "The Revert buttons are missing",
      fix: "Reverting is for the CAD Team and admins.",
    },
    {
      problem: "“The CAD Team updates parts from Onshape.”",
      fix: "Shown in an Outdated window to members outside the CAD Team: ask a CAD member to press Update.",
    },
  ],
  related: ["sync-system", "part-window", "system-bom"],
});
