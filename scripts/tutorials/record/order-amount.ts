import type { Page } from "playwright-core";
import { clips } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
// The MaxPlanetary line: 8 needed, 2 on the shelf.
const MAX = card("elevator", "MaxPlanetary 25:1");
const BOX = `${MAX} button[aria-label^="To order: "]`;
const WINDOW = "dialog[open]";

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);
// The Order List in its List view (a view picked earlier stays picked on this device).
async function listView(page: Page) {
  const picker = page.locator('main button:has([aria-label^="View: "])').first();
  if ((await picker.locator("[aria-label]").first().getAttribute("aria-label")) !== "View: List") {
    await picker.click();
    await page.locator('[role="menuitemradio"]:has-text("List")').click();
  }
}

export default clips([
  {
    id: "order-amount/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Order List in Cards: point at one card's yellow TO ORDER box (shows 6), then open its part to show quantity 8 and 2 on the shelf.",
    start: "/cots/order-list",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, MAX, 280);
    },
    run: async (t) => {
      await t.hover(BOX, "TO ORDER: worked out for you");
      await t.zoom(MAX, { scale: 1.5 });
      await t.wait(2200);
      await t.unzoom();
      // The picture opens the part (its name is the product page's link).
      await t.click(`${MAX} img`, "Open the part");
      await t.waitFor(WINDOW);
      await t.wait(1200);
      await t.zoom(WINDOW, { scale: 1.3 });
      await t.caption("8 needed, 2 on the shelf: 6 to order");
      await t.wait(3200);
    },
  },
  {
    id: "order-amount/2",
    viewport: "phone",
    shot: "Phone. Order List, List view: tap a TO ORDER box, type 100, tap away; the box shows 100 ✎.",
    start: "/cots/order-list",
    captionAt: "top",
    prepare: async ({ page }) => {
      await listView(page);
      await scrollAt(page, MAX, 320);
    },
    run: async (t) => {
      await t.click(BOX, "Tap the TO ORDER box");
      await t.type(`${MAX} input[aria-label="How many to order"]`, "100", "Type your own: 100", { replace: true });
      // Somewhere with nothing to tap: the line's robot label.
      await t.click('main section:has(> button h2:text-is("revrobotics.com")) :text-is("Demo Bot")', "Tap away");
      await t.waitFor(`${MAX} button[aria-label="To order: 100. Change it"]`);
      await t.zoom(MAX, { scale: 1.4 });
      await t.caption("✎: typed by someone");
      await t.wait(2400);
    },
  },
  {
    id: "order-amount/3",
    viewport: "phone",
    shot: "Phone. Tap ↺ beside the 100 ✎ box; it goes back to the worked-out number.",
    start: "/cots/order-list",
    captionAt: "top",
    prepare: async ({ page }) => {
      await listView(page);
      await scrollAt(page, MAX, 320);
    },
    run: async (t) => {
      await t.zoom(MAX, { scale: 1.4 });
      await t.caption("100 ✎, typed");
      await t.wait(1400);
      await t.click(`${MAX} [aria-label="Back to the worked-out amount"]`, "Tap ↺");
      await t.waitFor(`${MAX} button[aria-label="To order: 6. Change it"]`);
      await t.caption("Back to the worked-out 6");
      await t.wait(2400);
    },
  },
]);
