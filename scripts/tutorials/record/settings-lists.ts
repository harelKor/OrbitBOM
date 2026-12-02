import { clips } from "../api";
import { robotsPanel } from "../inventory";

// What these add to the team's lists (Titanium Gr5, 1/4" Hex, Needs repair) goes with the next
// seed (seed.ts wipe), and the Demo Bot's Batch layouts link with the robot.
// The document's workspace link: Save keeps it as it is, so Open ↗ shows at once (a link to a
// tab, …/e/…, is saved as the document's link and Open ↗ shows only after the page loads again).
const LAYOUTS_LINK = "https://cad.onshape.com/documents/1690de30a11c0de5b47c4a1e/w/1690de30b22d1ef6c58d5b2f";

export default clips([
  {
    id: "settings-lists/1",
    viewport: "pc",
    shot: "PC. Settings → Materials: type “Titanium”, click + Add material; click the new name, change it to “Titanium Gr5”, press Enter; Saved.",
    start: "/settings?tab=materials",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.type('main input[placeholder="Material, e.g. Titanium"]', "Titanium", "Type a new material");
      await t.click('main button:text-is("+ Add material")', "+ Add material");
      const added = 'main input[aria-label="Material name"] >> nth=-1';
      await t.page.waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>('main input[aria-label="Material name"]')].some((i) => i.value === "Titanium"));
      await t.zoom(added, { scale: 1.5 });
      await t.caption("It's on the list");
      await t.wait(1400);
      await t.type(added, "Titanium Gr5", "Click a name to rename it", { replace: true });
      await t.press("Enter", "Enter saves it");
      await t.caption("Saved: items that have it are renamed too");
      await t.wait(2600);
    },
  },
  {
    id: "settings-lists/2",
    viewport: "pc",
    shot: "PC. Settings → Bores: type ‘1/4\" Hex’, click + Add bore; the new bore appears in the grid.",
    start: "/settings?tab=bores",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.type(`main input[placeholder='Bore, e.g. 1/4" Hex']`, '1/4" Hex', "Type a bore");
      await t.click('main button:text-is("+ Add bore")', "+ Add bore");
      await t.page.waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>('main input[aria-label="Bore name"]')].some((i) => i.value === '1/4" Hex'));
      await t.caption("Every Global Bore list field offers it now");
      await t.zoom('main input[aria-label="Bore name"] >> nth=-1', { scale: 1.5 });
      await t.wait(2800);
    },
  },
  {
    id: "settings-lists/3",
    viewport: "pc",
    shot: "PC. Settings → Conditions: pick orange in the colour box, type “Needs repair”, click + Add condition; on it click Everywhere, tick Electrical & Control; the chip reads Only for Electrical.",
    start: "/settings?tab=conditions",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      const color = 'main form input[type="color"][aria-label="Color"]';
      await t.hover(color, "Pick a colour");
      // The browser's own colour window isn't part of the page: the pick is set on the box.
      await t.page.locator(color).fill("#f97316");
      await t.wait(700);
      await t.type('main input[placeholder="New condition"]', "Needs repair", "Name it");
      await t.click('main button:text-is("+ Add condition")', "+ Add condition");
      const card = 'main div.panel:has(input[aria-label="Condition name"][value="Needs repair"])';
      await t.waitFor(card);
      await t.zoom(card, { scale: 1.5 });
      await t.caption("Offered everywhere at first");
      await t.wait(1200);
      await t.click(`${card} button:has-text("Everywhere")`, "Click Everywhere");
      await t.unzoom();
      await t.click('div[role="dialog"] label:has-text("Electrical & Control") input[type="checkbox"]', "Tick Electrical & Control");
      await t.press("Escape");
      await t.waitFor(`${card} button:has-text("Only for Electrical")`);
      await t.zoom(card, { scale: 1.5 });
      await t.caption("Only for Electrical: offered there only");
      await t.wait(2600);
    },
  },
  {
    id: "settings-lists/4",
    viewport: "pc",
    shot: "PC. Settings → Batch layouts: paste an Onshape document link in Demo Bot's box, click Save; Saved shows and Open ↗ appears.",
    start: "/settings?tab=layouts",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
      await page.evaluate((text) => navigator.clipboard.writeText(text), LAYOUTS_LINK);
    },
    run: async (t) => {
      const row = 'main li:has(input[aria-label="Demo Bot Batch Layouts document"])';
      await t.zoom(row, { scale: 1.4 });
      await t.click(`${row} input`, "Demo Bot's box: paste the document's link");
      await t.press("Control+V");
      await t.wait(900);
      await t.click(`${row} button:text-is("Save")`, "Save");
      await t.waitFor(`${row} p:text-is("Saved.")`);
      await t.caption("Saved, and Open ↗ opens it in Onshape");
      await t.hover(`${row} a:has-text("Open")`);
      await t.wait(2600);
    },
  },
]);
