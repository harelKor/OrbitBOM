import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/live/neighbours/ (Neighbours.tsx, Solid.tsx, useSolid.ts), src/lib/panel/solid.ts,
// solidRun.ts, extension/NOTES.md "Solid systems", plan/solid-systems.md.
export default tutorial({
  slug: "systems-around",
  category: "onshape",
  title: "Design with the other systems around your part in Onshape",
  summary: "Show the robot's other systems around the tab you have open: see-through to check they fit, or solid, so you can sketch on them and measure to them.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: ["neighbours", "neighbors", "solid systems", "systems around", "see other systems", "edit in context", "context", "clearance", "sketch on another system", "measure to another system", "extension"],
  help: ["/onshape/panel/live"],
  intro: `The OrbitParts extension puts the robot's other systems around the one you're designing, each at its last **Update CAD** and in its place on the robot.

- **See-through** is only drawn on your screen. Works in a Part Studio and in an assembly, and adds nothing to the document.
- **Solid** uses the real parts. Only in a **Part Studio**. You can press them, measure to them, sketch on them and extrude up to them. They can't be dragged by mistake.`,
  steps: [
    {
      title: "Open Neighbours",
      body: `In the OrbitParts box in the corner press **Tools**, then **Neighbours**. The systems near yours are drawn see-through. Tick the ones you want; pick one of your parts to read how close the nearest thing is.`,
      video: "systems-around/1",
      shot: "onshape: Tutorial Demo document, a Part Studio open with the extension; press Tools, Neighbours; two systems show see-through; untick one; end there.",
    },
    {
      title: "Make them solid",
      body: `Press **Solid**, tick the systems and press **Make them solid**. Onshape opens another tab for a few seconds and comes back by itself; the first time takes about 20 seconds. Don't press anything meanwhile.

It adds one tab, *Systems around* and your tab's name, and one small crossed-out feature at the end of your list. They keep the systems there, so leave them alone. The BOM doesn't count them.`,
      video: "systems-around/2",
      shot: "onshape: Tutorial Demo document only. In Neighbours press Solid, tick one system, press Make them solid; wait until Onshape comes back with the system solid; end there.",
    },
    {
      title: "Design on them",
      body: `Press an edge or a face of another system as if it were yours: **Use** it in a sketch, measure to it, extrude **Up to face**. The slider sets how strong they're drawn.

They stay when you close the tab, and everyone who opens this tab has them.`,
      video: "systems-around/3",
      shot: "onshape: Tutorial Demo document only. Start a sketch on a face of the plate, press Use and pick a hole edge of the other system; finish; move the slider to the middle and back.",
    },
    {
      title: "Update when a system moves on",
      body: `When another system has a newer Update CAD, the box says so: *300 Intake has newer CAD*. Nothing moves until you press **Update**. Then what you built on its edges follows.`,
      video: "systems-around/4",
      shot: "onshape: Tutorial Demo document only. The box shows a system has newer CAD; press Update; the line turns to 1 solid system; end there.",
    },
    {
      title: "Hide them or take them out",
      body: `- **Hide** turns them off for everyone in this tab. **Solid** in Neighbours brings them back.
- Untick a system and press **Change** to take just that one out.
- **Remove all** takes out the systems, the tab and the feature.

If a feature of yours uses their edges, you're told its name first.`,
      video: "systems-around/5",
      shot: "onshape: Tutorial Demo document only. Press Hide, open Neighbours and press Solid to bring them back, then Remove all; the extra tab and feature are gone; end there.",
    },
  ],
  tips: [
    "Tick only the systems you need. A whole robot around you makes Onshape turn slowly, and the window warns you past about 400 parts.",
    "To move whole systems against each other, open the robot's own assembly: there **Tools → Systems** holds the real ones.",
    "It costs none of the team's Onshape calls.",
  ],
  troubleshoot: [
    { problem: "There's no Solid button", fix: "It's only in a Part Studio's workspace, not in an assembly or a version, and needs the newest copy of the extension (from **/extension**)." },
    { problem: "A system says “No Update CAD yet”", fix: "Solid takes a system at its last Update CAD. Press **Update CAD** in that system first." },
    { problem: "A feature turned red after a system was taken out", fix: "It used that system's edge. Put the system back with **Solid**, or edit the feature and pick another edge." },
  ],
  related: ["update-cad", "insert-parts", "basepart-final"],
});
