import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/check/DesignCheck.tsx (sections, buttons, notes, Limits), runCheck.ts
// (steps), showOverlap.ts (red overlap), StressDialog.tsx (plate stress test), src/lib/check/
// (weight, perimeter, overlaps, connections, access, plates, printed, ai.ts errors),
// src/app/(app)/design-check-actions.ts, src/components/shell/mode.ts ("check": CAD and Edit;
// limits are "manage").
export default tutorial({
  slug: "design-check",
  category: "cad",
  title: "Run the Design check",
  summary:
    "Weigh the robot, measure its frame perimeter and height, and find overlapping parts, loose parts, misaligned holes, hard-to-reach screws and weak plates, right in your browser with no Onshape calls.",
  who: ["cad", "admin"],
  minutes: 5,
  keywords: [
    "design check",
    "check the robot",
    "weight",
    "how heavy",
    "robot weight",
    "frame perimeter",
    "height",
    "interference",
    "overlap",
    "collision",
    "clash",
    "not attached",
    "holes don't line up",
    "screw access",
    "plates",
    "printed parts",
    "stress test",
    "fea",
    "safety factor",
    "ai write up",
    "limits",
  ],
  help: ["window:design-check"],
  intro: `The **Design check** is in the CAD page's left panel, under **+ Add comment**. It runs in your browser on the 3D model you have loaded, takes a few seconds to a minute, and its results are saved so the whole team sees the last run.

> Running it is for the CAD Team and admins in Edit. Everyone can read the results.`,
  steps: [
    {
      title: "Open it and press Run the check",
      body: `Tap the **Design check** heading to open it, then press **Run the check** (**Run again** later). A bar shows each step: *Weighing parts*, *Measuring the frame*, *Looking for overlaps*, *Checking screws can be reached*…

When it's done it says who ran it and when. If the CAD changed since, it says *the 3D model changed since: run it again*.`,
      video: "design-check/1",
      shot: "PC. Demo robot CAD page (or /dev/viewer's check panel): open the Design check heading, press Run the check; let the progress bar run through its steps; end on the results.",
    },
    {
      title: "Weight and size",
      body: `**Weight** gives the robot's total in kg and lb, how much is left under the limit, each system against its budget, and the **Heaviest parts**. Weights come from each part's volume and material (printed parts at 60% solid).

Parts with no known material count as aluminium and are listed under **Weight unknown**: tap a part's weight to type the real one (grams, one copy) and press **Save**.

**Size** shows the **Frame perimeter**, the frame and the **Height**, in red when over the limit. *No limits set* beside the heading means nobody typed this season's limits yet.`,
      video: "design-check/2",
      shot: "PC. Design check results: point at the Weight total and the limit bar; open Weight unknown, tap one part's weight, type 120, press Save; scroll to Size.",
    },
    {
      title: "Overlapping parts: Show, Comment, It's fine",
      body: `**Overlapping parts** lists pairs of parts that run into each other, with how deep. Each row has:

- **Show**: everything else dims, the two parts turn see-through and the overlap is drawn **red**. \`Esc\` or **Show all** ends it.
- **Comment**: opens **Add a comment** already filled in, pinned to the parts.
- **It's fine**: it's meant to be like that (a press fit, a thread), so it's not listed again.

A screw in its own hole, or gears and belts in each other, overlap a little on purpose; they're folded under **Usually fine**.

Only the position drawn in CAD is checked: moving parts can still hit something along their way.`,
      video: "design-check/3",
      shot: "PC. In Overlapping parts press Show on the first row (the red overlap shows); press Esc; press Comment on it (Add a comment opens filled in), close it; press It's fine on a press-fit row.",
    },
    {
      title: "Other findings",
      body: `Below come **Not attached**, **Holes that don't line up**, **Holes for screws**, **Screw length and thread**, **Hard to reach**, **Held by one screw**, **Plates** and **3D-printed parts**. Each finding has **Show** (a red dot at the spot), **Comment** and **It's fine**, like overlaps.`,
      video: "design-check/4",
      shot: "PC. Scroll to the other findings; press Show on a Hard to reach row (red dot); press Esc.",
    },
    {
      title: "Stress-test a plate",
      body: `Under **Plate stress**, tap a plate in the 3D view, then press **Stress test**. In its window tap holes: the first tap bolts a hole down (blue), the second marks where the load goes in (red), a third clears it. Set the force, where it **Pushes** and the **Material**, then press **Run** (or **Suggest with AI** to let the AI pick the holes).

It shows the highest stress and a **safety factor**: under 1 the plate bends for good or breaks; under 2 it's thin for a robot that gets hit. It needs at least two bolted holes. *Can't judge* means don't trust it for this plate: it has pockets, or a part too thin for the test. Work that out by hand.`,
      video: "design-check/5",
      shot: "PC. Tap a flat plate in 3D, press Stress test …; tap one hole twice (red) and two holes once (blue); set the force to 200 N and Pushes ↓ down; press Run; point at the result's safety factor.",
    },
    {
      title: "Write it up with AI",
      body: `**Write it up with AI** sends the findings' names and numbers (no pictures) to Google's free Gemini and puts a short summary on top, with *Likely fix* lines on the rows. Run the check again first if the model changed.`,
      video: "design-check/6",
      shot: "PC. Scroll to the top of the results, press Write it up with AI; wait for the summary; point at a Likely fix line on a row.",
    },
  ],
  tips: [
    "Put moved or exploded parts back first: the check measures where the CAD places them.",
    "Admins in Edit set the robot's weight, perimeter and height limits, the frame zone and each system's weight budget with **Limits**, in lb and inches or kg and mm.",
    "It works on the model you're viewing, so switch **Basepart | Final** first to check the other one.",
  ],
  troubleshoot: [
    {
      problem: "**Run the check** is grey: *Parts are exploded or moved*",
      fix: "Press **Reset positions** (or Exploded view → **Reset**), then run it.",
    },
    {
      problem: "“The design check stopped. Reload the page and run it again.”",
      fix: "Your browser ran out of memory or the page lost the model. Reload, wait for the 3D to load fully, then run it. On an old laptop, close other tabs.",
    },
    {
      problem: "“The free AI quota is used up for now. Try again later.”",
      fix: "Gemini's free requests for now are spent. The check's own results are all still there; try the write-up later.",
    },
    {
      problem: "“Nobody has run the design check on this model yet…”",
      fix: "Ask someone on the CAD Team to run it; only they (and admins) can.",
    },
  ],
  related: ["cad-comments", "cad-move-parts", "cad-page"],
});
