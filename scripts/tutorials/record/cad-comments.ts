import { clips, DEMO_IDS } from "../api";
import { demoModel, demoPartKey, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page with the sandbox robot standing in for its 3D (demoModel.ts). Recorded
// in order: step 3 adds the comment that step 5 replies to and opens the Author's view of.
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const ADD = 'button:text-is("+ Add comment"):visible';
const WINDOW = 'dialog[open][aria-label="Add a comment"], dialog[open]:has(textarea[placeholder="What should change?"])';
const COMMENTS = "div[data-comments]";
const SIDE_PLATE = demoPartKey("intake", "1690-26-201-01");
type T = { page: import("playwright-core").Page };
const cad = (t: T) => (t.page.evaluate.bind(t.page) as T["page"]["evaluate"]);
// Frame the intake's side plates (the CAD page keeps its viewer tools on window in dev).
const frameSidePlate = async (t: T) => {
  await cad(t)((k) => (window as unknown as { cadTools: { zoomTo: (keys: string[]) => void } }).cadTools.zoomTo([k]), SIDE_PLATE);
  await t.page.waitForTimeout(1500);
};
// Snips go to R2, which local dev doesn't have: the upload is answered here so the comment saves
// (its picture then shows as an empty box with the drawing on it).
const fakeSnipUpload = (t: T) => t.page.route("**/api/review-snips", (route) => route.fulfill({ json: { path: "review-snips/de30de30-5a1b-4000-8000-000000000001.jpg" } }));

export default clips([
  {
    id: "cad-comments/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Demo robot CAD page: press + Add comment; the Add a comment window floats over the 3D view; turn the robot a little behind it.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.click(ADD, "Press + Add comment");
        await t.waitFor(WINDOW);
        await t.caption("Add a comment floats over the 3D view");
        await t.wait(1500);
        await t.drag({ x: 560, y: 600 }, { dx: 150, dy: -30 }, { button: "right", ms: 1600, caption: "You can still turn and pick behind it" });
        await t.wait(1500);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comments/2",
    viewport: "pc",
    shot: "PC. With Add a comment open, click a plate's edge (the part chip appears in the window), then a hole on the same plate; point at the System | Robot switch.",
    start: CAD,
    prepare: async (t) => {
      await demoModel(t.page);
      await t.page.locator('button[aria-label="View options"]').waitFor();
      await frameSidePlate(t);
      await t.page.locator(ADD).first().click();
      await t.page.locator(WINDOW).first().waitFor();
    },
    run: async (t) => {
      try {
        await t.click(EDGE, "Click the edge it's about");
        await t.waitFor(`${WINDOW} >> text=Intake Side Plate`);
        await t.zoom(WINDOW, { scale: 1.3 });
        await t.caption("The window shows the part");
        await t.wait(1500);
        await t.unzoom();
        await t.click(HOLE, "Pick more: a hole on the same plate");
        await t.wait(1200);
        const where = `${WINDOW} [role="radiogroup"][aria-label="Where the comment goes"]`;
        await t.hover(where, "System or Robot: where it goes");
        await t.zoom(where, { scale: 1.5 });
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comments/3",
    viewport: "pc",
    shot: `PC. In Add a comment type "Hole is too close to the edge, move it 3 mm in", press 📷 Snip, drag a rectangle around the plate, circle the hole with the pen, press Confirm, then Add comment; the comment appears in the Comments column.`,
    start: CAD,
    prepare: async (t) => {
      await demoModel(t.page);
      await fakeSnipUpload(t);
      await t.page.locator('button[aria-label="View options"]').waitFor();
      await frameSidePlate(t);
      await t.page.locator(ADD).first().click();
      await t.page.locator(WINDOW).first().waitFor();
      await t.page.mouse.click(HOLE.x, HOLE.y);
      await t.page.waitForTimeout(500);
    },
    run: async (t) => {
      try {
        await t.type(`${WINDOW} textarea`, "Hole is too close to the edge, move it 3 mm in", "Say what should change");
        await t.click(`${WINDOW} button:has-text("Snip")`, "📷 Snip: a picture of the view");
        await t.wait(600);
        await t.drag(SNIP_FROM, SNIP_TO, { ms: 1200, caption: "Drag a rectangle around it" });
        await t.waitFor('dialog[open] button:text-is("Confirm")');
        await t.wait(800);
        const pen = 'dialog[open] [role="radiogroup"][aria-label="Tool"] >> text=Pen';
        if (await t.page.locator(pen).isVisible()) await t.click(pen, "✎ Pen: draw on it");
        else await t.caption("✎ Pen: draw on it");
        // Round the hole, where it lands in the Snip window's picture.
        const pic = (await t.page.locator('dialog[open]:has(button:text-is("Confirm")) img').boundingBox())!;
        const k = pic.width / (SNIP_TO.x - SNIP_FROM.x);
        await circle(t, { x: pic.x + (HOLE.x - SNIP_FROM.x) * k, y: pic.y + (HOLE.y - SNIP_FROM.y) * k, r: 22 * k });
        await t.wait(800);
        await t.click('dialog[open] button:text-is("Confirm")', "Confirm");
        await t.waitFor(`${WINDOW} button:text-is("Add comment")`);
        await t.wait(800);
        await t.click(`${WINDOW} button:text-is("Add comment")`, "Add comment");
        await t.waitFor(`${COMMENTS} >> text=Hole is too close to the edge`);
        await t.zoom(`${COMMENTS} li:has-text("Hole is too close to the edge")`, { scale: 1.4 });
        await t.caption("It's in the Comments column");
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comments/4",
    viewport: "pc",
    shot: "PC. Demo robot CAD page with a few comments: tick the box beside Comments so bubbles show in 3D; click a bubble (popup), press Open; close; hover a comment in the column (its face lights); click its part tag (the view flies to it).",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        const box = 'input[aria-label="Show comment tags in 3D"]';
        await t.zoom(box, { scale: 1.5 });
        await t.click(box, "Tick the box: comments as bubbles in 3D");
        await t.wait(600);
        await t.unzoom();
        const bubble = 'button[title*="roller shafts flex"]';
        await t.waitFor(bubble);
        await t.wait(1000);
        await t.click(bubble, "Click a bubble: its popup");
        await t.waitFor('button:text-is("Open")');
        await t.wait(1400);
        await t.click('button:text-is("Open")', "Open: the comment's window");
        await t.waitFor("dialog[open]");
        await t.wait(1600);
        await t.press("Escape", "Close it");
        await t.wait(600);
        const card = `${COMMENTS} li:has-text("roller shafts flex")`;
        await t.hover(card, "Hover a comment: its spot lights up");
        await t.wait(1500);
        await t.click(`${card} button:has-text("Roller Shaft")`, "Its part tag: fly to it close up");
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-comments/5",
    viewport: "pc",
    shot: `PC. Press Reply under a comment, type "Fixed in V13?", send; open the comment's ⋯ menu and pick Author's view (the camera moves to the saved view).`,
    start: CAD,
    prepare: async (t) => {
      await demoModel(t.page);
      await t.page.locator('button[aria-label="View options"]').waitFor();
      // Turned away from the view the comment was written from.
      await t.page.mouse.move(560, 600);
      await t.page.mouse.down({ button: "right" });
      await t.page.mouse.move(700, 520, { steps: 12 });
      await t.page.mouse.up({ button: "right" });
    },
    run: async (t) => {
      try {
        const card = `${COMMENTS} li:has-text("Hole is too close to the edge")`;
        await t.click(`${card} button:text-is("Reply")`, "Reply under a comment");
        await t.type(`${card} textarea`, "Fixed in V13?", "Type the answer");
        await t.press("Control+Enter", "Send it (Ctrl+Enter)");
        await t.waitFor(`${card} >> text=Fixed in V13?`);
        await t.wait(1200);
        await t.click(`${card} [aria-label="More"]`, "⋯: Author's view, Edit, Delete");
        await t.wait(800);
        await t.click('button:text-is("Author\'s view")', "Author's view: the view it was written from");
        await t.wait(2500);
      } finally {
        await endDemoModel();
      }
    },
  },
]);

// Found on the framed side plates (probe): an edge, a hole's wall, the snip's corners and the
// circle round the hole.
const EDGE = { x: 424, y: 450 }; // the front side plate's left edge
const HOLE = { x: 460, y: 447 }; // a hole's wall on it
const SNIP_FROM = { x: 415, y: 395 };
const SNIP_TO = { x: 615, y: 555 };

// A circle drawn with the mouse held down (the pen in the Snip window).
async function circle(t: { page: import("playwright-core").Page; hover: (p: { x: number; y: number }) => Promise<void> }, c: { x: number; y: number; r: number }) {
  await t.hover({ x: c.x + c.r, y: c.y });
  const m = t.page.mouse;
  await m.down();
  for (let i = 1; i <= 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    await m.move(c.x + c.r * Math.cos(a), c.y + c.r * Math.sin(a));
    await t.page.waitForTimeout(18);
  }
  await m.up();
}
