import type { Page } from "playwright-core";
import { clips } from "../api";

const card = (name: string) => `main div.card-interactive:has(div.truncate[title="${name}"])`;
const KRAKEN = card("Kraken X60");
const BELT = card("HTD 5mm 80T 9mm wide Belt");
const NEO = card("NEO 550");
const CURRENCY = 'main button[aria-label^="Show in "]';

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
    id: "order-history/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Orders page: tap Order History; scroll the vendor sections; tap the ₪ button beside Total.",
    start: "/cots",
    warm: ["/cots/history"],
    run: async (t) => {
      await t.scrollTo('main a[href="/cots/history"]');
      await t.click('main a[href="/cots/history"]', "Tap Order History");
      await t.waitFor(CURRENCY);
      await t.caption("By vendor, newest first");
      await t.wait(1200);
      await t.scrollBy(700);
      await t.wait(900);
      await t.scrollBy(700);
      await t.wait(1000);
      await t.scrollTo(CURRENCY);
      await t.zoom(CURRENCY, { scale: 1.5 });
      await t.click(CURRENCY, "₪ / $ beside Total");
      await t.wait(2200);
    },
  },
  {
    id: "order-history/2",
    viewport: "pc",
    shot: "PC. Order History: point at one card's amount and dates, click its name (new tab starts, stop), then click the card to open the item window.",
    start: "/cots/history",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      // The name opens the product page in a new tab: stop it before it leaves this computer.
      await page.context().route(/wcproducts\.com/, (route) => route.abort());
    },
    run: async (t) => {
      await t.zoom(KRAKEN, { scale: 1.5 });
      await t.hover(`${KRAKEN} span:has-text("×")`, "How many");
      await t.wait(1200);
      await t.hover(`${KRAKEN} div.font-mono`, "In Route → arrived");
      await t.wait(1400);
      await t.click(`${KRAKEN} a`, "The name: its product page, in a new tab");
      await t.wait(1200);
      await t.unzoom();
      await t.click(`${KRAKEN} div.thumb-well`, "The card: the item's window");
      await t.waitFor("dialog[open]");
      await t.wait(2400);
    },
  },
  {
    id: "order-history/3",
    viewport: "pc",
    shot: 'PC. Order History: click a card\'s - date, type "early Nov", press Enter; then click ✕ on another card; it disappears.',
    start: "/cots/history",
    captionAt: "top",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.zoom(BELT, { scale: 1.5 });
      await t.click(`${BELT} button[title="Click to type"]`, "A date nobody recorded: -");
      await t.type(`${BELT} input`, "early Nov", "Type what you know");
      await t.press("Enter");
      await t.waitFor(`${BELT} button:has-text("early Nov")`);
      await t.wait(1400);
      await t.unzoom();
      await t.click(`${NEO} button[aria-label$="from Order History"]`, "✕ removes a card");
      await t.wait(2200);
    },
  },
]);
