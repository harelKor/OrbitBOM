import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/viewer/camera.ts (mouse buttons), picking.ts (touch, box select, clicks,
// colours), ViewCube.tsx (menu, shortcuts sheet), quality.ts (Low / Medium / High, per device),
// ContextMenu.tsx, src/components/dashboard/ModelCanvas.tsx. CLAUDE.md "copy Onshape" rule.
export default tutorial({
  slug: "cad-3d-view",
  category: "cad",
  title: "Move around the 3D view",
  summary:
    "Turn, move and zoom the robot with the mouse or your fingers, pick parts, use the view cube and its menu (Quality, Edges, views), and learn the keyboard shortcuts. It works like Onshape.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "3d view",
    "rotate",
    "turn",
    "spin",
    "pan",
    "zoom",
    "orbit",
    "camera",
    "view cube",
    "mouse",
    "touch",
    "pinch",
    "quality",
    "slow 3d",
    "laggy",
    "edges",
    "orthographic",
    "perspective",
    "pick part",
    "select part",
    "box select",
    "right click menu",
    "3d keyboard shortcuts",
    "rotate the robot",
    "rotate in 3d",
  ],
  intro: `Every 3D view in OrbitParts (CAD page, system pages, part windows, the Commit window) works the same way, on purpose like Onshape's: if you know Onshape, you already know it.`,
  steps: [
    {
      title: "Turn, move and zoom with the mouse",
      body: `- **Right drag**: turn, around the point you start on.
- **Middle drag** (or \`Ctrl\` + right drag): move the view.
- **Wheel**: zoom in or out at the pointer.

Left drag doesn't turn: on empty space it draws a selection box, on a part that moves on its mates it drags it.`,
      video: "cad-3d-view/1",
      shot: "PC. /dev/viewer: right-drag to turn the robot, middle-drag to move it, scroll the wheel over one corner to zoom in there and back out.",
    },
    {
      title: "On a phone: fingers",
      body: `- **One finger**: turn.
- **Two fingers**: pinch to zoom, drag to move.
- **Tap** a part to pick it; **double tap** empty space to clear the picks.
- **Touch and hold** a part (or tap with two fingers) for its menu.`,
      video: "cad-3d-view/2",
      shot: "Phone. /dev/viewer: one finger turns, two fingers pinch in and move, tap a part (orange), double-tap empty space to clear, touch and hold a part until its menu opens.",
      phone: true,
    },
    {
      title: "Pick parts",
      body: `Hover a part: it turns light blue and its name shows. **Click** to pick it (orange); click again to drop it; click empty space to clear. Picking adds up, no \`Ctrl\` needed. \`Space\` drops the last pick, \`Esc\` clears them all.

Drag a box on empty space: **left to right** picks the parts fully inside, **right to left** also the ones it touches.`,
      video: "cad-3d-view/3",
      shot: "PC. /dev/viewer: hover a part (blue, name shows), click it and a second part (orange), press Space (last one drops), drag a box left to right over a few parts, then right to left; press Esc.",
    },
    {
      title: "Use the view cube",
      body: `The cube top right shows which way you're looking. Click a face (Front, Top…), an edge or a corner to look from there; the small arrows turn the view 15°.

Its **▾** menu has **Zoom to fit**, **Perspective** / **Orthographic**, **Units** (mm or in), **Section view**, **Exploded view** and **Keyboard shortcuts**.`,
      video: "cad-3d-view/4",
      shot: "PC. /dev/viewer: click the cube's Top face, then a corner (isometric), click the ▶ arrow twice; open the ▾ menu, pick Orthographic, then Zoom to fit.",
    },
    {
      title: "Quality and Edges: when it's slow or hard to see",
      body: `In the view cube's **▾** menu:

- **Quality**: **Low**, **Medium** or **High**. Pick Low on an old phone or laptop if the 3D is slow. Each device remembers its own choice.
- **Edges**: shows or hides the lines along the parts' edges, which make shapes easier to read.`,
      video: "cad-3d-view/5",
      shot: "PC. /dev/viewer: open the view cube's ▾ menu, drag Quality to Low (the model gets simpler), back to High; toggle Edges off and on.",
    },
    {
      title: "Keyboard shortcuts",
      body: `Open **Keyboard shortcuts** in the cube's menu for the full list. The ones you'll use most:

- \`F\`: fit the robot on screen. \`Z\` / \`Shift Z\`: zoom out / in.
- \`Shift 1\` … \`Shift 7\`: front, back, left, right, top, bottom, isometric.
- Arrow keys: turn 15° (\`Shift\` 90°, \`Ctrl\` 5°).
- \`Y\`: hide the part under the mouse; \`Shift Y\`: bring a hidden part back.
- \`Shift X\`: section view on / off. \`Shift H\`: sketches on / off.`,
      video: "cad-3d-view/6",
      shot: "PC. /dev/viewer: open the ▾ menu → Keyboard shortcuts so the list shows; close it; press Shift+1 (front), Shift+7 (isometric), F (fit).",
    },
  ],
  tips: [
    "Right-click a part (or touch and hold) for its menu: **Hide**, **Isolate**, **Make transparent**, **Move**, **Select group**, **View normal to**, **Open part**, **Add comment here** and more.",
    "The parts you pick are measured at once in the box at the bottom. See [Hide, isolate, section and measure](/tutorials/cad/cad-hide-section-measure).",
  ],
  troubleshoot: [
    {
      problem: "The 3D is slow or the phone gets hot",
      fix: "Set **Quality** to **Low** in the view cube's menu, and turn **Edges** off.",
    },
    {
      problem: "Dragging with the left mouse button doesn't turn the robot",
      fix: "That's on purpose, like Onshape: turn with the **right** button. Left drag selects.",
    },
    {
      problem: "I lost the robot off the screen",
      fix: "Press `F` (or **Zoom to fit** in the cube's menu).",
    },
  ],
  related: ["cad-page", "cad-hide-section-measure", "cad-move-parts"],
});
