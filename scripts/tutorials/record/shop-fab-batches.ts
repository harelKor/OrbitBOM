import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const FAB = `/robots/${R}/fab`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const select = (name: string) => `main [aria-label="Select ${name}"]`;
// A batch card, by one of its parts' names.
const batchOf = (name: string) => `[data-batch-card]:has-text("${name}")`;
const batch = (name: string) => `main ${batchOf(name)}`;
const BAR = 'div.sticky:has(select[aria-label="Batch to add to"])';
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const OPTION = (text: string) => `div[role="dialog"] button:has-text("${text}")`;

// The robots column folded, so Shop Fab has the width (4 cards a row).
async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

// shop-fab-batches/6 (Upload G-code) isn't recorded: the upload goes to R2, which local dev hasn't.
export default clips([
  {
    id: "shop-fab-batches/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Open the left panel, tap Shop Fab; tap Machines at the top and pick Laser; tap Materials and pick one material box.",
    start: `/robots/${R}`,
    warm: [FAB],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open the left panel");
      await t.click(`aside a[href="${FAB}"]`, "Shop Fab");
      await t.waitFor('main h1:has-text("Shop Fab")');
      await t.wait(800);
      await t.click('main button:has-text("Machines")', "Machines: one box per machine");
      await t.wait(900);
      await t.click('main a[href*="machine=laser"]:visible', "Pick the laser");
      await t.waitFor('main h1:has-text("Shop Fab · Laser")');
      await t.wait(900);
      await t.click('main button:has-text("Materials")', "Materials: one box per stock");
      await t.wait(900);
      await t.click('main button[aria-pressed]:has-text("6061-T6 3mm Plate")', "Pick one");
      await t.wait(600);
      await t.scrollBy(260);
      await t.caption("Only the laser's 3 mm plates");
      await t.wait(2200);
    },
  },
  {
    id: "shop-fab-batches/2",
    viewport: "pc",
    shot: "PC. Shop Fab with Released parts: press ＋ Batch, tap three Released cards of the same material; the bottom bar counts them. Then drag a box over two more.",
    start: FAB,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:text-is("＋ Batch")', "Press ＋ Batch");
      await t.wait(500);
      await t.scrollTo(card("drivetrain", "1690-26-102-05"));
      await t.click(select("Battery Plate"), "Tap the parts to cut together");
      await t.click(select("Electronics Plate"));
      await t.click(select("Bumper Bracket"));
      await t.zoom(`${BAR} span:has-text("selected")`, { scale: 1.5 });
      await t.caption("The bar counts them");
      await t.wait(1600);
      await t.unzoom();
      const a = await t.page.locator(card("drivetrain", "1690-26-102-05")).boundingBox();
      const b = await t.page.locator(card("drivetrain", "1690-26-102-06")).boundingBox();
      if (!a || !b) throw new Error("No Camera Plate / Corner Gusset card");
      await t.drag({ x: a.x - 6, y: a.y + 30 }, { x: b.x + b.width - 30, y: b.y + b.height - 50 }, { ms: 1400, caption: "Or drag a box over more" });
      await t.wait(1800);
    },
  },
  {
    id: "shop-fab-batches/3",
    viewport: "pc",
    shot: "PC. With cards picked, leave New batch, press ✓ Create batch; the batch appears under Ready to Fab. Then drag one more Released card onto it.",
    start: FAB,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await page.locator('main button:text-is("＋ Batch")').click();
      for (const name of ["Battery Plate", "Electronics Plate", "Bumper Bracket", "Camera Plate", "Corner Gusset"]) await page.locator(select(name)).click();
      await scrollAt(page, card("drivetrain", "1690-26-102-05"), 380);
    },
    run: async (t) => {
      await t.zoom(BAR, { scale: 1.3 });
      await t.caption("New batch, at the laser");
      await t.wait(1600);
      await t.click(`${BAR} button:text-is("✓ Create batch")`, "✓ Create batch");
      await t.unzoom();
      await t.waitFor(batch("Battery Plate"));
      // Released on top, Ready to Fab under it: both on screen for the drag.
      const top = await t.page.locator(section("Released")).evaluate((el) => el.getBoundingClientRect().top);
      await t.scrollBy(top - 90);
      await t.caption("It's under Ready to Fab");
      await t.zoom(batch("Battery Plate"), { scale: 1.3 });
      await t.wait(1600);
      await t.unzoom();
      await t.drag(card("drivetrain", "1690-26-102-04"), batch("Battery Plate"), { ms: 1300, caption: "Drag one more onto it" });
      await t.waitFor(`${batch("Battery Plate")}:has-text("Radio Mount")`);
      await t.zoom(batch("Battery Plate"), { scale: 1.3 });
      await t.wait(2000);
    },
  },
  {
    id: "shop-fab-batches/4",
    viewport: "pc",
    shot: "PC. On the new batch card pick your name in the maker box (the card glows), open the batch, set priority to High, then press My batches at the top.",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, batch("Bellypan"), 300);
    },
    run: async (t) => {
      const maker = `${batch("Bellypan")} select[aria-label^="Who makes"]`;
      await t.zoom(batch("Bellypan"), { scale: 1.4 });
      await t.select(maker, "Demo Admin", "Pick your name: who's making it");
      await t.caption("Yours: the card glows");
      await t.wait(1600);
      await t.unzoom();
      await t.click(`${batch("Bellypan")} [aria-label^="Open the"]`, "Tap the card to open it");
      await t.wait(900);
      await t.select('select[aria-label^="Priority of"]', "critical", "Priority: High");
      await t.wait(1400);
      await t.scrollTo('main button:text-is("My batches")');
      await t.click('main button:text-is("My batches")', "My batches: only yours");
      await t.wait(2200);
    },
  },
  {
    id: "shop-fab-batches/5",
    viewport: "pc",
    shot: "PC. On a laser batch card click the download icon to show the menu (Layout, All STEP, Layout DXF, All DXF), click All DXF; the zip downloads.",
    start: FAB,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      // The zip comes from Onshape, which local dev hasn't: answer it with an empty file so the
      // click ends as it does live (the browser saves it; nothing shows on the page).
      await page.route(/\/api\/groups\/[^/]+\/dxf$/, (route) => route.fulfill({ body: Buffer.alloc(0), contentType: "application/zip", headers: { "content-disposition": 'attachment; filename="batch.zip"' } }));
      await scrollAt(page, batch("Arm Gusset"), 300);
    },
    run: async (t) => {
      await t.click(`${batch("Arm Gusset")} button:has(span.sr-only:has-text("Download"))`, "Tap the batch's download icon");
      await t.waitFor(OPTION("All DXF"));
      await t.zoom(`div[role="dialog"]:has(button:has-text("All DXF"))`, { scale: 1.5 });
      await t.caption("Only what fits this batch");
      await t.wait(2200);
      await t.hover(OPTION("All DXF"), "All DXF: one zip, named with how many to cut");
      await t.wait(1200);
      await t.click(OPTION("All DXF"));
      await t.unzoom();
      await t.wait(1500);
    },
  },
  {
    id: "shop-fab-batches/7",
    viewport: "pc",
    shot: "PC. Tap the batch's status pill, pick In Process 1 (shows Cutting); the batch moves to In process. Then pick Ready for QA; it moves to Finished.",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, batch("Arm Gusset"), 300);
    },
    run: async (t) => {
      await t.click(`${batch("Arm Gusset")} button[aria-haspopup="dialog"]:has-text("Ready to Fab")`, "Tap the batch's status");
      await t.click(OPTION("Cutting"), "Cutting: In Process 1 at the laser");
      await t.waitFor(`${section("In process")} ${batchOf("Arm Gusset")}`);
      await t.scrollTo(batch("Arm Gusset"));
      await t.caption("The whole batch is in process");
      await t.wait(1800);
      await t.click(`${batch("Arm Gusset")} button[aria-haspopup="dialog"]:has-text("Cutting")`, "All cut? Tap it again");
      await t.click(OPTION("Ready for QA"), "Ready for QA");
      await t.waitFor(`${section("Finished")} ${batchOf("Arm Gusset")}`);
      await t.scrollTo(batch("Arm Gusset"));
      await t.caption("Finished");
      await t.wait(2200);
    },
  },
]);
