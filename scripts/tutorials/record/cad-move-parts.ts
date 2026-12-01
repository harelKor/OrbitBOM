import { clips } from "../api";

// The 3D sandbox (/dev/viewer). Its made-up robot has mates (src/lib/model/sandbox.ts): the
// intake turns on its mount (a revolute with limits), the elevator's carriage slides up its
// uprights and the arm plate turns on the carriage. Points are as the robot first shows at 1280 × 800.
const VIEWER = "/dev/viewer";
const loaded = async (t: { page: import("playwright-core").Page }) => {
  await t.page.locator('button[aria-label="View options"]').waitFor();
  await t.page.waitForTimeout(1500);
};
const MENU = '[role="menu"]';
// The intake's see-through shield: it turns with the intake on its pivot.
const INTAKE_PLATE = { x: 760, y: 470 };
// One left drag through several points (the mouse held down all the way).
async function holdAndMove(page: import("playwright-core").Page, from: { x: number; y: number }, path: { x: number; y: number; ms: number }[]) {
  const m = page.mouse;
  await m.move(from.x, from.y);
  await m.down();
  await page.waitForTimeout(150);
  let at = from;
  for (const p of path) {
    const steps = Math.max(1, Math.round(p.ms / 16));
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      await m.move(at.x + (p.x - at.x) * e, at.y + (p.y - at.y) * e);
      await page.waitForTimeout(16);
    }
    at = p;
  }
  await page.waitForTimeout(120);
  await m.up();
}

export default clips([
  {
    id: "cad-move-parts/1",
    viewport: "pc",
    shot: "PC. /dev/viewer with a sample model that has a revolute mate: left-drag the arm up and down to its limits; release.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.hover(INTAKE_PLATE, "The intake turns on a revolute mate");
      await t.wait(1000);
      await t.caption("Left drag it: it follows its mate, up to its limit…");
      // One drag, held: up past its limit, then down past the other.
      const drag = holdAndMove(t.page, INTAKE_PLATE, [{ x: 765, y: 230, ms: 1800 }, { x: 765, y: 230, ms: 400 }, { x: 760, y: 640, ms: 2400 }]);
      await t.wait(2300);
      await t.caption("…and down to the other one");
      await drag;
      await t.hover({ x: 760, y: 640 });
      await t.wait(1500);
    },
  },
  {
    id: "cad-move-parts/2",
    viewport: "pc",
    captionAt: "top",
    shot: "PC. /dev/viewer: pick a bumper part, right-click → Move; drag the slide arrow out; switch to Turn and turn it a little; press ✓.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      const tube = { x: 860, y: 515 }; // the loose frame tube on the right, where the bumper sits
      await t.click(tube, "Pick a part");
      await t.rightClick(tube, "Right-click → Move");
      await t.click(`${MENU} [role="menuitem"]:text-is("Move")`);
      await t.waitFor('[role="toolbar"][aria-label="Move"]');
      await t.zoom('[role="toolbar"][aria-label="Move"]', { scale: 1.5 });
      await t.caption("Move: Slide and Turn");
      await t.wait(1500);
      await t.unzoom();
      // Move's triad sits on the part (805, 535): the red arrow's tip points front right.
      await t.drag({ x: 866, y: 561 }, { dx: 90, dy: 40 }, { ms: 1400, caption: "Drag an arrow to slide it" });
      await t.wait(800);
      await t.click('[role="toolbar"][aria-label="Move"] button:text-is("Turn")', "Turn: drag a ring");
      // A ring round the moved triad (now near 895, 575).
      await t.drag({ x: 955, y: 575 }, { dx: -15, dy: -45 }, { ms: 1200 });
      await t.wait(800);
      await t.click('button[aria-label="Done moving"]', "✓ when done");
      await t.wait(1500);
    },
  },
  {
    id: "cad-move-parts/3",
    viewport: "pc",
    captionAt: "top",
    shot: "PC. /dev/viewer: right-click empty space → Exploded view; drag the slider to about half; turn the view; press Reset.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.rightClick({ x: 960, y: 260 }, "Right-click empty space → Exploded view");
      await t.click(`${MENU} [role="menuitem"]:text-is("Exploded view")`);
      const panel = '[role="dialog"][aria-label="Exploded view"]';
      await t.waitFor(panel);
      const range = (await t.page.locator(`${panel} input[type="range"]`).boundingBox())!;
      const y = range.y + range.height / 2;
      await t.drag({ x: range.x + 3, y }, { x: range.x + range.width * 0.5, y }, { ms: 1800, caption: "Drag the slider: the parts pull apart" });
      await t.wait(1000);
      await t.drag({ x: 640, y: 300 }, { dx: 200, dy: 40 }, { button: "right", ms: 1600, caption: "Turn the view to look" });
      await t.wait(800);
      await t.click(`${panel} button:text-is("Reset")`, "Reset puts them back");
      await t.wait(1800);
    },
  },
  {
    id: "cad-move-parts/4",
    viewport: "pc",
    captionAt: "top",
    shot: "PC. /dev/viewer after dragging the arm: point at the Moved (not in CAD) chip and press Reset positions; the arm snaps back.",
    start: VIEWER,
    prepare: async (t) => {
      await loaded(t);
      // The intake already turned up on its pivot (the drag of step 1).
      await holdAndMove(t.page, INTAKE_PLATE, [{ x: 765, y: 300, ms: 600 }]);
      await t.page.waitForTimeout(800);
    },
    run: async (t) => {
      const chip = '[role="status"]:has-text("Moved (not in CAD)")';
      await t.hover(chip, "Moved (not in CAD): only on your screen");
      await t.zoom(chip, { scale: 1.6 });
      await t.wait(1800);
      await t.unzoom();
      await t.click(`${chip} button:text-is("Reset positions")`, "Reset positions: back to the CAD");
      await t.wait(2200);
    },
  },
]);

