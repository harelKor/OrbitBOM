import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/viewer/ContextMenu.tsx (Hide, Isolate, Make transparent, Show all…),
// picking.ts (Y / Shift+Y), IsolatePopup.tsx, SectionDialog.tsx, MeasureBox.tsx,
// src/components/review/ViewerToolbar.tsx (Hidden · N ▾, Show all), ReviewScreen.tsx (isolate chip).
export default tutorial({
  slug: "cad-hide-section-measure",
  category: "cad",
  title: "Hide, isolate, section and measure parts",
  summary:
    "Get parts out of the way, look at just a few, cut the robot open with a section view, and measure distances, angles and holes in the 3D view.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "hide",
    "hide part",
    "unhide",
    "show all",
    "isolate",
    "isolate part",
    "ghosts",
    "transparent",
    "see through",
    "section",
    "section view",
    "cut view",
    "cross section",
    "measure",
    "distance",
    "diameter",
    "hole size",
    "angle",
    "shift y",
  ],
  intro: `These tools only change what **you** see on your screen: nothing is changed in the CAD, and teammates see their own view.`,
  steps: [
    {
      title: "Hide parts and bring them back",
      body: `Point at a part and press \`Y\` to hide it (or right-click → **Hide**). With parts picked, \`Y\` hides all of them.

To bring one back, point where it was and press \`Shift Y\`. Bottom left, **Hidden · N ▾** lists what's hidden; **Show all** brings everything back.`,
      video: "cad-hide-section-measure/1",
      shot: "PC. /dev/viewer: point at an outer plate, press Y (it hides); hide a second one; press Shift+Y over the first plate's place (it comes back); open Hidden · 1 ▾ and press Show all.",
    },
    {
      title: "Isolate a few parts",
      body: `Pick the parts, right-click → **Isolate**. Only they stay solid; the rest fade to ghosts. A small box (top right under the view cube; top left on a phone) stays while they're isolated: its **Ghosts** slider makes the rest fainter or clearer, and **Exit isolate** ends it (so do right-click → **Show all** and \`Esc\`).

**Make transparent** in the same menu lets you see through one part without hiding it.`,
      video: "cad-hide-section-measure/2",
      shot: "PC. /dev/viewer: click two parts, right-click → Isolate; drag the Ghosts slider; press Exit isolate in the box top right. Then right-click a plate → Make transparent, and → Make opaque.",
    },
    {
      title: "Cut the robot open (Section view)",
      body: `Press \`Shift X\` (or right-click empty space → **Section view**). The **Section view** box opens:

- Pick the **Default plane** (**Front**, **Top**, **Right**), or a flat face of a part to cut along it.
- Type the depth or drag the cut; **Flip** shows the other side.
- Add more cuts; **✕** removes one.

Press **✓** to keep the section and close the box; \`Shift X\` turns it off.`,
      video: "cad-hide-section-measure/3",
      shot: "PC. /dev/viewer: press Shift+X, the Section view box opens; pick Top, change the depth, press Flip, press ✓; turn the view to see inside; press Shift+X to turn it off.",
    },
    {
      title: "Measure",
      body: `Measuring is always on. Click a face, edge or corner: the box at the bottom shows its size (a hole's diameter, an edge's length). Click a second one to get the distance and angle between them. Each value has a copy button.

\`N\` turns the view to look straight at a picked face (a round one: along its axis).`,
      video: "cad-hide-section-measure/4",
      shot: "PC. /dev/viewer: click a hole's round face (Ø shows in the measure box), then a flat face of another part (distance shows); click a value's copy button; press N to look straight at the face.",
    },
  ],
  tips: [
    "Right-click → **Hide all N instances** hides every copy of a part at once (all the bearings, say); **Hide other instances** keeps only the one you clicked.",
    "On a phone the measure box has a **✕** to clear the picks.",
  ],
  troubleshoot: [
    {
      problem: "A part disappeared and I don't know why",
      fix: "Open **Hidden · N ▾** at the bottom left and press **Show all**, or end an isolate with `Esc`.",
    },
    {
      problem: "The robot looks cut in half",
      fix: "A section view is on. Press `Shift X`, or open the view cube's menu → **Turn off section view**.",
    },
  ],
  related: ["cad-3d-view", "cad-move-parts", "cad-comments"],
});
