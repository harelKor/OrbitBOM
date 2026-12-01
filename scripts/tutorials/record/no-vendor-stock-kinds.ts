import type { Page } from "playwright-core";
import { clips } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const NO_VENDOR = section("No vendor");
const KIND = (name: string) => `${NO_VENDOR} button:has-text("${name}")`;
const PLATE10 = card("elevator", "10 mm Aluminum plate");

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);
// The Order List in Cards (a view picked earlier stays picked on this device).
async function view(page: Page, name: "Cards" | "Table") {
  const picker = page.locator('main button:has([aria-label^="View: "])').first();
  if ((await picker.locator("[aria-label]").first().getAttribute("aria-label")) !== `View: ${name}`) {
    await picker.click();
    await page.locator(`[role="menuitemradio"]:has-text("${name}")`).click();
  }
}

export default clips([
  {
    id: "no-vendor-stock-kinds/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Order List: scroll to No vendor, tap the Aluminum plates card; its parts show; tap ‹ to go back.",
    start: "/cots/order-list",
    prepare: async ({ page }) => view(page, "Cards"),
    run: async (t) => {
      await t.scrollTo(NO_VENDOR);
      await t.caption("No vendor: a card per kind");
      await t.wait(1800);
      await t.click(KIND("Aluminum plates"), "Tap Aluminum plates");
      await t.waitFor(`${NO_VENDOR} ${PLATE10}`);
      await t.scrollTo(`${NO_VENDOR} [aria-label^="Back from"]`);
      await t.caption("Its parts");
      await t.wait(2000);
      await t.click(`${NO_VENDOR} [aria-label^="Back from"]`, "‹ goes back");
      await t.waitFor(KIND("Box tubes"));
      await t.wait(1600);
    },
  },
  {
    id: "no-vendor-stock-kinds/2",
    viewport: "phone",
    shot: "Phone. Inside Aluminum plates, zoom on one card's name ending in · 900×500 and its TO ORDER box.",
    start: "/cots/order-list",
    captionAt: "top",
    prepare: async ({ page }) => {
      await view(page, "Cards");
      await page.locator(KIND("Aluminum plates")).first().click();
      await page.locator(`${NO_VENDOR} ${PLATE10}`).waitFor();
      await scrollAt(page, `${NO_VENDOR} ${PLATE10}`, 150);
    },
    run: async (t) => {
      const plate = `${NO_VENDOR} ${PLATE10}`;
      await t.zoom(`${plate} :text("· 900×500")`, { scale: 1.6 });
      await t.caption("The size to buy, in the name");
      await t.wait(2400);
      await t.zoom(`${plate} button[aria-label^="To order: "]`, { scale: 1.6 });
      await t.caption("TO ORDER: how many");
      await t.wait(2400);
    },
  },
  {
    id: "no-vendor-stock-kinds/3",
    viewport: "pc",
    shot: "PC. Order List: switch to Table, scroll to No vendor, fold and unfold the Box tubes header row.",
    start: "/cots/order-list",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await view(page, "Cards");
    },
    run: async (t) => {
      await t.click('main button:has([aria-label^="View: "])', "The view menu");
      await t.click('[role="menuitemradio"]:has-text("Table")', "Table");
      await t.wait(800);
      const head = `${NO_VENDOR} button[aria-expanded]:has-text("Box tubes")`;
      await t.scrollTo(NO_VENDOR);
      await t.caption("A header row per kind");
      await t.wait(1400);
      // The table's rows are draggable, and Playwright's drag handling swallows a mouse click
      // that starts on them: the cursor goes there and the click is the button's own.
      await t.hover(head, "▾ folds its lines");
      await t.page.locator(head).dispatchEvent("click");
      await t.waitFor(`${NO_VENDOR} button[aria-expanded="false"]:has-text("Box tubes")`, { timeout: 5000 });
      await t.wait(1400);
      await t.hover(head, "▸ opens them again");
      await t.page.locator(head).dispatchEvent("click");
      await t.waitFor(`${NO_VENDOR} button[aria-expanded="true"]:has-text("Box tubes")`, { timeout: 5000 });
      await t.wait(1800);
    },
  },
]);
