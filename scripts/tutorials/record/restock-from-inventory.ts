import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
// The screws Inventory sent to Released (no robot: the General section).
const RESTOCK = `#part-${demoId("part:general:M5x12 SHCS")}`;
// Short for the season (11 of 10 needed counts 9) and on no order yet.
const BATTERY = `main [data-item="${DEMO_IDS.item("battery")}"]`;
const ROPE = `#part-${demoId("part:general:Dyneema Rope 3mm")}`;
const MENU = `${ROPE} button:has(span.sr-only:text-is("Item options"))`;
const POP = 'div[role="dialog"]';

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

export default clips([
  {
    id: "restock-from-inventory/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Inventory → Short for the season: tap the cart button on a short item's picture; the Sent to orders toast shows; tap it again (now orange) and it opens Orders → Released at that card.",
    start: "/inventory",
    warm: ["/cots/released"],
    captionAt: "top",
    run: async (t) => {
      await t.click('main button:has-text("Short for Season")', "Short for Season");
      await t.wait(800);
      // The short items are listed under the category boxes.
      await t.click('main :text("Short for Season (")', "Open the list");
      await t.waitFor(BATTERY);
      await t.scrollTo(BATTERY);
      await t.click(`${BATTERY} button[aria-label$="to Released"]`, "The cart on its picture: send what's missing");
      await t.waitFor(':text("Sent to orders: 12V 18Ah Battery")');
      await t.wait(1800);
      const open = `${BATTERY} button[aria-label$="open it on the COTS page"]`;
      await t.waitFor(open);
      await t.zoom(BATTERY, { scale: 1.3 });
      await t.caption("Orange: it's on order");
      await t.wait(1600);
      await t.unzoom();
      await t.click(open, "Tap it: the order");
      await t.waitFor('main h1:has-text("Released")');
      await t.wait(2600);
    },
  },
  {
    id: "restock-from-inventory/2",
    // Without the card restock-from-inventory/1 sends.
    reseed: true,
    viewport: "pc",
    shot: "PC. Released, General section: point at the restock card (item picture, shelf stock, TO ORDER box).",
    start: "/cots/released",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, section("General"), 140);
    },
    run: async (t) => {
      await t.zoom(RESTOCK, { scale: 1.5 });
      await t.hover(`${RESTOCK} img`, "The item itself: its picture");
      await t.wait(1400);
      await t.hover(`${RESTOCK} :text("in stock")`, "Its shelf stock");
      await t.wait(1400);
      await t.hover(`${RESTOCK} button[aria-label^="To order: "]`, "TO ORDER: what it still misses");
      await t.wait(2000);
    },
  },
  {
    id: "restock-from-inventory/3",
    viewport: "pc",
    shot: "PC. On a restock card open ⋮, click Add link, search the product, pick it; then open ⋮ again and point at Remove from orders.",
    start: "/cots/released",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, section("General"), 140);
    },
    run: async (t) => {
      await t.click(MENU, "Open its ⋮");
      await t.click(`${POP} button:has-text("Add link")`, "Add link");
      const box = `${POP} input[placeholder="Search stores or paste a link"]`;
      await t.type(box, "Dyneema rope", "Search the product");
      const result = `${POP} div[role="button"]`;
      await t.waitFor(result, { timeout: 20_000 });
      await t.wait(1200);
      await t.click(`${result} >> nth=0`, "Pick it");
      await t.wait(2000);
      await t.click(MENU, "⋮ again");
      await t.hover(`${POP} button:has-text("Remove from orders")`, "Remove from orders: off the order pages");
      await t.wait(2400);
      await t.press("Escape");
    },
  },
]);
