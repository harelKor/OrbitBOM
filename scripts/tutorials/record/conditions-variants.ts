import type { Page } from "playwright-core";
import { clips } from "../api";
import { card, freshInventory, WIN } from "../inventory";

// Opens a demo item's window from its card (before the recording starts).
const openItem = async (page: Page, key: string) => {
  await page.locator(`${card(key)} .thumb-well`).click();
  await page.locator(`${WIN} summary:has-text("History")`).waitFor();
  await page.waitForTimeout(600);
};

export default clips([
  {
    id: "conditions-variants/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Open a bearing item, tap the dashed Condition tag, pick Worn; the tag turns its colour and the card's left edge matches after closing.",
    start: "/inventory/c/bearings",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const bearing = card("bearing");
      await t.click(`${bearing} .thumb-well`, "Open the bearing");
      const tag = `${WIN} select[aria-label="Condition"]`;
      await t.waitFor(tag);
      await t.zoom(tag, { scale: 1.5 });
      await t.caption("No condition yet: the dashed tag");
      await t.wait(1400);
      await t.select(tag, "Worn", "Tap it, pick Worn");
      await t.caption("Saved: the tag takes its colour");
      await t.wait(1600);
      await t.unzoom();
      await t.click(`${WIN} button[aria-label="Close"]`, "Close the window");
      await t.scrollTo(bearing);
      await t.zoom(bearing, { scale: 1.3 });
      await t.caption("The card's left edge matches");
      await t.wait(2200);
    },
  },
  {
    id: "conditions-variants/2",
    viewport: "phone",
    shot: "Phone. In a motor item with 3 in stock, tap the condition tag and pick Defective; the count goes to 0 and a Defective row shows 3 “not counted”.",
    start: "/inventory/c/motors",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openItem(page, "cim");
    },
    run: async (t) => {
      await t.zoom(`${WIN} select[aria-label="Condition"]`, { scale: 1.3 });
      await t.caption("3 CIM motors on the shelf");
      await t.wait(1400);
      await t.select(`${WIN} select[aria-label="Condition"]`, "Defective", "Condition → Defective");
      await t.waitFor(`${WIN} li:has-text("not counted")`);
      await t.zoom(`${WIN} li:has-text("not counted")`, { scale: 1.4 });
      await t.caption("The count is 0: 3 Defective, not counted");
      await t.wait(2600);
    },
  },
  {
    id: "conditions-variants/3",
    viewport: "phone",
    shot: "Phone. Open a gear with 5 New, tap + Add variant; a New 5 row and a Worn 0 row appear; tap + twice on Worn and type “scratched” in its Note.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openItem(page, "gear48");
    },
    run: async (t) => {
      const add = `${WIN} button:has-text("+ Add variant")`;
      await t.scrollTo(add);
      await t.zoom(add, { scale: 1.3 });
      await t.caption("5 New on the shelf");
      await t.wait(1200);
      await t.click(add, "+ Add variant");
      const worn = `${WIN} li:has(button[aria-label="One more Worn"])`;
      await t.waitFor(worn);
      await t.caption("New 5, and a new Worn row with 0");
      await t.wait(1600);
      await t.click(`${worn} button[aria-label="One more Worn"]`, "+ on Worn");
      await t.click(`${worn} button[aria-label="One more Worn"]`, "+ again: 2 Worn");
      await t.type(`${worn} input[aria-label="Variant note"]`, "scratched", "A short note");
      await t.press("Enter");
      await t.wait(2000);
    },
  },
  {
    id: "conditions-variants/4",
    viewport: "phone",
    shot: "Phone. On the gear's card (dots: 5 New, 2 Worn), tap −; the Take from menu shows both; tap Worn; the dots read 5 and 1.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const gear = card("gear30");
      await t.scrollTo(gear);
      await t.zoom(gear, { scale: 1.2 });
      await t.caption("The dots: 5 New, 2 Worn");
      await t.wait(1500);
      await t.click(`${gear} button[aria-label="One less"]`, "Tap −");
      await t.waitFor('[role="menu"][aria-label="Take from which variant?"]');
      await t.caption("Take from: New or Worn?");
      await t.wait(1400);
      await t.click('[role="menu"] button[role="menuitem"]:has-text("Worn")', "Worn");
      await t.caption("The dots read 5 and 1");
      await t.wait(2400);
    },
  },
  {
    id: "conditions-variants/5",
    viewport: "phone",
    shot: "Phone. In the gear's window, type 6 in Season needs and 4 in New; the window shows how many are short.",
    start: "/inventory/c/gears",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await openItem(page, "gear40");
    },
    run: async (t) => {
      const need = `${WIN} input[aria-label="Season needs"]`;
      await t.scrollTo(need);
      await t.zoom(need, { scale: 1.3 });
      await t.caption("2 New and 3 Worn on the shelf");
      await t.wait(1400);
      await t.type(need, "6", "Season needs: 6");
      await t.type(`${WIN} input[aria-label="Season needs New"]`, "4", "New: 4 of them new");
      await t.press("Enter");
      await t.waitFor(`${WIN} span:has-text("short")`);
      await t.zoom(`${WIN} span:has-text("short")`, { scale: 1.5 });
      await t.caption("Only 2 New: 2 short");
      await t.wait(2400);
    },
  },
]);
