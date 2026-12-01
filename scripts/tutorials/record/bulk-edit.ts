import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const elevator = `/robots/${R}/systems/${DEMO_IDS.system("elevator")}`;
const card = (key: string) => `#part-${demoId(`part:elevator:${key}`)}`;
const BAR = 'div.fixed:has(select[aria-label="Field"])';
const OPTION = (text: string) => `div[role="dialog"] li button:has-text("${text}")`;
// The Elevator's six plates nobody set up yet.
const PLATES = ["1690-26-502-01", "1690-26-502-02", "1690-26-511-02", "1690-26-511-03", "1690-26-521-01", "1690-26-521-02"];
const NAMES = ["Elevator Side Plate L", "Elevator Side Plate R", "Carriage Back Plate", "Carriage Top Plate", "Stage Cross Plate", "Belt Clamp Plate"];

async function bulkOn(page: Page, pick: string[] = []) {
  await page.locator('main button:text-is("Bulk edit")').click();
  await page.locator(BAR).waitFor();
  for (const name of pick) await page.locator(`[aria-label="Select ${name}"]`).click();
}

// bulk-edit/3 (picking parts in the system's 3D View) isn't recorded: local dev has no built model.
export default clips([
  {
    id: "bulk-edit/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. System page in Cards: click Bulk edit; the bottom bar shows '0 selected'.",
    start: elevator,
    run: async (t) => {
      await t.click('main button:text-is("Bulk edit")', "Press Bulk edit");
      await t.waitFor(BAR);
      await t.caption("A bar opens at the bottom: 0 selected");
      await t.zoom(`${BAR} span:text-is("0 selected")`, { scale: 1.6 });
      await t.wait(2500);
    },
  },
  {
    id: "bulk-edit/2",
    viewport: "pc",
    as: "cad",
    shot: "PC. Bulk edit on: click two cards, then drag a box from empty space across a row of cards (they all turn picked); open Type → COTS and press Select all.",
    start: elevator,
    prepare: async ({ page }) => {
      await bulkOn(page);
      await page.locator(card(PLATES[0])).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 330));
    },
    run: async (t) => {
      await t.click(`[aria-label="Select ${NAMES[0]}"]`, "Tap the cards you want");
      await t.click(`[aria-label="Select ${NAMES[1]}"]`);
      await t.wait(800);
      // From the empty space right of the last card in the row below, back across it.
      const row = await t.page.locator(card(PLATES[4])).boundingBox();
      const top = (row?.y ?? 500) + 30;
      await t.drag({ x: 1000, y: top }, { x: (row?.x ?? 200) + 40, y: top + 120 }, { ms: 1400, caption: "Or draw a box across them" });
      await t.wait(1600);
      // Back to the top: in Bulk edit the cards' pick buttons cover the sticky bar where they pass under it.
      await t.scrollBy(-1500);
      await t.click('main button[aria-haspopup="dialog"]:has-text("Type:")', "Filter first: Type");
      await t.click(OPTION("COTS"), "COTS");
      await t.wait(800);
      await t.click(`${BAR} button:has-text("Select all")`, "Select all: every part shown");
      await t.wait(2200);
    },
  },
  {
    id: "bulk-edit/4",
    viewport: "pc",
    as: "cad",
    shot: "PC. Bulk edit with 6 plates picked: choose Material, search '6 mm', pick it, Apply; then choose Process 1, pick Laser, Apply; the cards show the new material and machine.",
    start: elevator,
    captionAt: "top",
    prepare: async ({ page }) => {
      await bulkOn(page, NAMES);
      await page.locator(card(PLATES[0])).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 120));
    },
    run: async (t) => {
      await t.caption("6 plates picked");
      await t.wait(1200);
      await t.select(`${BAR} select[aria-label="Field"]`, "material", "Choose Material");
      await t.click(`${BAR} button[aria-haspopup="dialog"]`, "Pick the value");
      await t.type('div[role="dialog"] input[placeholder="Search material…"]', "6 mm");
      await t.click(OPTION("6 mm Aluminum 6061"));
      await t.click(`${BAR} button:text-is("Apply")`, "Apply");
      await t.wait(1500);
      await t.select(`${BAR} select[aria-label="Field"]`, "process1", "Then Process 1");
      await t.select(`${BAR} select[aria-label="Value"]`, "laser", "Laser");
      await t.click(`${BAR} button:text-is("Apply")`, "Apply");
      await t.waitFor(`${card(PLATES[0])} button:has-text("Laser")`);
      await t.caption("Every plate: 6 mm Aluminum, Laser");
      await t.zoom(card(PLATES[1]), { scale: 1.4 });
      await t.wait(2500);
    },
  },
  {
    id: "bulk-edit/5",
    viewport: "pc",
    as: "cad",
    shot: "PC. Bulk edit bar: hover Reset specs, click Done; the bottom bar closes.",
    start: elevator,
    prepare: async ({ page }) => bulkOn(page, NAMES.slice(0, 2)),
    run: async (t) => {
      await t.zoom(BAR, { scale: 1.4 });
      await t.hover(`${BAR} button:text-is("Reset specs")`, "Reset specs: back to blank (it asks first)");
      await t.wait(2200);
      await t.click(`${BAR} button:text-is("Done")`, "Done leaves Bulk edit");
      await t.unzoom();
      await t.wait(1800);
    },
  },
]);
