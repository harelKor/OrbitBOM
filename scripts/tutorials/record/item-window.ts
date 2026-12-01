import { clips } from "../api";
import { card, fakeStores, freshInventory, robotsPanel, WIN } from "../inventory";

const GEAR = card("gear36"); // 36T gear: 1 on the shelf, still tagged 2026, linked to its store
const MENU = `${WIN} button:has(span.sr-only:text-is("Photo and link options"))`;
const POP = 'div[role="dialog"]';

export default clips([
  {
    id: "item-window/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Tap a gear card; the window opens. Point at the blue name, tap the 2026 season tag so it turns green 2027, tap the condition tag and pick Worn.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await fakeStores(page);
    },
    run: async (t) => {
      // Still tagged 2026: in the category's 2026 fold.
      const fold = 'main button[aria-expanded]:has-text("2026 items")';
      await t.scrollTo(fold);
      await t.click(fold, "Last season's gears");
      await t.scrollTo(GEAR);
      await t.click(`${GEAR} .thumb-well`, "Tap a card: its window");
      await t.waitFor(`${WIN} select[aria-label="Condition"]`);
      await t.hover(`${WIN} h2 a`, "Blue name: it opens the store's page");
      await t.wait(1600);
      await t.zoom(`${WIN} button[aria-label="Season 2026"]`, { scale: 1.5 });
      await t.click(`${WIN} button[aria-label="Season 2026"]`, "Red 2026: tap it once checked");
      await t.waitFor(`${WIN} button[aria-label="Season 2027"]`);
      await t.caption("Green 2027: checked this season");
      await t.wait(1500);
      await t.select(`${WIN} select[aria-label="Condition"]`, "Worn", "The condition: pick Worn");
      await t.wait(2000);
    },
  },
  {
    id: "item-window/2",
    viewport: "phone",
    shot: "Phone. In the gear's window, tap + once, then tap the Season needs box, type 6 and tap away; the red “4 short” appears.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await page.locator('main button[aria-expanded]:has-text("2026 items")').click();
      await page.locator(`${GEAR} .thumb-well`).click();
      await page.locator(`${WIN} input[aria-label="Season needs"]`).waitFor();
    },
    run: async (t) => {
      await t.zoom(`${WIN} input[aria-label="Season needs"]`, { scale: 1.3 });
      await t.click(`${WIN} button[aria-label="One more"]`, "+ : one more on the shelf");
      await t.wait(1200);
      await t.type(`${WIN} input[aria-label="Season needs"]`, "6", "Season needs: 6");
      await t.click(`${WIN} span:text-is("Season needs")`, "Tap away");
      await t.waitFor(`${WIN} span:has-text("4 short")`);
      await t.zoom(`${WIN} span:has-text("4 short")`, { scale: 1.6 });
      await t.caption("Fewer than needed: 4 short");
      await t.wait(2400);
    },
  },
  {
    id: "item-window/3",
    viewport: "phone",
    shot: "Phone. Type a note in Notes, tap away. Scroll to Used in (3), open it, tap a part so its window opens; close it.",
    start: "/inventory/c/bearings",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await page.locator(`${card("bearing")} .thumb-well`).click();
      await page.locator(`${WIN} textarea`).waitFor();
    },
    run: async (t) => {
      await t.scrollTo(`${WIN} textarea`);
      await t.type(`${WIN} textarea`, "Only 2 have the long hub", "Notes: for whoever takes it next");
      await t.click(`${WIN} span:text-is("Season needs")`, "Tap away: saved");
      await t.wait(1000);
      const used = `${WIN} button[aria-expanded]:has-text("Used in")`;
      await t.scrollTo(used);
      await t.click(used, "Used in (3): the parts that use it");
      await t.click(`${WIN} button[aria-expanded]:has-text("Shooter")`, "By robot and system");
      await t.click(`${WIN} li button:has-text("Flanged Bearing")`, "Tap a part: its window");
      await t.waitFor('dialog[open] >> nth=1');
      await t.wait(2200);
      await t.click('dialog[open]:has-text("Delete part") button[aria-label="Close"]', "Close it");
      await t.wait(1200);
    },
  },
  {
    id: "item-window/4",
    viewport: "phone",
    shot: "Phone. Tap ⋮ on the picture; it has Take photo and Upload photo. Then on an unlinked item, type in the bottom search box and tap a store result.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await fakeStores(page, {
        "48t": [
          {
            title: '48T 20 DP Aluminum Spur Gear, 1/2" Hex Bore',
            image: "/categories/gears.png",
            offers: [
              { vendor: "WCP", url: "https://wcproducts.com/products/20dp-gears", title: '48T 20 DP Aluminum Spur Gear, 1/2" Hex Bore', image: "/categories/gears.png", price: 15.99 },
              { vendor: "REV", url: "https://www.revrobotics.com/rev-21-2648/", title: "48T 20 DP Gear", image: "/categories/gears.png", price: 16.5 },
            ],
          },
          { title: "48T 20 DP Steel Gear (3/8 Hex)", image: "/categories/gears.png", offers: [{ vendor: "AndyMark", url: "https://www.andymark.com/products/48t-gear", title: "48T 20 DP Steel Gear (3/8 Hex)", image: "/categories/gears.png", price: 18 }] },
        ],
      });
      await page.locator(`${card("gear48")} .thumb-well`).click();
      await page.locator(MENU).waitFor();
    },
    run: async (t) => {
      await t.click(MENU, "⋮ on the picture");
      await t.hover(`${POP} button:has-text("Take photo")`, "Take photo: the phone's camera");
      await t.wait(1200);
      await t.hover(`${POP} button:has-text("Upload photo")`, "Or Upload photo");
      await t.wait(1200);
      await t.press("Escape");
      const box = `${WIN} input[aria-label="Link to a product"]`;
      await t.scrollTo(box);
      await t.caption("No store link yet: search at the bottom");
      await t.wait(1200);
      await t.type(box, "48T 20 DP gear", "Search the stores", { replace: true });
      const result = `${WIN} div[role="button"]:has-text("Hex Bore")`;
      await t.waitFor(result, { timeout: 15_000 });
      await t.wait(1000);
      await t.click(`${result} button:has-text("WCP")`, "Tap a store: linked, price too");
      await t.waitFor(`${WIN} :text("Linked the product.")`);
      await t.wait(2200);
    },
  },
  {
    id: "item-window/5",
    viewport: "pc",
    shot: "PC. In an item window, open History, then click the pencil; change the name, click Save; the window shows “Saved.”",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
      await page.locator(`${card("gear14")} .thumb-well`).click();
      await page.locator(`${WIN} summary:has-text("History")`).waitFor();
    },
    run: async (t) => {
      await t.zoom(WIN, { scale: 1.3 });
      await t.click(`${WIN} summary:has-text("History")`, "History: every change");
      await t.wait(1800);
      await t.click(`${WIN} button[aria-label="Edit item"]`, "The pencil: the full form");
      const name = `${WIN} #item-name`;
      await t.waitFor(name);
      await t.wait(1000);
      await t.type(name, '14T 20 DP 1/2" Hex Gear (steel)', "Change the name", { replace: true });
      await t.click(`${WIN} button:text-is("Save")`, "Save");
      await t.waitFor(`${WIN} p:text-is("Saved.")`);
      await t.caption("Saved.");
      await t.wait(2000);
    },
  },
]);
