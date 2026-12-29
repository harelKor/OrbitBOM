import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/insert/ (page.tsx tabs, InsertFromRobot.tsx, ShelfTab.tsx,
// ShelfList.tsx, InsertedHere.tsx), src/app/onshape/panel/insert-actions.ts (who, messages,
// Update), src/lib/onshape/insert.ts, src/app/onshape/panel/page.tsx and PanelHome.tsx (the
// Insert tile / button), CLAUDE.md "Insert".
export default tutorial({
  slug: "insert-parts",
  category: "onshape",
  title: "Insert parts into Onshape from a robot or the shelf",
  summary:
    "Put parts from any robot's systems, or library parts from the shelf, into the Part Studio or assembly you have open in Onshape, at a fixed version, then update them when the source moves on.",
  who: ["cad", "admin"],
  minutes: 4,
  keywords: [
    "insert",
    "insert parts",
    "derived",
    "derive",
    "reuse parts",
    "copy part from another robot",
    "last year robot",
    "library parts",
    "cots model",
    "from shelf",
    "from robot",
    "inserted here",
    "insert instance",
    "update insert",
    "frcdesignlib",
  ],
  help: ["/onshape/panel/insert"],
  intro: `**Insert** works in any Part Studio or assembly, linked or not:

- In a **Part Studio**, the parts come in as one **Derived** feature per source Part Studio and version.
- In an **assembly**, they come in as **instances**.

They always come in at an Onshape **version**, so later edits to the source don't change your design until you choose to update.`,
  steps: [
    {
      title: "Open Insert in the panel",
      body: `Open the Part Studio or assembly in its **workspace** and the **OrbitBOM** panel. On a linked one press the **Insert** tile; on any other, press **⤓ Insert parts from a robot or the shelf** at the bottom.

Insert has three tabs: **From robot**, **From shelf** and **Inserted here**.`,
      video: "insert-parts/1",
      shot: "onshape: a Part Studio in its workspace with the OrbitBOM panel open on its home; press the Insert tile; the Insert page opens on From robot; point at the three tabs; end there.",
    },
    {
      title: "Pick the robot and the version",
      body: `If there's more than one robot, pick it under **Which robot?**. The robot's 3D view opens, each system at its newest CAD update; the line under the buttons says what it shows (*Showing: V12 (CAD update Nov 20)*). A system whose BOM was updated after its CAD, or that only had its BOM updated, shows, and inserts from, its BOM version (*V12 (BOM update Nov 20)*).

- **Basepart | Final** picks which model to take parts from.
- **Whole robot** list: pick a system to isolate it. Its version tree shows below the view: tap a version to insert from it instead. Sub-versions like *V12 v1* can't be inserted: pick a **V…** version.`,
      video: "insert-parts/2",
      shot: "onshape: on From robot, pick the robot under Which robot?; the 3D view loads; open the Whole robot list and pick a system; scroll to its version tree and tap an older V… version; Showing: changes; end there.",
    },
    {
      title: "Pick parts and press Insert",
      body: `Click parts in the 3D view to pick them; click a picked one again to drop it, or drag a box around several. \`Esc\` clears. The list below the view shows each picked part, its system and version (amber when it can't be inserted).

Press **Insert** (or right-click a part → **Insert**). When it's done the panel says what came in, for example *Inserted 3 parts from Intake · Final · V12.*`,
      video: "insert-parts/3",
      shot: "onshape: Tutorial Demo document only. On From robot, click three parts in the 3D view (the list counts them), drop one by clicking it again, press Insert; the green Inserted … note shows and the Derived feature appears in Onshape's feature list. On the live team document, end with the pointer on Insert instead.",
    },
    {
      title: "Or take a library part from the shelf",
      body: `On **From shelf**, the list holds inventory items that have an Onshape part linked (bearings, motors, hubs…). Type in **Search the shelf**, tap the items you want (tap again to drop) and press **Insert**. Each comes in at the newest version of its own Onshape document.`,
      video: "insert-parts/4",
      shot: `onshape: open the From shelf tab; type "bearing" in Search the shelf; tap two items (they turn blue, "2 picked"); rest the pointer on Insert (press it only on the Tutorial Demo document).`,
    },
    {
      title: "Keep inserts up to date (Inserted here)",
      body: `**Inserted here** lists everything OrbitParts put into this tab: what, how many parts, **Derived** or **Instances**, and when. When the source system has a newer version, the row shows **Newer: V13** and an **Update** button.

- In a Part Studio, **Update** moves the Derived feature to that version.
- In an assembly, OrbitParts can't switch instances yet: the panel tells you to right-click each instance in Onshape → **Change version…** and pick the new version.`,
      video: "insert-parts/5",
      shot: "onshape: open the Inserted here tab in a tab that has inserts; point at a row with Newer: V13; rest the pointer on Update (press it only on the Tutorial Demo document).",
    },
  ],
  tips: [
    "Insert reads only OrbitParts' own data until you press **Insert** or **Update**: browsing robots, versions and the shelf costs no Onshape calls.",
    "**Open CAD page ↗** at the top opens the same robot on the CAD page in a new tab, if you need comments or the full version tree.",
    "A version you've never opened might not be kept yet: open it once on the CAD page so it's built, then come back.",
  ],
  troubleshoot: [
    {
      problem: "“Only the CAD Team can insert parts.”",
      fix: "Inserting writes into Onshape documents, so it's for the CAD Team and admins.",
    },
    {
      problem: "“Open the document's workspace (not a version) to insert into it.”",
      fix: "You're looking at an Onshape version, which can't change. Go back to the main workspace and reopen the panel.",
    },
    {
      problem: "“… is a sub-version with no Onshape version to insert from. Pick a version (V…).”",
      fix: "Sub-versions (V12 v1) exist only in OrbitParts. Tap a V… version in the tree, or make one with Update CAD and **Create version** ticked.",
    },
    {
      problem: "“No inventory item has an Onshape part linked yet.”",
      fix: "Shelf items need their Onshape part linked on the item before they can be inserted.",
    },
    {
      problem: "Some parts are listed as skipped",
      fix: "Configured library parts (one part with many lengths or sizes) can't be inserted yet. Insert those through Onshape's own Insert dialog.",
    },
  ],
  related: ["update-cad", "basepart-final", "cad-versions"],
});
