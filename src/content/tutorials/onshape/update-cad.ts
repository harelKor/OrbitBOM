import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/UpdateTile.tsx (Update system window: Update BOM | Update CAD),
// useModelUpdate.tsx (tile texts, notes), BasepartTile.tsx, src/components/versions/CadCommitWindow.tsx
// (chips, Create version, sub-versions), src/app/(app)/versions-actions.ts (checkCad / commitCad
// messages), src/components/review/VersionTree.tsx (sub-version branch), src/config/callCosts.ts.
export default tutorial({
  slug: "update-cad",
  category: "onshape",
  title: "Update the CAD or the Basepart",
  summary:
    "Bring the newest Onshape design into the CAD page's 3D and its version tree, without touching the BOM: Update CAD for a system's Final, Update Basepart for its Basepart.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: [
    "update cad",
    "update basepart",
    "cad update",
    "commit cad",
    "commit basepart",
    "sub version",
    "subversion",
    "v12 v1",
    "create version",
    "onshape version",
    "refresh 3d",
    "3d out of date",
    "old 3d",
    "cad version tree",
    "changed count added removed",
    "moved parts",
  ],
  help: ["window:cad-commit"],
  intro: `**Update BOM** changes what the Build Team makes. **Update CAD** only moves the **3D views and the CAD page's version tree** to the design as it is now, so the CAD Team and mentors can look at it and comment, while the BOM stays as it was.

> The BOM pages keep showing the BOM's own version of each system until the next Update BOM. Only the CAD page shows a CAD update before that.`,
  steps: [
    {
      title: "Press Update system, then Update CAD",
      body: `In the system's Final assembly, open the **OrbitBOM** panel and press **Update system**. In the window that opens, press **Update CAD** (*See what changed, then move the 3D views and the CAD version tree to now*).

The tile says *Checking Onshape for changes…* while OrbitParts compares the assembly with the last CAD update.`,
      video: "update-cad/1",
      shot: "onshape: on a linked system's panel home, press Update system; the window with Update BOM and Update CAD opens; hover Update CAD until its cost popup shows; end there (press it only on the Tutorial Demo document).",
    },
    {
      title: "Look through what changed",
      body: `The **Commit window** lists every part that's different. In the OrbitParts extension the colour beside each one is its colour on Onshape's own model:

- **Changed**: its shape changed.
- **Count**: only how many there are changed (×4 → ×6).
- **Added** / **Removed**: new in the assembly, or gone from it.

Parts that are the same but sit somewhere else are one line, *6 parts only moved*: press it for their names. A whole system that was shifted says *Everything moved 50 mm together*. You can commit when parts only moved, too.

Tap a row to see it: on the model itself in the extension, as **Before → After** in 3D elsewhere. Tap a view to open it full screen, with measuring, the section view and a **Before | After** switch.

Under the list are the **new interferences**, the deepest first (tap one to see the two parts), and how much the weight changed. They only warn: you can commit anyway.

A red **In Shop Fab now** band means the part is being made right now: tell the shop before you commit.`,
      video: "update-cad/2",
      shot: "onshape: Tutorial Demo document only (a CAD change waiting). After Update CAD, the Commit window opens; point at the list, tap one Changed row to show Before → After, turn the After preview a little; end there.",
    },
    {
      title: "New Onshape version, or a sub-version",
      body: `Choose how this update is saved:

- **Create version** ticked: OrbitParts makes a new Onshape version of the design. Type a **Version name (optional)**, or leave it for the next V number.
- **Create version** off (the default): it becomes a **sub-version** of the newest Onshape version, like *V12 v1*, then *V12 v2*. No new Onshape version is made, which keeps Onshape's version list short.`,
      video: "update-cad/3",
      shot: "onshape: Tutorial Demo document only. In the Commit window, point at Create version (off) and its note about V12 v1, tick it, show the Version name box appear, untick it again; end there.",
    },
    {
      title: "Commit CAD",
      body: `Press **Commit CAD**. It's all or nothing: every change in the list is taken.

The tile then shows *Updating the 3D views…* while the 3D model and pictures are rebuilt in your browser. Keep the panel open until it says something like *CAD updated as V12 v1. 3D views updated (9 Onshape calls).*`,
      video: "update-cad/4",
      shot: "onshape: Tutorial Demo document only, with Harel's OK. Press Commit CAD; the window closes, the tile shows Updating the 3D views… then the CAD updated as … note; end on the note. Otherwise end with the pointer on Commit CAD.",
    },
    {
      title: "Find it in the version tree",
      body: `On the CAD page, the system's version tree now has the update on top. A sub-version shows as a small branch off its version (*V12 v1* under *V12*). Tap it to see the robot as it was then; its **⋮** menu opens this Commit window again to read.`,
      video: "update-cad/5",
      shot: "PC. Demo robot's CAD page, a system isolated, version tree open: point at the newest entry and its V12 v1 branch, tap it so the 3D shows that version, open its ⋮ menu and pick Commit window; the read-only window shows; close it.",
    },
    {
      title: "On a Basepart: Update Basepart",
      body: `A Basepart has no BOM, so its panel home has **Update Basepart** instead. It works the same way: a Commit window, **Create version** or a sub-version, then **Commit Basepart**.`,
      video: "update-cad/6",
      shot: "onshape: on a Basepart's panel home (Robot · Basepart on top), hover Update Basepart until its cost popup shows; end there (press it only on the Tutorial Demo document).",
    },
  ],
  tips: [
    "Hover (or hold on a phone) **Update CAD** and **Commit CAD** to see roughly how many Onshape calls they use. A Part Studio that didn't change costs nothing.",
    "Nothing changed? The window says *No part changed since the last update*. Tick **Create version** if you only want an Onshape version of this moment.",
    "If the 3D update fails after a commit, the commit is still saved. Open the CAD page: it builds what's missing there.",
  ],
  troubleshoot: [
    {
      problem: "“Connect your Onshape account first (Profile → Connect Onshape).”",
      fix: "Update CAD runs on your own Onshape account. Connect it on **Profile**, then press Update system again.",
    },
    {
      problem: "“The update didn't get an answer. Check the connection and try again.”",
      fix: "The site or Onshape didn't answer in time. Check your internet, wait a minute and press the tile again. Nothing was half saved.",
    },
    {
      problem: "“… The 3D views didn't update: …”",
      fix: "The CAD update is saved but the 3D rebuild stopped (often the day's Onshape calls ran out). Try again later, or open the CAD page, which finishes the model.",
    },
    {
      problem: "“Onshape is getting too many requests right now”",
      fix: "That's Onshape's own short limit, not the team's budget. Wait a minute and try again.",
    },
  ],
  related: ["sync-system", "basepart-final", "cad-versions", "onshape-calls"],
});
