import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/geometry/page.tsx, GeometryPicker.tsx, BasepartForms.tsx
// (GeometryForm, Save Geometry), PanelHome.tsx (Geometry button), actions.ts saveGeometry,
// src/app/api/onshape/sketches/route.ts, CLAUDE.md "Geometry sketches" (Shift+H, hidden at first on
// the Final model).
export default tutorial({
  slug: "geometry-sketches",
  category: "onshape",
  title: "Show a Basepart's sketches in 3D (Geometry)",
  summary:
    "Pick which sketches of the Basepart's Part Studio the 3D views draw, like the robot's frame outline or the arm's travel, and show or hide them with Shift+H.",
  who: ["cad", "admin"],
  minutes: 2,
  keywords: [
    "geometry",
    "sketch",
    "sketches",
    "show sketches",
    "hide sketches",
    "sketch lines",
    "master sketch",
    "layout sketch",
    "shift h",
    "tick sketches",
    "save geometry",
  ],
  help: ["/onshape/panel/geometry"],
  intro: `A Basepart's Part Studio usually holds sketches that explain the design: the frame outline, an arm's arc, the game piece's path. **Geometry** picks which of them the OrbitParts 3D views draw, as thin lines next to the parts.`,
  steps: [
    {
      title: "Open Geometry from the Basepart's panel",
      body: `Open the Basepart's Part Studio (or its assembly) in Onshape and the **OrbitBOM** panel. On the Basepart's home (*Robot · Basepart* on top), press the small **Geometry** button beside the name.

The list of sketches loads from Onshape after a moment (*Loading the sketches…*).`,
      video: "geometry-sketches/1",
      shot: "onshape: a linked Basepart's panel home; press the small Geometry button beside the name; the Geometry page opens (Basepart · Geometry, the system name, ← Back) and the sketch list loads; end on the list.",
    },
    {
      title: "Tick the sketches to show",
      body: `Tick each sketch you want in 3D. To tick many at once, type part of their name in **Sketch name, e.g. Geometry** and press **Tick**: every sketch with that name is ticked. The count under the list says how many are chosen.

A sketch that was deleted in Onshape stays in the list so you can untick it.`,
      video: "geometry-sketches/2",
      shot: `onshape: on the Geometry page, type "Geometry" in the sketch name box, press Tick (the "N chosen" count rises), then untick one sketch by hand; end there.`,
    },
    {
      title: "Save Geometry",
      body: `Press **Save Geometry** (*Saving…*). The panel goes back to its home and the Basepart's 3D is rebuilt with the new sketches.`,
      video: "geometry-sketches/3",
      shot: "onshape: Tutorial Demo document only. On the Geometry page with sketches ticked, press Save Geometry and wait until the panel is back on its home. On the live team document, end with the pointer on Save Geometry instead.",
    },
    {
      title: "Show or hide them in 3D",
      body: `On the CAD page, the sketches show as lines where Onshape draws them. Press \`Shift H\` to show or hide all of them. They can be picked, isolated and measured like parts.

> On the **Final** model sketches start hidden: press \`Shift H\` to see them.`,
      video: "geometry-sketches/4",
      shot: "PC. /dev/viewer with a sketch in the sample model (or the demo robot's Basepart on the CAD page): press Shift+H to hide the sketch lines, Shift+H again to bring them back, click one sketch line so it turns orange.",
    },
  ],
  tips: [
    "The same sketch picker is in **Sync as system Basepart**, so you can choose them when you first link the Part Studio.",
    "Saving Geometry spends a few Onshape calls (hover the button to see how many), so pick everything and save once.",
  ],
  troubleshoot: [
    {
      problem: "“This Basepart has no Part Studio to take sketches from”",
      fix: "Geometry reads sketches from the Basepart's Part Studio. Sync the Part Studio as the Basepart first; an assembly that replaced it keeps its sketches.",
    },
    {
      problem: "“Only an admin can change the robot's Geometry.”",
      fix: "The whole robot's Basepart is admins' only. A system's Basepart is open to the CAD Team.",
    },
    {
      problem: "“Connect Onshape on your OrbitParts profile page to list the sketches.”",
      fix: "Listing the sketches reads Onshape with your own account. Connect it on **Profile**, then reopen the panel.",
    },
    {
      problem: "“This Part Studio has no sketches.”",
      fix: "There's nothing to pick in that Part Studio. Make the sketches in Onshape, then reopen Geometry.",
    },
  ],
  related: ["basepart-final", "update-cad", "cad-3d-view"],
});
