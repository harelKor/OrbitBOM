import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/ (page.tsx, LinkAssemblyForm, SystemChoice, PanelSignIn, UpdateTile,
// actions.ts linkAssembly), src/app/onshape/connect/page.tsx (typed code), src/lib/panelSession.ts (60 days),
// src/components/versions/CommitWindow.tsx, UpdateSystem.tsx, src/app/(app)/profile/page.tsx.
export default tutorial({
  slug: "sync-system",
  category: "onshape",
  title: "Link and sync a system from Onshape",
  summary:
    "Turn an Onshape assembly into a system's BOM, then bring every later CAD change into OrbitParts with Update system. Everything happens in the OrbitBOM panel inside Onshape.",
  who: ["cad", "admin"],
  minutes: 4,
  keywords: [
    "sync",
    "syncing",
    "link assembly",
    "connect assembly",
    "pull from onshape",
    "import from onshape",
    "update bom",
    "update system",
    "new system",
    "create system",
    "final assembly",
    "commit changes",
    "changes waiting in onshape",
    "onshape panel",
    "orbitbom panel",
    "bom release",
  ],
  open: { href: "/profile", label: "Connect Onshape on your profile" },
  help: ["/onshape/panel", "/onshape/connect", "window:commit"],
  intro: `A **system** (Intake, Drivetrain…) gets its parts from one Onshape assembly, its **Final**. You link that assembly once from the **OrbitBOM panel** on the right side of Onshape; from then on, **Update system** in the same panel checks Onshape for what changed and lets you commit it to the BOM as a new version.

> Linking and updating need the CAD Team or an admin. Build Team members see the result on the BOM.`,
  steps: [
    {
      title: "Connect your Onshape account (once)",
      body: `Open **Profile** from the bottom of the left panel and press **Connect Onshape**. Onshape asks you to allow OrbitParts; allow it.

Every member connects their own account: syncs you start count against your account's daily calls, which spreads Onshape's limit across the team. Profile shows how many you've used today.`,
      video: "sync-system/1",
      shot: "PC. Profile page: scroll to the Onshape section, hover then click **Connect Onshape** (stop before leaving the site).",
    },
    {
      title: "Open the OrbitBOM panel in your assembly",
      body: `In Onshape, open the system's **Final** assembly (the one whose parts should be on the BOM) in its **workspace**, not a version. On the right edge of the screen, click the **OrbitBOM** icon. The panel opens beside the model.

The first time, press **Sign in**. The panel shows a code like *K7PQ-4XWM* and a small window opens: sign in with your team Google account if it asks, type the panel's code and press **Sign in to the panel**. When it says *Signed in. You can close this window*, close it; the panel reloads by itself and remembers you for 60 days. Its top line says who it's signed in as; **Sign out** there signs out all your panels. Only ever type a code your own panel shows, never one someone sends you.`,
      video: "sync-system/2",
      shot: "onshape: an unlinked assembly in its workspace, already signed in to the panel (the sign-in popup is never filmed: it needs a Google sign-in); click the OrbitBOM icon on the right edge; the panel opens on the Sync forms; scroll them slowly; end there.",
    },
    {
      title: "Link it to a robot and a system",
      body: `An assembly that isn't linked yet shows **Sync it as a system's Final**:

1. Pick the **Robot**.
2. If the robot has a system that so far has only its Basepart, a **System** list shows: pick that system, or **New system…**. For a new system, type the **System name** (for example *Intake*).
3. Press **Sync as system Final**. It says *Linking and syncing…* while it works.

OrbitParts reads the assembly's BOM right away and the panel switches to the system's home: **Update system**, **Comment**, **View BOM**, **View CAD** and **Insert**. The 3D views follow by themselves within a minute or two; part pictures appear once a CAD member next opens a 3D view. Right after the 3D, OrbitParts suggests a setup (material, machines, inventory item) for every part by itself; the suggestions wait in **To Review** for Approve or Reject. Every part it sets up to be machined (not bought or printed) also gets its drawing.

> Admins see **Is this the whole robot's Final?** first: that links the assembly with every system in it to the robot itself. For one system, use the form below it.`,
      video: "sync-system/3",
      shot: `onshape: in the panel's "Sync it as a system's Final" form, pick the robot, type "Intake" in System name, point at Sync as system Final (do not press it unless this is the Tutorial Demo document); end on the pointer resting on the button.`,
    },
    {
      title: "After a CAD change: Update system → Update BOM",
      body: `When the design changes, press **Update system** in the panel, then **Update BOM**. OrbitParts compares the assembly with the BOM's last version.

- Nothing changed: an **Up to date** window opens, and the tile says *BOM is up to date with Onshape*.
- Something changed: the **Commit window** opens with every change.`,
      video: "sync-system/4",
      shot: "onshape: on a linked system's panel home, press Update system; the window with Update BOM and Update CAD opens; hover Update BOM until its cost popup shows; end there (pressing it is only for the Tutorial Demo document).",
    },
    {
      title: "Check the changes and commit them",
      body: `Each change is marked **Added**, **Modified**, **Properties** or **Removed**; tap one to see its shape before and after, and tap a view to open it full screen with the 3D tools. A red **In Shop Fab now** band means the part is being made right now: tell the shop.

Type what changed in **What changed** (optional, for example *Shorter intake arm*), keep **Update the 3D views and pictures too** ticked, and press **Commit changes**. OrbitParts saves the new BOM version and makes a matching Onshape version named *V… BOM release*.

You can also commit a single change on its own from its row.`,
      video: "sync-system/5",
      shot: "onshape: Tutorial Demo document only (needs a CAD change waiting). In the Commit window, open one Modified change to show before / after, type a name in What changed, keep the 3D box ticked, rest the pointer on Commit changes; press it only if Harel OK'd it for this clip.",
    },
    {
      title: "Or start it from the system page",
      body: `On the system's page in OrbitParts, CAD members have an **Update System** button at the top. It does the same check. When changes are found but not committed yet, the page shows **N changes waiting in Onshape**: tap it to open the Commit window again.`,
      video: "sync-system/6",
      shot: `PC. A system page with changes waiting: point at Update System at the top, then click the amber "N changes waiting in Onshape" chip so the Commit window opens.`,
    },
  ],
  tips: [
    "Hold or hover over **Update BOM**, **Update CAD** or **Commit changes** to see roughly how many Onshape calls it will use. The team shares a yearly budget, so check before pressing again and again.",
    "Untick **Update the 3D views and pictures too** when only the BOM and the files the Build Team downloads need to change. It saves Onshape calls; the 3D catches up on the next update that has it ticked.",
    "**Update CAD** (beside Update BOM) moves the system's 3D and its CAD version tree without touching the BOM. See [Update the CAD or the Basepart](/tutorials/onshape/update-cad).",
    "**Two sizes under one name** in the Commit window: a part (often a shaft) is used at two lengths with the same name, and the BOM counts them as one part. Put the length in the part's name in Onshape, for example *Hex shaft 520*, then press Update system again.",
    "Open comments show on the right of the Commit window: tick the ones this version fixes and they go **To check** for a mentor.",
  ],
  troubleshoot: [
    {
      problem: "The panel says to open the document's workspace, not a version",
      fix: "Linking needs the live workspace. In Onshape, go back to the main workspace (the version graph's top), reopen the assembly and the panel.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to pull the parts”",
      fix: "Your Onshape account isn't connected yet. Do step 1, then reopen the panel. Linking still works without it, but the parts come only after the first update from a connected account.",
    },
    {
      problem: "“That system already has its Final assembly”",
      fix: "Each system reads its BOM from one assembly. Pick **New system…**, or open the assembly that system is already linked to.",
    },
    {
      problem: "“BOM is up to date with Onshape”, but the 3D looks old",
      fix: "Press **Rebuild 3D model** in that window. It reads the assembly again for the 3D views without making a BOM version.",
    },
    {
      problem: "The panel shows nothing, or “Open this panel from an Onshape assembly”",
      fix: "The panel only works inside an assembly or Part Studio tab. Click a tab at the bottom of Onshape first, then the OrbitBOM icon.",
    },
  ],
  related: ["update-cad", "basepart-final", "onshape-calls", "panel-comments"],
});
