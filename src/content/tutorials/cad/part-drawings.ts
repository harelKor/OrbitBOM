import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/bom/PartDetails.tsx (Make drawing / Open drawing / View drawing / Find
// drawing / Add drawing file), PartCard.tsx (View drawing icon, Download → Drawing PDF / PNG),
// src/components/drawing/DrawingPreview.tsx (tabs, Edit, Regenerate, out of date), DrawingEditor.tsx
// (toolbar, hole menu, side lists, shortcuts, undo), AddViewWindow.tsx, ZoomStage.tsx,
// src/lib/drawing/download.ts, src/lib/mode.ts ("Only the CAD Team can make drawings.").
export default tutorial({
  slug: "part-drawings",
  category: "cad",
  title: "Make and edit a part's drawing",
  summary:
    "Make a dimensioned drawing of a part straight from its CAD, then fix it like in Onshape: add dimensions and hole notes, move or hide what it put, add views, and download a PDF for the shop.",
  who: ["cad", "admin"],
  minutes: 5,
  keywords: [
    "drawing",
    "make drawing",
    "edit drawing",
    "blueprint",
    "dimension",
    "dimensions",
    "hole note",
    "tapped",
    "thread",
    "fit",
    "press fit",
    "add view",
    "section view",
    "cut",
    "add arrow",
    "regenerate",
    "drawing pdf",
    "print drawing",
    "onshape drawing",
    "drawing out of date",
  ],
  help: ["window:drawing"],
  intro: `Drawings live on the part. In a part's window the CAD Team has **Make drawing**; once made, everyone sees **View drawing** (and the drawing icon on the part's card). A drawing made by OrbitParts keeps your edits even when it's made again from a newer CAD.`,
  steps: [
    {
      title: "Make the drawing",
      body: `Open the part's window (tap the part on its system page) and press **Make drawing**. OrbitParts reads the part's shape from Onshape and lays out the views with their main dimensions (a plate's thickness and overall X and Y, a tube's or shaft's size and length) and its hole notes, holes in pockets too. Holes of the same kind share one note with an arrow to each. A small isometric comes with it, and the back of a plate that's worked from its back. A gear, a hub or a bent sheet is drawn from the robot's 3D model with its overall sizes; add the rest yourself. Then the editor opens. Next time the button says **Open drawing**.

If the team made the drawing in Onshape instead, **Find drawing** brings in the Onshape drawing tab that has the part's number or name.`,
      video: "part-drawings/1",
      shot: "PC. /dev/drawing (or a demo part's window): press Make drawing, wait for it, press Open drawing; the editor opens full screen.",
    },
    {
      title: "Add dimensions and notes",
      body: `Press **Dimension / Note** (or \`D\`). Click a corner, a line end or a hole's centre, then a second one, then where the dimension line goes: above or below gives a horizontal one, beside gives a vertical one. You can also click a straight edge and then a parallel edge (the distance between them), or empty space (the edge's own length). Clicking a hole's edge gives its Ø.

A box opens over the dimension: **+** and **−** add a tolerance in 0.05 steps (drawn small after the number), and the text box adds words after it. **Fit** (a press or slip fit for a bearing or part you pick) and **Screw** (M4 / M5 / M6 tapped) fill the words in. \`Enter\` or **Done** closes it. The tool stays on until \`Esc\`.`,
      video: "part-drawings/2",
      shot: "PC. /dev/drawing editor: press Dimension / Note; click a plate's left corner, its right corner, then above the view; in the box press + twice and − once, press Done; click a hole's edge (Ø) and place it; press Esc.",
    },
    {
      title: "Add a note",
      body: `With **Dimension / Note** on, click empty paper for a note right there, or inside a hole for a note with its arrow on the hole. Type in the box, or press **Fit** or **Screw**; **Add arrow** makes one note point at several places: click each edge, hole or spot (what a click takes lights up blue), and click an arrow's tip to take it off. Double-click any dimension or note to open its box again.`,
      video: "part-drawings/3",
      shot: "PC. /dev/drawing editor in Dimension / Note: click inside a hole, click where the text goes, press Screw, pick M5 tapped, press Done; click empty paper, type a note, press Enter.",
    },
    {
      title: "Move, retype or hide what's there",
      body: `Drag any note, arrow tip or dimension to move it; double-click to edit it. Automatic ones can be hidden (\`Delete\`, or **Hide** in the side list) and brought back with **Show**; **Reset** returns one to the drawing's own words and place.

Click a view to select it: drag it to move, a corner to resize, the round handle to turn it (\`Shift\` for 15° steps). **Add view** adds the part from any side: turn it with the view cube and press **Add current view** (straight views get dimensions; angled ones are a picture).

To see inside the part, press **Section view** in that window and press the face or edge to cut at: a hole's edge cuts through its middle. Drag the arrow to move the cut. **Add current view** puts the section on the sheet, hatched, with its cutting line on the main view, and you dimension it like any other view.`,
      video: "part-drawings/4",
      shot: "PC. /dev/drawing editor: drag a dimension to a new place, double-click it and type words after its number, select an automatic note and press Delete; click a view and drag it; press Add view, turn the part to an angled view, press Add current view; press Add view again, Section view, press a hole's edge, Add current view.",
    },
    {
      title: "Save and download",
      body: `\`Ctrl Z\` undoes (up to 100 steps), \`Ctrl Y\` redoes. Press **Save** (\`Ctrl S\`), then **PDF** to download an A4 PDF for the shop. The part card's download menu also has the drawing as **PDF** or **PNG**.`,
      video: "part-drawings/5",
      shot: "PC. /dev/drawing editor: press Ctrl+Z twice, Ctrl+Y once; press Save; press PDF (the download starts); close the editor.",
    },
  ],
  tips: [
    "The **Drawing checklist** beside the sheet follows the part's type. Lines marked **Auto** tick themselves when the drawing shows them; tick the others yourself. You can save with lines open, and the Release window then says **Check drawing**.",
    "The thickness (or a tube's or shaft's length), tolerances and fits go to the part's QA checklist by themselves, and are coloured on the drawing in its QA window. Press **QA** beside one in the side list to take it off, or beside any other to add it.",
    "When the part changes in Onshape, the drawing is marked out of date (an amber dot on its icon). Press **Regenerate**: your notes, dimensions and moved views stay. What the new shape put in doubt is marked amber: change it, or press **OK** beside it in the side list. Lines you ticked by hand on the checklist are asked again.",
    "Hole positions aren't dimensioned automatically on purpose: add the ones the shop needs with **Dimension**.",
    "Wheel or pinch zooms, dragging empty paper pans; the **Fit the whole sheet** button brings the whole page back.",
  ],
  troubleshoot: [
    {
      problem: "“Only the CAD Team can make drawings.”",
      fix: "Making, editing and regenerating drawings is the CAD Team's (and admins'). Everyone can view and download them.",
    },
    {
      problem: "“Couldn't regenerate the drawing. Check the connection and try again.”",
      fix: "Onshape or the site didn't answer. Your saved edits are safe; try again in a minute.",
    },
    {
      problem: "**PDF** is grey",
      fix: "Save first: the PDF is made from the saved drawing.",
    },
    {
      problem: "“The part changed in Onshape since this drawing was made…”",
      fix: "Press **Regenerate** to draw it from the new shape. Your edits are kept.",
    },
  ],
  related: ["cad-page", "sync-system"],
});
