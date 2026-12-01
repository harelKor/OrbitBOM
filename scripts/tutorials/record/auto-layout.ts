import type { Page } from "playwright-core";
import { clips, DEMO_IDS, type Tape } from "../api";
import { demoLayout } from "../demoLayout";

const R = DEMO_IDS.robot;
const FAB = `/robots/${R}/fab`;
const batch = (name: string) => `main [data-batch-card]:has-text("${name}")`;
const WINDOW = 'dialog[open]:has(h2:has-text("Auto Layout"))';
const SHEET = `${WINDOW} svg.touch-none`;
const COPY = `${SHEET} > g`;
const FIELD = (label: string) => `${WINDOW} label:has(> span:text-is("${label}"))`;
// The Climber's laser batch: Winch Plate ×4 and Arm Gusset ×2.
const BATCH = "Winch Plate";

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

// Auto Layout reads the parts' 3D shapes from R2, which local dev hasn't: demoLayout stands in
// with the 3D sandbox's plates (scripts/tutorials/demoLayout.ts).
async function setup(page: Page, open: boolean) {
  await robotsPanel(page, false);
  await demoLayout(page);
  await scrollAt(page, batch(BATCH), 260);
  if (!open) return;
  await page.locator(`${batch(BATCH)} [aria-label^="Open the"]`).click();
  await page.locator('main [data-batch-panel] button:has-text("Auto Layout")').click();
  await page.locator(COPY).first().waitFor();
}

