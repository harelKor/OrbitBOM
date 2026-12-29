import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/review/VersionTree.tsx (marks, ⋮ menu, sub-version branch),
// versionView.tsx, ReviewScreen.tsx (Viewing banner, colours, Compare slider, Delete version
// confirm), src/app/(app)/robots/[robotId]/cad-review/CadReview.tsx (+ Create version, Refresh from
// Onshape), src/lib/versions/deleteVersion.ts, robotVersions.ts (errors), versionDiff.ts,
// IntegrationBoard.tsx, ChangeList.tsx.
export default tutorial({
  slug: "cad-versions",
  category: "cad",
  title: "Look back through versions",
  summary:
    "The version tree on the CAD page lists every BOM and CAD update of a system. Tap one to see the robot as it was, coloured by what changed, compare two versions, and save robot versions.",
  who: ["everyone"],
  minutes: 5,
  keywords: [
    "version tree",
    "versions",
    "history",
    "old version",
    "previous version",
    "what changed",
    "compare",
    "compare versions",
    "diff",
    "commit window",
    "integration",
    "who updated",
    "weight budget",
    "delete version",
    "create version",
    "robot version",
    "refresh from onshape",
    "viewing",
  ],
  intro: `Each system has a **Versions** tree in the CAD page's left panel (in the **Versions** panel on a phone): its BOM versions, CAD updates and sub-versions, newest on top. The **Whole robot** fold has the robot's own versions (R1, R2…).

Marks on a version tell you where things stand: **BOM is on this**, **BOM updated**, **Newer in Onshape · BOM not updated**, and **Viewing** for the one on screen.`,
  steps: [
    {
      title: "Open a system's version tree",
      body: `Press **Isolate** on a system (or unfold it) to see its **Versions**. Each version shows its name, who made it and when, and its comments (**💬 N**). A sub-version like *V12 v1* hangs off its version as a small branch.`,
      video: "cad-versions/1",
      shot: "PC. Demo robot CAD page: Isolate Intake; scroll its Versions tree; point at a version's marks, its 💬 count and a sub-version branch.",
    },
    {
      title: "Tap a version to see it",
      body: `Tap a version: the 3D shows the system as it was then, coloured by what changed since the version before:

- **amber**: the shape changed,
- **blue**: moved or its properties changed,
- **green**: added,
- grey: unchanged.

The banner says *Viewing V11*, since which version, and how many changed. **Back to current** returns.`,
      video: "cad-versions/2",
      shot: "PC. In Intake's Versions tree tap an older version; the 3D recolours; point at the banner (Viewing …, N changed) and the legend; press Back to current.",
    },
    {
      title: "Compare two versions",
      body: `Open a version's **⋮** menu → **Compare with …**. Both are drawn at once: the newer in green, the older in yellow. Drag the slider (*Fade between the two versions*) to fade from one to the other; **Close compare** ends it.

**What changed** lists every part that was added, changed, moved or removed, by system. Press one to see it close up; press it again to see everything.`,
      video: "cad-versions/3",
      shot: "PC. Open a version's ⋮ → Compare with Current; drag the fade slider from one end to the other slowly; press Close compare.",
    },
    {
      title: "Read what a version committed",
      body: `**⋮** → **Commit window** opens that version's Commit window again, read-only: every part it added, changed or removed, with before and after. **⋮** → **Open in Onshape** opens that version in Onshape.`,
      video: "cad-versions/4",
      shot: "PC. Open a BOM version's ⋮ → Commit window; open one change's before / after; close the window.",
    },
    {
      title: "Save a robot version",
      body: `The whole robot's tree has **+ Create version** (CAD Team): it saves every system at the version it's on now, as one robot version. Give it a **Name** (by default the next *R* number) and an optional **Note**, then press **Create version**. Finishing a Design Review can do the same.`,
      video: "cad-versions/5",
      shot: `PC as CAD. Demo robot CAD page, Whole robot fold: press + Create version; leave the name, type "Before week 1" in Note; press Create version; the new R version shows on top.`,
    },
    {
      title: "Put the whole robot together: Integration",
      body: `On the whole robot, **Integration** opens a list of the systems: who updated since the last integration (the others are orange), each one's weight against its budget and its open comments. **Save integration** (CAD Team) keeps it all as a robot version, and from then on **What changed** shows every part that's different since.`,
    },
  ],
  tips: [
    "Old versions are built the first time someone opens them, then kept: the first look may take a little longer.",
    "**Refresh from Onshape** at an isolated system's tree reads Onshape's version list again (1 Onshape call). Only needed if a version made in Onshape is missing.",
    "Admins can remove a version with **⋮** → **Delete version**. It goes from OrbitParts only; Onshape keeps its own versions. It can't be undone.",
  ],
  troubleshoot: [
    {
      problem: "“This is the system's only BOM version, so it can't be deleted.”",
      fix: "A system always keeps at least one BOM version.",
    },
    {
      problem: "“… part(s) are on this version's state (…). Update them to the latest first.”",
      fix: "Some parts are still being made from that version. Move them to the latest version (from their part window) first, then delete.",
    },
    {
      problem: "“No system's 3D model is on a fixed version yet…”",
      fix: "A robot version needs at least one system updated first: Update BOM with the 3D views ticked, or Update CAD, in the Onshape panel.",
    },
  ],
  related: ["update-cad", "sync-system", "design-reviews", "cad-page"],
});
