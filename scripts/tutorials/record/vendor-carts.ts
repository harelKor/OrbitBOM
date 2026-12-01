import type { Page } from "playwright-core";
import { clips } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
const pick = (c: string) => `${c} [aria-label^="Select "]`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const VENDORS = 'main [role="group"][aria-label="Vendors"]';
const BAR = "main div.sticky";
const cartCard = (text: string) => `main [data-batch-card]:has-text("${text}")`;
const BEARING = card("elevator", '1/2" Hex 1.125" OD 0.3125" thick Flanged Bearing');
const GEAR14 = card("elevator", '14T 20 DP 1/2" Hex Gear');
const GEAR60 = card("elevator", '60T 20 DP 1/2" Hex Gear');
const PLATE10 = card("elevator", "10 mm Aluminum plate");
const PLATE5 = card("elevator", "Aluminum plate 5mm");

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
    id: "vendor-carts/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Order List: point at the vendor boxes, click one; only its section shows; click it again.",
    start: "/cots/order-list",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.hover(VENDORS, "A box per vendor");
      await t.zoom(VENDORS, { scale: 1.5 });
      await t.wait(1600);
      await t.unzoom();
      await t.click(`${VENDORS} button:has-text("wcproducts.com")`, "Tap one: only its parts");
      await t.wait(2400);
      await t.click(`${VENDORS} button:has-text("wcproducts.com")`, "Tap it again: all of them");
      await t.wait(2000);
    },
  },
  {
    id: "vendor-carts/2",
    viewport: "pc",
    shot: "PC. Order List: press Cart, tap three parts in one vendor's section (others go pale), press ✓ Create cart; the cart appears under Carts.",
    start: "/cots/order-list",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:has-text("Cart"):not([aria-label])', "Press Cart");
      await t.scrollTo(GEAR14);
      await t.click(pick(BEARING), "Tap that vendor's parts");
      await t.caption("Other vendors' parts go pale");
      await t.click(pick(GEAR14));
      await t.click(pick(GEAR60));
      await t.wait(800);
      await t.click(`${BAR} button:text-is("✓ Create cart")`, "✓ Create cart");
      await t.waitFor(`${section("Carts")} [data-batch-card]:has-text("wcproducts.com")`);
      await t.scrollTo(`${section("Carts")} [data-batch-card]:has-text("wcproducts.com")`);
      await t.caption("The cart, under Carts");
      await t.zoom(`${section("Carts")}`, { scale: 1.3 });
      await t.wait(2400);
    },
  },
  {
    id: "vendor-carts/3",
    viewport: "pc",
    shot: "PC. On a vendor's cart card, hover the yellow Cart button, click it; a new tab starts opening (stop before the vendor page loads).",
    start: "/cots/order-list",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      // The new tab goes to the vendor's site: stop it before it leaves this computer.
      await page.context().route(/wcproducts\.com/, (route) => route.abort());
      await scrollAt(page, section("Carts"), 120);
    },
    run: async (t) => {
      // WCP's cart from vendor-carts/2 (REV's site has no link that fills a cart: its button is grey).
      const button = `${cartCard("wcproducts.com")} a[aria-label^="Open a wcproducts.com cart"]`;
      await t.zoom(cartCard("wcproducts.com"), { scale: 1.5 });
      await t.hover(button, "The yellow Cart button");
      await t.wait(1600);
      await t.click(button, "WCP's site opens, these parts in its cart");
      await t.wait(2200);
    },
  },
  {
    id: "vendor-carts/4",
    viewport: "phone",
    shot: `Phone. Order List: press Cart, tap two parts under No vendor, type "Plates – mentor's supplier", press ✓ Create cart; tap Copy list on the new cart; the Copied toast shows.`,
    start: "/cots/order-list",
    prepare: async ({ page }) => {
      await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(page.url()).origin });
    },
    run: async (t) => {
      await t.click('main button:has-text("Cart"):not([aria-label])', "Press Cart");
      await t.scrollTo(section("No vendor"));
      await t.click(`${section("No vendor")} button:has-text("Aluminum")`, "No vendor: open the plates");
      await t.click(pick(PLATE10), "Tap the parts");
      await t.click(pick(PLATE5));
      await t.type(`${BAR} input[aria-label="Name of the cart"]`, "Plates – mentor's supplier", "Name the cart");
      await t.click(`${BAR} button:text-is("✓ Create cart")`, "✓ Create cart");
      const cart = cartCard("Plates – mentor's supplier");
      await t.waitFor(cart);
      await t.scrollTo(cart);
      await t.click(`${cart} button[aria-label^="Copy "]`, "Copy list");
      await t.waitFor(':text("Copied: paste the list")');
      await t.wait(2600);
    },
  },
  {
    id: "vendor-carts/5",
    viewport: "phone",
    shot: "Phone. On a cart card tap Delivery date, pick a date three days ahead; the cart's status turns In Route.",
    start: "/cots/order-list",
    captionAt: "top",
    prepare: async ({ page }) => scrollAt(page, section("Carts"), 120),
    run: async (t) => {
      const cart = cartCard("revrobotics.com");
      const date = `${cart} input[aria-label="Delivery date"]`;
      await t.click(date, "Tap Delivery date");
      // The phone's own date picker isn't drawn in the recording: the date is put in as picked.
      const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      await t.page.locator(date).first().fill(day);
      await t.waitFor(`${cart} button[aria-haspopup="dialog"]:has-text("In Route")`);
      await t.zoom(cart, { scale: 1.4 });
      await t.caption("Delivery in 3 days: In Route");
      await t.wait(2600);
    },
  },
]);
