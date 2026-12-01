import { clips } from "../api";

// The drawing editor sandbox (/dev/drawing: the editor on the drawing engine's test parts, no
// Onshape; edits stay in the tab). Points are on the "plate" test part's sheet at 1280 × 800: the
// plate's front view (255, 207)–(863, 561), its big hole round (490, 445), r 57, its small hole at
// (736, 344), the thickness dimension "6.7" top left, the "Max tool 6mm" note bottom left.
const SANDBOX = "/dev/drawing";
const EDITOR = '[aria-label="Drawing editor"]';
const tool = (name: string) => `${EDITOR} button:text-is("${name}")`;
type P = { page: import("playwright-core").Page };
const openPlate = async ({ page }: P) => {
  await page.locator('main button:text-is("plate")').click();
  await page.locator(EDITOR).waitFor();
  await page.waitForTimeout(1200);
};
const click = async ({ page }: P, x: number, y: number) => {
  await page.mouse.click(x, y);
  await page.waitForTimeout(250);
};

export default clips([
  {
    id: "part-drawings/1",
    viewport: "pc",
    shot: "PC. /dev/drawing (or a demo part's window): press Make drawing, wait for it, press Open drawing; the editor opens full screen.",
    start: SANDBOX,
    run: async (t) => {
      await t.hover('main button:text-is("plate")', "A part's drawing, laid out from its shape");
      await t.wait(900);
      await t.click('main button:text-is("plate")', "Open it: the editor fills the screen");
      await t.waitFor(EDITOR);
      await t.wait(1500);
      await t.hover({ x: 560, y: 380 }, "Its views with their main dimensions and notes");
      await t.wait(2400);
    },
  },
  {
    id: "part-drawings/2",
    viewport: "pc",
    shot: "PC. /dev/drawing editor: press Dimension; click a plate's left corner, its right corner, then above the view (horizontal dimension placed); click a hole's edge (Ø) and place it; press Esc.",
    start: SANDBOX,
    prepare: openPlate,
    run: async (t) => {
      await t.click(tool("Dimension"), "Dimension (D)");
      await t.click({ x: 255, y: 207 }, "Click the plate's left corner…");
      await t.click({ x: 863, y: 207 }, "…its right corner…");
      await t.click({ x: 560, y: 186 }, "…then above the view: a horizontal dimension");
      await t.wait(1200);
      await t.click({ x: 433, y: 445 }, "Click a hole's edge: its Ø");
      await t.click({ x: 360, y: 520 }, "…and place it");
      await t.wait(1200);
      await t.press("Escape", "Esc ends the tool");
      await t.wait(1200);
    },
  },
  {
    id: "part-drawings/3",
    viewport: "pc",
    shot: "PC. /dev/drawing editor in Select: click a hole, pick M5 tapped from the menu, click to place the note; click another hole, pick Fit…, choose light press, search a bearing, press Place it on the hole and place it.",
    start: SANDBOX,
    prepare: openPlate,
    run: async (t) => {
      await t.click({ x: 746, y: 344 }, "In Select, click a hole: its menu");
      await t.waitFor('[role="menu"] :text("Hole Ø")');
      await t.wait(700);
      await t.click('[role="menu"] button:text-is("M5 tapped")', "M5 tapped");
      await t.click({ x: 800, y: 270 }, "Click where the note goes");
      await t.wait(1200);
      await t.click({ x: 547, y: 445 }, "Another hole → Fit…");
      await t.click('[role="menu"] button:text-is("Fit…")');
      await t.waitFor(`${EDITOR} select[aria-label="Fit"]`);
      await t.select(`${EDITOR} select[aria-label="Fit"]`, "light press", "Light press, for a bearing");
      await t.wait(800);
      await t.click(`${EDITOR} button:text-is("Place it on the hole")`, "Place it on the hole");
      await t.click({ x: 330, y: 590 }, "…and where its text goes");
      await t.wait(1600);
    },
  },
  {
    id: "part-drawings/4",
    viewport: "pc",
    shot: "PC. /dev/drawing editor: drag a dimension to a new place, double-click it and retype the value text, select an automatic note and press Delete; click a view and drag it; press Add view, turn the part to an angled view, press Add current view.",
    start: SANDBOX,
    prepare: openPlate,
    run: async (t) => {
      await t.drag({ x: 232, y: 176 }, { x: 232, y: 150 }, { ms: 900, caption: "Drag a dimension to move it" });
      await t.wait(500);
      await t.doubleClick({ x: 232, y: 150 }, "Double-click it to retype it");
      await t.type(`${EDITOR} input:focus, ${EDITOR} textarea:focus`, "6.7 (1/4 in)", undefined, { replace: true });
      await t.wait(800);
      // Leave the text box (as a click elsewhere would), so Delete acts on the drawing.
      await t.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await t.click({ x: 222, y: 697 }, "Pick an automatic note…");
      await t.press("Delete", "…Delete hides it");
      await t.wait(1000);
      await t.click({ x: 820, y: 530 }, "Click a view to select it");
      await t.drag({ x: 820, y: 530 }, { dx: -30, dy: -25 }, { ms: 900, caption: "…and drag it" });
      await t.wait(600);
      await t.click(tool("Add view"), "Add view: the part from any side");
      const win = '[aria-label="Add view"]';
      await t.waitFor(`${win} canvas`);
      await t.wait(1200);
      const box = (await t.page.locator(`${win} canvas`).first().boundingBox())!;
      const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await t.drag(c, { dx: 90, dy: 60 }, { button: "right", ms: 1400, caption: "Turn it to an angled view" });
      await t.wait(600);
      await t.click(`${win} button:text-is("Add current view")`, "Add current view");
      await t.wait(2200);
    },
  },
  {
    id: "part-drawings/5",
    viewport: "pc",
    shot: "PC. /dev/drawing editor: press Ctrl+Z twice, Ctrl+Y once; press Save; press PDF (the download starts); close the editor.",
    start: SANDBOX,
    prepare: async (t) => {
      await openPlate(t);
      // Two edits to undo: a dimension across the plate's top, and the thickness dimension moved.
      await t.page.locator(tool("Dimension")).click();
      await click(t, 255, 207);
      await click(t, 863, 207);
      await click(t, 560, 186);
      await t.page.keyboard.press("Escape");
      await t.page.waitForTimeout(300);
      const m = t.page.mouse;
      await m.move(232, 176);
      await m.down();
      await m.move(232, 150, { steps: 8 });
      await m.up();
      await t.page.waitForTimeout(500);
    },
    run: async (t) => {
      await t.hover({ x: 560, y: 380 });
      await t.press("Control+z", "Ctrl+Z undoes…");
      await t.wait(900);
      await t.press("Control+z");
      await t.wait(900);
      await t.press("Control+y", "…Ctrl+Y redoes");
      await t.wait(1000);
      await t.click(tool("Save"), "Save (Ctrl+S)");
      await t.wait(1000);
      await t.hover(tool("PDF"), "PDF: an A4 PDF for the shop");
      await t.zoom(tool("PDF"), { scale: 1.6 });
      await t.wait(2000);
      await t.unzoom();
      await t.click(`${EDITOR} button[aria-label="Close"] >> nth=0`, "Close the editor");
      await t.wait(1200);
    },
  },
]);
