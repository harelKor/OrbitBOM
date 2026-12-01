import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/ (page.tsx, LinkAssemblyForm, UpdateTile, actions.ts linkAssembly),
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
  help: ["/onshape/panel", "window:commit"],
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

The first time, press **Sign in** and finish signing in with your team Google account in the popup. The panel remembers you for 60 days.`,
      video: "sync-system/2",
      shot: "onshape: an unlinked assembly in its workspace; click the OrbitBOM icon on the right edge; the panel opens; press Sign in, the popup signs in, the panel shows the Sync forms.",
    },
    {
      title: "Link it to a robot and a system",
      body: `An assembly that isn't linked yet shows **Sync it as a system's Final**:

1. Pick the **Robot**.
2. Pick **New system…** and type its name (for example *Intake*), or pick a system that so far has only its Basepart.
3. Press **Sync as system Final**.

OrbitParts reads the assembly's BOM right away and the panel switches to the system's home. The 3D views and part pictures follow by themselves within a minute or two.`,
      video: "sync-system/3",
      shot: `onshape: in the panel, pick the robot, pick New system…, type "Intake", press Sync as system Final; the panel switches to the system home tiles.`,
    },
    {
      title: "After a CAD change: Update system → Update BOM",
      body: `When the design changes, press **Update system** in the panel, then **Update BOM**. OrbitParts compares the assembly with the BOM's last version.

- Nothing changed: you see *BOM is up to date with Onshape*.
- Something changed: the **Commit window** opens with every change.`,
      video: "sync-system/4",
      shot: "onshape: after a small CAD edit, press Update system, then Update BOM; the Commit window opens with the changes.",
    },
    {
      title: "Check the changes and commit them",
      body: `Each change is marked **Added**, **Modified**, **Properties** or **Removed**; tap one to see its shape before and after.

Type what changed in **What changed** (optional, for example *Shorter intake arm*), keep **Update the 3D views and pictures too** ticked, and press **Commit changes**. OrbitParts saves the new BOM version and makes a matching Onshape version named *V… BOM release*.

You can also commit a single change on its own from its row.`,
      video: "sync-system/5",
      shot: "onshape: in the Commit window, open one Modified change to show before / after, type a name in What changed, keep 3D ticked, press Commit changes; the success note shows.",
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
    "**Update CAD** (beside Update BOM) moves the system's 3D and its CAD version tree without touching the BOM. See [Update CAD and Basepart](/tutorials/onshape).",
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
});
