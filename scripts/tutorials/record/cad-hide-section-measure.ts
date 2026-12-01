import { clips } from "../api";

// The 3D sandbox (/dev/viewer). Points are on its robot as it first shows at 1280 × 800.
const VIEWER = "/dev/viewer";
const loaded = async (t: { page: import("playwright-core").Page }) => {
  await t.page.locator('button[aria-label="View options"]').waitFor();
  await t.page.waitForTimeout(1500);
};
const MENU = '[role="menu"]';
const INTAKE_PLATE = { x: 690, y: 515 }; // the intake's front side plate
const GUSSET = { x: 470, y: 505 }; // a frame gusset on the front rail
const UPRIGHT = { x: 552, y: 400 }; // the elevator's left upright
const CARRIAGE = { x: 600, y: 262 }; // the elevator's top carriage plate

export default clips([
  {
    id: "cad-hide-section-measure/1",
    viewport: "pc",
    shot: "PC. /dev/viewer: point at an outer plate, press Y (it hides); hide a second one; press Shift+Y over the first plate's place (it comes back); open Hidden · 1 ▾ and press Show all.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.hover(INTAKE_PLATE, "Point at a part…");
      await t.wait(700);
      await t.press("KeyY", "…and press Y: it hides");
      await t.wait(1000);
      await t.hover(GUSSET, "Hide another one");
      await t.press("KeyY");
      await t.wait(1000);
      await t.hover(INTAKE_PLATE, "Shift+Y where it was: it comes back");
      await t.press("Shift+KeyY");
      await t.wait(1400);
      const box = 'button[aria-expanded]:has-text("Hidden ·")';
      await t.click(box, "Hidden · 1: what's hidden");
      await t.zoom(box, { scale: 1.5 });
      await t.wait(1500);
      await t.click('button:text-is("Show all")', "Show all brings everything back");
      await t.wait(1500);
    },
  },
  {
    id: "cad-hide-section-measure/2",
    viewport: "pc",
    shot: "PC. /dev/viewer: click two parts, right-click → Isolate; drag the Ghosts slider; press Show all on the chip. Then right-click a plate → Make transparent, and → Make opaque.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      await t.click(UPRIGHT, "Pick two parts");
      await t.click(CARRIAGE);
      await t.rightClick(CARRIAGE, "Right-click → Isolate");
      await t.click(`${MENU} [role="menuitem"]:text-is("Isolate")`);
      await t.wait(1200);
      const ghosts = 'input[aria-label="Ghosts round the isolated parts"]';
      const box = (await t.page.locator(ghosts).boundingBox())!;
      const y = box.y + box.height / 2;
      await t.zoom({ x: 640, y: 200 }, { scale: 1.3 });
      await t.drag({ x: box.x + box.width * 0.35, y }, { x: box.x + box.width - 2, y }, { ms: 1400, caption: "Ghosts: the rest fainter or clearer" });
      await t.drag({ x: box.x + box.width - 2, y }, { x: box.x + 2, y }, { ms: 1400 });
      await t.wait(700);
      await t.unzoom();
      await t.rightClick({ x: 960, y: 640 }, "Show all ends it");
      await t.click(`${MENU} [role="menuitem"]:text-is("Show all")`);
      await t.wait(1200);
      await t.rightClick(INTAKE_PLATE, "Right-click a plate → Make transparent");
      await t.click(`${MENU} [role="menuitem"]:text-is("Make transparent")`);
      await t.wait(1600);
      await t.rightClick(INTAKE_PLATE, "…and Make opaque");
      await t.click(`${MENU} [role="menuitem"]:text-is("Make opaque")`);
      await t.wait(1400);
    },
  },
  {
    id: "cad-hide-section-measure/3",
    viewport: "pc",
    shot: "PC. /dev/viewer: press Shift+X, the Section view box opens; pick Top, change the depth, press Flip, press ✓; turn the view to see inside; press Shift+X to turn it off.",
    start: VIEWER,
    prepare: loaded,
    run: async (t) => {
      const box = '[role="dialog"][aria-label="Section view"]';
      await t.hover({ x: 640, y: 430 });
      await t.press("Shift+KeyX", "Shift+X: Section view");
      await t.waitFor(box);
      await t.zoom(box, { scale: 1.5 });
      await t.click(`${box} button:text-is("Top")`, "Pick the plane: Top");
      await t.wait(800);
      await t.type(`${box} input[aria-label^="Section depth"]`, "25", "Type the depth: through the frame tubes", { replace: true });
      await t.wait(1000);
      await t.click(`${box} button:text-is("Flip")`, "Flip: the other side");
      await t.wait(1200);
      await t.click(`${box} button:text-is("Flip")`, "…and back");
      await t.wait(900);
      await t.click(`${box} button[aria-label="Done (keep the section)"]`, "✓ keeps the cut");
      await t.unzoom();
      await t.drag({ x: 640, y: 300 }, { dx: 70, dy: 50 }, { button: "right", ms: 1600, caption: "Turn to look inside" });
      await t.wait(1200);
      await t.hover({ x: 640, y: 430 });
      await t.press("Shift+KeyX", "Shift+X turns it off");
      await t.wait(1500);
    },
  },
  {
    id: "cad-hide-section-measure/4",
    viewport: "pc",
    shot: "PC. /dev/viewer: click a hole's round face (Ø shows in the measure box), then a flat face of another part (distance shows); click a value's copy button; press N to look straight at the face.",
    start: VIEWER,
    prepare: async (t) => {
      await loaded(t);
      // A little closer on the elevator (the wheel zooms at the pointer).
      await t.page.mouse.move(605, 297);
      for (let i = 0; i < 50; i++) {
        await t.page.mouse.wheel(0, -60);
        await t.page.waitForTimeout(40);
      }
      await t.page.waitForTimeout(1500);
    },
    run: async (t) => {
      await t.zoom({ x: 640, y: 420 }, { scale: 1.3 });
      await t.click(HOLE, "Click a round face: its diameter");
      await t.waitFor('td:text-is("Diameter")');
      await t.wait(1400);
      await t.click(FACE, "Then a flat face of another part: the distance");
      await t.wait(800);
      await t.unzoom();
      await t.wait(1000);
      const copy = 'button[aria-label^="Copy "] >> nth=0';
      await t.zoom(copy, { scale: 1.5 });
      await t.click(copy, "Copy a value");
      await t.wait(1000);
      await t.unzoom();
      await t.hover({ x: 640, y: 400 });
      await t.press("KeyN", "N: look straight at the face");
      await t.wait(1800);
    },
  },
]);

// Found after that zoom (probe): a standoff's round face (the holes are too small to hit there),
// and the left upright's flat face.
const HOLE = { x: 780, y: 366 };
const FACE = { x: 330, y: 600 };
