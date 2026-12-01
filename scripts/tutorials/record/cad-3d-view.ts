import { clips } from "../api";

// The 3D sandbox (/dev/viewer: the CAD viewer on a small made-up robot, no sign-in, no Onshape).
// Points are on the sandbox robot as it first shows at 1280 × 800: the elevator's uprights in the
// middle, the intake's side plates and see-through shield right, the frame and bellypan below.
const VIEWER = "/dev/viewer";
const CUBE_MENU = 'button[aria-label="View options"]';
const MENU = '[role="menu"][aria-label="Camera and render options"]';
// Wait for the model (the cube shows once the scene is up), then a moment for the meshes.
const loaded = async (t: { page: import("playwright-core").Page }) => {
  await t.page.locator(CUBE_MENU).waitFor();
  await t.page.waitForTimeout(1500);
};

export default clips([
  {
    id: "cad-3d-view/1",
    viewport: "pc",
    shot: "PC. /dev/viewer: right-drag to turn the robot, middle-drag to move it, scroll the wheel over one corner to zoom in there and back out.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.drag({ x: 640, y: 420 }, { dx: 220, dy: 60 }, { button: "right", ms: 1600, caption: "Right drag: turn the robot" });
      await t.drag({ x: 860, y: 480 }, { dx: -260, dy: -40 }, { button: "right", ms: 1400 });
      await t.wait(400);
      await t.drag({ x: 640, y: 420 }, { dx: -160, dy: -90 }, { button: "middle", ms: 1300, caption: "Middle drag: move it" });
      await t.drag({ x: 480, y: 330 }, { dx: 160, dy: 90 }, { button: "middle", ms: 1100 });
      await t.wheel({ x: 830, y: 470 }, -600, { stepMs: 70, caption: "Wheel: zoom in where the pointer is" });
      await t.wait(700);
      await t.wheel({ x: 830, y: 470 }, 600, { stepMs: 70, caption: "…and back out" });
      await t.wait(900);
    },
  },
  {
    id: "cad-3d-view/2",
    viewport: "phone",
    shot: "Phone. /dev/viewer: one finger turns, two fingers pinch in and move, tap a part (orange), double-tap empty space to clear, touch and hold a part until its menu opens.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      // Picks first, on the view as it loads (the elevator's carriage plate), then the gestures
      // that move the view.
      const part = { x: 181, y: 352 };
      await t.click(part, "Tap a part: it turns orange");
      await t.wait(1200);
      await t.doubleClick({ x: 330, y: 700 }, "Double tap empty space: clear");
      await t.wait(1000);
      await t.longPress(part, { ms: 900, caption: "Touch and hold a part: its menu" });
      await t.waitFor('[role="menu"]');
      await t.wait(1800);
      await t.click({ x: 330, y: 760 });
      await t.drag({ x: 195, y: 600 }, { dx: 120, dy: 0 }, { ms: 1200, caption: "One finger: turn" });
      await t.drag({ x: 315, y: 600 }, { dx: -120, dy: 0 }, { ms: 1200 });
      await t.pinch({ x: 200, y: 430 }, 1.7, { ms: 1000, caption: "Two fingers: pinch to zoom" });
      await t.pinch({ x: 200, y: 430 }, 0.7, { ms: 900 });
      await t.wait(1500);
    },
  },
  {
    id: "cad-3d-view/3",
    viewport: "pc",
    shot: "PC. /dev/viewer: hover a part (blue, name shows), click it and a second part (orange), press Space (last one drops), drag a box left to right over a few parts, then right to left; press Esc.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.hover({ x: 552, y: 400 }, "Hover a part: light blue, with its name");
      await t.wait(1400);
      await t.click({ x: 552, y: 400 }, "Click to pick it: orange");
      await t.click({ x: 805, y: 540 }, "Click another: picks add up");
      await t.wait(1000);
      await t.press("Space", "Space drops the last pick");
      await t.wait(1000);
      await t.press("Escape");
      await t.drag({ x: 660, y: 380 }, { x: 960, y: 600 }, { ms: 1400, caption: "Drag left to right: the parts fully inside" });
      await t.wait(1400);
      await t.press("Escape");
      await t.drag({ x: 960, y: 380 }, { x: 700, y: 520 }, { ms: 1400, caption: "Right to left: also the ones it touches" });
      await t.wait(1400);
      await t.press("Escape", "Esc clears them all");
      await t.wait(1200);
    },
  },
  {
    id: "cad-3d-view/4",
    viewport: "pc",
    shot: "PC. /dev/viewer: click the cube's Top face, then a corner (isometric), click the ▶ arrow twice; open the ▾ menu, pick Orthographic, then Zoom to fit.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.zoom({ x: 1200, y: 60 }, { scale: 1.6 });
      await t.click('button[aria-label="Top view"]', "Click a face: look from there");
      await t.wait(1200);
      // The Top face now faces us: its bottom-right corner cell looks from that corner.
      await t.click('div:has(> button[aria-label="Top view"]) > button >> nth=8', "A corner: an isometric view");
      await t.wait(1200);
      await t.click('button[aria-label="Turn the view right"]', "▶ turns the view 15°");
      await t.wait(500);
      await t.click('button[aria-label="Turn the view right"]');
      await t.wait(900);
      await t.click(CUBE_MENU, "▾: the view options");
      await t.waitFor(MENU);
      await t.wait(800);
      await t.click(`${MENU} [role="menuitemradio"]:has-text("Orthographic")`, "Orthographic: no perspective");
      await t.wait(1000);
      await t.unzoom();
      await t.click(CUBE_MENU);
      await t.click(`${MENU} [role="menuitem"]:has-text("Zoom to fit")`, "Zoom to fit");
      await t.wait(1600);
    },
  },
  {
    id: "cad-3d-view/5",
    viewport: "pc",
    shot: "PC. /dev/viewer: open the view cube's ▾ menu, drag Quality to Low (the model gets simpler), back to High; toggle Edges off and on.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.click(CUBE_MENU, "Open the view cube's ▾ menu");
      await t.waitFor(MENU);
      const range = t.page.locator(`${MENU} input[type="range"]`);
      const box = (await range.boundingBox())!;
      const y = box.y + box.height / 2;
      await t.zoom({ x: 1000, y: 260 }, { scale: 1.4 });
      await t.drag({ x: box.x + box.width - 4, y }, { x: box.x + 2, y }, { ms: 900, caption: "Quality: Low runs smoother on slow devices" });
      await t.wait(1800);
      await t.drag({ x: box.x + 2, y }, { x: box.x + box.width - 2, y }, { ms: 900, caption: "Back to High" });
      await t.wait(1200);
      await t.click(`${MENU} [role="menuitemcheckbox"]:has-text("Edges")`, "Edges off: no lines along the edges");
      await t.wait(1600);
      await t.click(`${MENU} [role="menuitemcheckbox"]:has-text("Edges")`, "…and on again");
      await t.wait(1600);
    },
  },
  {
    id: "cad-3d-view/6",
    viewport: "pc",
    shot: "PC. /dev/viewer: open the ▾ menu → Keyboard shortcuts so the list shows; close it; press Shift+1 (front), Shift+7 (isometric), F (fit).",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.click(CUBE_MENU, "▾ menu → Keyboard shortcuts");
      await t.click(`${MENU} [role="menuitem"]:has-text("Keyboard shortcuts")`);
      await t.waitFor('[role="dialog"][aria-label="Keyboard shortcuts"]');
      await t.zoom('[role="dialog"][aria-label="Keyboard shortcuts"]', { scale: 1.5 });
      await t.caption("Every shortcut of the 3D view");
      await t.wait(3500);
      await t.unzoom();
      await t.click('[role="dialog"][aria-label="Keyboard shortcuts"] button:text-is("Close")', "Close");
      await t.hover({ x: 640, y: 430 });
      await t.press("Shift+Digit1", "Shift+1: front");
      await t.wait(1400);
      await t.press("Shift+Digit7", "Shift+7: isometric");
      await t.wait(1400);
      await t.wheel({ x: 640, y: 430 }, 360, { stepMs: 60 });
      await t.press("KeyF", "F: fit the robot on screen");
      await t.wait(1600);
    },
  },
]);