// A copy's centre on screen.
async function centre(t: Tape, n: number) {
  const box = await t.page.locator(`${COPY} >> nth=${n}`).boundingBox();
  if (!box) throw new Error(`No copy ${n} on the sheet`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// auto-layout/7 (Onshape Layout) isn't recorded: it makes an assembly in Onshape.
export default clips([
  {
    id: "auto-layout/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Shop Fab: open a laser batch of 4 plates, press Auto Layout; the window opens with the parts nested on a sheet.",
    start: FAB,
    prepare: async ({ page }) => setup(page, false),
    run: async (t) => {
      await t.click(`${batch(BATCH)} [aria-label^="Open the"]`, "Open a laser batch");
      await t.click('main [data-batch-panel] button:has-text("Auto Layout")', "Press Auto Layout");
      await t.waitFor(COPY);
      await t.caption("The parts, nested on a sheet");
      await t.wait(3000);
    },
  },
  {
    id: "auto-layout/2",
    reseed: true,
    viewport: "pc",
    shot: "PC. In Auto Layout, point at the Recommended stock on shelf line, then click its map icon; the shop map flies to the shelf.",
    start: FAB,
    prepare: async ({ page }) => setup(page, true),
    run: async (t) => {
      const line = `${WINDOW} div.rounded-lg:has-text("Recommended stock on shelf")`;
      await t.hover(line, "Recommended stock on shelf");
      await t.zoom(line, { scale: 1.5 });
      await t.wait(2400);
      await t.click(`${line} button[aria-label="Where the stock is"]`, "The map icon: where it is");
      await t.unzoom();
      await t.waitFor('dialog[open]:has(h2:has-text("Where the stock is"))');
      await t.wait(4000);
    },
  },
  {
    id: "auto-layout/3",
    reseed: true,
    viewport: "pc",
    shot: "PC. In Auto Layout change Gap from 8 to 5, then pick Custom width… and type 600; the parts re-nest and Nested size changes.",
    start: FAB,
    prepare: async ({ page }) => setup(page, true),
    run: async (t) => {
      await t.zoom(`${WINDOW} fieldset`, { scale: 1.4 });
      await t.click(`${FIELD("Gap")} input`, "Gap: 5 mm between parts");
      await t.press("Control+a");
      await t.press("5");
      await t.wait(1400);
      await t.select(`${FIELD("Sheet")} select`, "custom", "Sheet: Custom width…");
      // The field never takes less than 50 mm, so a select-all-and-type ends up at 5000: replace
      // the "125" of 1250 instead ("60", then "600").
      await t.click(`${FIELD("Width")} input`, "Type the width: 600 mm");
      await t.press("End");
      await t.press("ArrowLeft");
      await t.press("Shift+Home");
      await t.press("6");
      await t.press("0");
      await t.unzoom();
      await t.caption("Nested again: see Nested size");
      await t.wait(1200);
      await t.zoom(`${WINDOW} fieldset div.ml-auto`, { scale: 1.5 });
      await t.wait(2200);
    },
  },
  {
    id: "auto-layout/4",
    reseed: true,
    viewport: "pc",
    shot: "PC. In Auto Layout drag one part to an empty corner, press R, then → twice; drag it onto another part to show red, then press Re-nest.",
    start: FAB,
    prepare: async ({ page }) => setup(page, true),
    run: async (t) => {
      // The stock piece's outline (the sheet's first rect).
      const sheet = await t.page.locator(`${SHEET} > rect >> nth=0`).boundingBox();
      if (!sheet) throw new Error("No sheet");
      const from = await centre(t, 0);
      const corner = { x: sheet.x + sheet.width * 0.72, y: sheet.y + sheet.height * 0.22 };
      await t.drag(from, corner, { ms: 1300, caption: "Drag a part to move it" });
      await t.wait(600);
      await t.press("r", "R turns it 90°");
      await t.wait(900);
      await t.press("ArrowRight", "→ turns it 5°");
      await t.wait(500);
      await t.press("ArrowRight");
      await t.wait(1000);
      const moved = await centre(t, 0);
      const other = await centre(t, 2);
      await t.drag(moved, other, { ms: 1300, caption: "Too close: red" });
      await t.waitFor(`${WINDOW} span:has-text("too close or off the sheet")`);
      await t.wait(1800);
      await t.click(`${WINDOW} button:text-is("Re-nest")`, "Re-nest packs them again");
      await t.wait(2200);
    },
  },
  {
    id: "auto-layout/5",
    reseed: true,
    viewport: "pc",
    shot: "PC. Double-click a part in the layout; the 3D window opens with the green face; press Flip, close it; the part's outline on the sheet changes.",
    start: FAB,
    prepare: async ({ page }) => setup(page, true),
    run: async (t) => {
      await t.zoom(`${COPY} >> nth=0`, { scale: 1.5 });
      await t.caption("Winch Plate leans this way");
      await t.wait(1600);
      await t.unzoom();
      await t.doubleClick(await centre(t, 0), "Double-click a part: its 3D view");
      const preview = 'dialog[open]:has(button:text-is("Flip"))';
      await t.waitFor(`${preview} canvas`);
      await t.caption("Green: the face on the sheet");
      await t.wait(2600);
      await t.click(`${preview} button:text-is("Flip")`, "Flip it");
      await t.waitFor(`${preview} button:text-is("Automatic")`);
      await t.wait(1800);
      await t.press("Escape", "Close it");
      await t.waitFor(COPY);
      await t.zoom(`${COPY} >> nth=0`, { scale: 1.5 });
      await t.caption("Flipped: it leans the other way");
      await t.wait(2600);
    },
  },
  {
    id: "auto-layout/6",
    reseed: true,
    viewport: "pc",
    shot: "PC. In Auto Layout of a laser batch press Layout DXF; the file downloads.",
    start: FAB,
    prepare: async ({ page }) => {
      await setup(page, true);
      // The DXF is drawn from the parts' 3D shapes in R2, which local dev hasn't: answer it with an
      // empty file so the click ends as it does live (the browser saves it; nothing shows on the page).
      await page.route(/\/api\/groups\/[^/]+\/layout-dxf$/, (route) => route.fulfill({ body: Buffer.alloc(0), contentType: "application/dxf", headers: { "content-disposition": 'attachment; filename="layout.dxf"' } }));
    },
    run: async (t) => {
      await t.caption("A laser batch's layout");
      await t.wait(1400);
      await t.hover(`${WINDOW} button:text-is("Layout DXF")`, "Layout DXF: the whole sheet, one file");
      await t.zoom(`${WINDOW} button:text-is("Layout DXF")`, { scale: 1.5 });
      await t.wait(1200);
      await t.click(`${WINDOW} button:text-is("Layout DXF")`, "Ready for the laser's software");
      await t.wait(2200);
    },
  },
]);
