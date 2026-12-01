import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const FILTER = (status: string) => `main button[aria-pressed]:has-text("${status}")`;
// The card's big status button (the card has other menus).
const STATUSES = ["To order", "Seen", "In Route", "Arrived", "In Stock"];
const status = (c: string) => STATUSES.map((s) => `${c} button[aria-haspopup="dialog"]:has-text("${s}")`).join(", ");
const BIG = (text: string) => `div[role="dialog"] button:text-is("${text}")`;
const VORTEX = card("climber", "NEO Vortex");
const COLSON = card("drivetrain", '4" Colson Wheel');
const GEAR14 = card("elevator", '14T 20 DP 1/2" Hex Gear');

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
    id: "track-orders/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Order List: tap the In Route filter; only In Route parts show; tap it again.",
    start: "/cots/order-list",
    run: async (t) => {
      await t.zoom(FILTER("In Route"), { scale: 1.4 });
      await t.click(FILTER("In Route"), "Tap In Route");
      await t.unzoom();
      await t.caption("Only what's on its way");
      await t.wait(2400);
      await t.click(FILTER("In Route"), "Tap it again: everything");
      await t.wait(1800);
    },
  },
  {
    id: "track-orders/2",
    viewport: "phone",
    shot: "Phone. Order List: tap a To order card's big button, pick Seen; tap again, pick In Route; the card moves under the In Route filter count.",
    start: "/cots/order-list",
    captionAt: "top",
    prepare: async ({ page }) => scrollAt(page, VORTEX, 260),
    run: async (t) => {
      await t.click(status(VORTEX), "Tap the card's big button");
      await t.click(BIG("Seen"), "Seen: the buyer saw it");
      await t.waitFor(`${status(VORTEX)}:has-text("Seen")`);
      await t.wait(1000);
      await t.click(status(VORTEX), "Ordered? Tap again");
      await t.click(BIG("In Route"), "In Route");
      await t.waitFor(`${status(VORTEX)}:has-text("In Route")`);
      await t.wait(1000);
      await t.scrollTo(FILTER("In Route"));
      await t.zoom(FILTER("In Route"), { scale: 1.5 });
      await t.caption("In Route: 2 now");
      await t.wait(2400);
    },
  },
  {
    id: "track-orders/3",
    viewport: "pc",
    shot: "PC. Order List, Arrived section: click a card's status button, pick In Stock; it's crossed out. Open Inventory to that item: its stock went up and its history says Received.",
    start: "/cots/order-list",
    warm: ["/inventory"],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, section("Arrived"), 140);
    },
    run: async (t) => {
      const colson = `${section("Arrived")} ${COLSON}`;
      await t.click(status(colson), "Arrived: counted and put away?");
      await t.click(BIG("In Stock"), "In Stock");
      await t.wait(1200);
      await t.zoom(colson, { scale: 1.4 });
      await t.caption("Crossed out: it's on the shelf");
      await t.wait(2000);
      await t.unzoom();
      await t.goto(`/inventory?item=${DEMO_IDS.item("colson")}`);
      const window = "dialog[open]";
      await t.waitFor(window);
      await t.caption("Inventory: 4 more on the shelf");
      await t.wait(2000);
      await t.click(`${window} :text-is("History")`, "Its history");
      await t.waitFor(`${window} :text("Received")`);
      await t.zoom(`${window} :text("Received") >> nth=0`, { scale: 1.4 });
      await t.caption("Received, by itself");
      await t.wait(2400);
    },
  },
  {
    id: "track-orders/4",
    viewport: "pc",
    shot: 'PC. Click a card\'s status button, click ↩ Send back, type "wrong bore size", press Send back; open Released to show the red tag.',
    start: "/cots/order-list",
    warm: ["/cots/released"],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, GEAR14, 280);
    },
    run: async (t) => {
      await t.click(status(GEAR14), "Tap the status button");
      await t.click('div[role="dialog"] button:has-text("Send back")', "↩ Send back");
      await t.type('dialog[open] textarea[aria-label="Why it is sent back"]', "wrong bore size", "Say why");
      await t.click('dialog[open] button.btn-primary:text-is("Send back")', "Send back");
      await t.wait(1000);
      await t.click('aside a[href="/cots/released"]', "Back on Released…");
      await t.waitFor(`${GEAR14} :text("wrong bore size")`);
      await t.scrollTo(GEAR14);
      await t.zoom(GEAR14, { scale: 1.5 });
      await t.caption("…with a red tag: the reason");
      await t.wait(2600);
    },
  },
  {
    id: "track-orders/5",
    viewport: "pc",
    shot: "PC. Open the In stock section at the bottom, click ✕ on one card; it leaves the section.",
    start: "/cots/order-list",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, section("In stock"), 200);
    },
    run: async (t) => {
      await t.click(`${section("In stock")} > button`, "Open In stock");
      const x = `${section("In stock")} button[aria-label^="Clear "]`;
      await t.waitFor(x);
      await t.scrollTo(x);
      await t.click(x, "✕ clears it");
      await t.wait(2200);
    },
  },
]);
