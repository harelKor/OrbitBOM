import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
const MAX = card("elevator", "MaxPlanetary 25:1");

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}

export default clips([
  {
    id: "how-ordering-works/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Left panel → Orders; the page shows Released, Order List and Order History boxes; tap the arrow beside Orders in the left panel to show the three lists.",
    start: `/robots/${DEMO_IDS.robot}`,
    warm: ["/cots"],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open the left panel");
      await t.click('aside a[href="/cots"]', "Orders");
      await t.waitFor('main a[href="/cots/released"]');
      await t.caption("Released, Order List, Order History");
      await t.wait(2600);
      await t.click('[aria-label="Pages"]', "In the left panel…");
      // On the Orders pages the lists are open already: the arrow folds them, and shows them again.
      await t.click('aside [aria-label="Hide Orders lists"]', "…the arrow beside Orders");
      await t.wait(700);
      await t.click('aside [aria-label="Show Orders lists"]');
      await t.waitFor('aside a[href="/cots/history"]');
      await t.zoom('aside a[href="/cots/released"]', { scale: 1.4 });
      await t.caption("The same three lists");
      await t.wait(2400);
    },
  },
  {
    id: "how-ordering-works/2",
    viewport: "pc",
    shot: "PC. Order List: open one card's big status button to show To order, Seen, In Route, Arrived, In Stock and Send back; close it.",
    start: "/cots/order-list",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.scrollTo(MAX);
      await t.click(`${MAX} button[aria-haspopup="dialog"]:has-text("To order")`, "A card's big status button");
      const menu = 'div[role="dialog"]:has(button:has-text("Send back"))';
      await t.waitFor(menu);
      await t.zoom(menu, { scale: 1.4 });
      await t.caption("To order → Seen → In Route → Arrived → In Stock");
      await t.wait(3200);
      await t.unzoom();
      await t.press("Escape", "Close it");
      await t.wait(1000);
    },
  },
  {
    id: "how-ordering-works/3",
    viewport: "pc",
    // An admin in Build mode sees the page as the Build Team does; Edit then adds the search box.
    mode: "build",
    shot: "PC. Released page as a Build member: point at Send to order and Merge; switch to an admin in Edit mode to show the Add a COTS part search box.",
    start: "/cots/released",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.hover('main button:has-text("🛒 Send to order")', "Build Team: Send to order");
      await t.wait(1600);
      await t.hover('main button:has-text("⧉ Merge")', "and Merge");
      await t.wait(1600);
      await t.click('header button:text-is("Edit")', "Admins in Edit…");
      await t.waitFor('main input[placeholder^="Add a COTS part"]');
      await t.zoom('main input[placeholder^="Add a COTS part"]', { scale: 1.5 });
      await t.caption("…can add a COTS part here");
      await t.wait(2600);
    },
  },
]);
