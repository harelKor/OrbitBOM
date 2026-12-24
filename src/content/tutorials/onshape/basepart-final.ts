import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/page.tsx (which form shows where), BasepartForms.tsx
// (SyncBasepartForm, ReplaceBasepartForm), SystemChoice.tsx, LinkAssemblyForm.tsx, PanelHome.tsx,
// BasepartTile.tsx, actions.ts (syncBasepart, replaceBasepart errors), GeometryPicker.tsx,
// src/components/dashboard/ModelToggle.tsx, CLAUDE.md "Basepart and Final".
export default tutorial({
  slug: "basepart-final",
  category: "onshape",
  title: "Start a system from its Basepart (Part Studio)",
  summary:
    "Show a system in 3D while it's still a Part Studio sketch-and-blocks design: sync it as the system's Basepart, swap in its assembly later, then link its Final assembly for the BOM.",
  who: ["cad", "admin"],
  minutes: 4,
  keywords: [
    "basepart",
    "base part",
    "part studio",
    "partstudio",
    "early design",
    "skeleton",
    "master sketch",
    "sync as system basepart",
    "replace as system basepart",
    "robot basepart",
    "basepart vs final",
    "final assembly",
    "two models",
    "basepart final toggle",
  ],
  open: { href: "/robots/{robot}/cad-review?model=basepart", label: "Open the Basepart on the CAD page" },
  help: ["/onshape/panel?kind=partstudio"],
  intro: `Each system can have two 3D models:

- The **Basepart**: the early design, often one Part Studio with the main sketches and blocks. It's for looking and commenting only; it has **no BOM**.
- The **Final**: the real assembly. The system's BOM is read only from its Final (see [Link and sync a system](/tutorials/onshape/sync-system)).

You can start a system from either one and add the other later. On the CAD page a **Basepart | Final** switch flips between them.`,
  steps: [
    {
      title: "Open the panel in the Part Studio",
      body: `In Onshape, open the system's Part Studio in its **workspace** (not a version) and click the **OrbitBOM** icon on the right edge.

A Part Studio that isn't linked yet shows **Sync as system Basepart**: *Shown in the system's Basepart 3D view. The BOM comes later, from its Final assembly.*`,
      video: "basepart-final/1",
      shot: "onshape: an unlinked Part Studio in its workspace; click the OrbitBOM icon on the right edge; the panel opens on the Sync as system Basepart form; end on the form.",
    },
    {
      title: "Pick the robot and the system",
      body: `Pick the **Robot**, then type the **System name** (for example *Intake*). If the robot has a system that so far has only its Final, a **System** list shows too: pick it to give that system its Basepart.

Under **Geometry sketches**, tick the sketches the 3D views should draw (type a name such as *Geometry* and press **Tick** to tick all of them at once). You can change them later from the **Geometry** tile.`,
      video: "basepart-final/2",
      shot: `onshape: in the Sync as system Basepart form, pick the robot, type "Intake" in System name, type "Geometry" in the sketch name box and press Tick; the "N chosen" count goes up; end there.`,
    },
    {
      title: "Press Sync as system Basepart",
      body: `Press **Sync as system Basepart** (it says *Syncing…*). The panel switches to the Basepart's home: the small line on top says *Robot · Basepart*, with the tiles **Update Basepart**, **Comment**, **View CAD** and **Insert**, and a small **Geometry** button beside the name.

The Basepart's 3D shows on the CAD page with **Basepart** picked.`,
      video: "basepart-final/3",
      shot: "onshape: Tutorial Demo document only. With the form filled in, press Sync as system Basepart; wait for the panel to switch to the Basepart home tiles (Update Basepart, Comment, View CAD, Insert); end on the tiles. On the live team document, end with the pointer on the button instead.",
    },
    {
      title: "Later: replace it with the assembly",
      body: `When the design grows into an assembly **in the same Onshape document**, open that assembly and the panel. It offers only **Replace as system Basepart**: *This assembly takes the place of the Basepart Part Studio. Its Geometry sketches stay.*

Check the robot and system shown, then press **Replace as system Basepart**. Comments made on the Basepart stay with it.`,
      video: "basepart-final/4",
      shot: "onshape: Tutorial Demo document only. Open the assembly tab in the same document as the Basepart Part Studio, open the OrbitBOM panel; it shows Replace as system Basepart with the robot · system name; rest the pointer on the button (press it only if Harel OK'd it).",
    },
    {
      title: "Link the Final for the BOM",
      body: `The Final assembly usually lives in its own document. Open it, open the panel and use **Sync it as a system's Final**: pick the robot, then pick the same system in the **System** list (it's listed because it has a Basepart but no Final yet) and press **Sync as system Final**.

From now on the system's BOM comes from the Final; the Basepart stays for 3D and comments.`,
      video: "basepart-final/5",
      shot: "onshape: an unlinked assembly in another document; open the panel; in Sync it as a system's Final pick the robot, open the System list and pick the system that has only its Basepart; rest the pointer on Sync as system Final; end there.",
    },
    {
      title: "Switch between Basepart and Final in 3D",
      body: `On the CAD page (and other 3D views with both), use the **Basepart | Final** switch at the top to flip between the two models. Each has its own comments and its own version tree.`,
      video: "basepart-final/6",
      shot: "PC. /dev/cad-review (or the demo robot's CAD page with both models built): click Basepart in the Basepart | Final switch, wait for the model, click Final again.",
    },
  ],
  tips: [
    "Admins also get **Or sync as robot Basepart** and **Replace as robot Basepart**: a Basepart for the whole robot instead of one system. Only admins can set or change the robot's.",
    "**Update Basepart** on the Basepart's panel home brings later changes into its 3D. See [Update the CAD or the Basepart](/tutorials/onshape/update-cad).",
    "Syncing a Basepart doesn't make parts on the BOM, so it's safe to do early and often.",
  ],
  troubleshoot: [
    {
      problem: "“Open the Part Studio on its workspace (not a version)”",
      fix: "Linking keeps the live workspace. Go back to the document's main workspace in Onshape, reopen the Part Studio and the panel.",
    },
    {
      problem: "“Its Basepart Part Studio isn't in this document”",
      fix: "Replace only works with an assembly in the same document as the Basepart's Part Studio. For an assembly in another document, link it as the system's Final instead.",
    },
    {
      problem: "“Those sketches didn't come through. Reopen the panel.”",
      fix: "The sketch list didn't finish loading. Close and reopen the panel, wait for the sketches to list, then press the button again.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to show it in 3D”",
      fix: "Connect your Onshape account on **Profile** first; without it the Basepart is linked but its 3D can't be read.",
    },
  ],
  related: ["sync-system", "update-cad", "geometry-sketches"],
});
