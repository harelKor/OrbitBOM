import type { Page } from "playwright-core";
import { clips } from "../api";
import { demoId } from "../local";

const card = (sys: string, name: string) => `#part-${demoId(`part:${sys}:${name}`)}`;
const pick = (c: string) => `${c} [aria-label^="Select "]`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const BAR = "main div.sticky";
const PULLEY = card("intake", '36T HTD 5mm 9mm wide 1/2" Hex Pulley');
const TUBE_450 = card("climber", "Box tube 1x2 – 450 mm");
const TUBE_300 = card("climber", "Box tube 1x2 – 300 mm");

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
    id: "send-to-order/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Orders → Released: tap a category box, switch to List, scroll the In Demo Bot section.",
    start: "/cots/released",
    run: async (t) => {
      await t.click('main button:has-text("Hardware & Assembly")', "Tap a kind of part");
      await t.wait(1000);
      await t.click('main button:has([aria-label^="View: "])', "Cards, List or Table");
      await t.click('[role="menuitemradio"]:has-text("List")', "List: made for phones");
      await t.wait(800);
      await t.scrollTo(section("In Demo Bot"));
      await t.caption("In Demo Bot");
      await t.wait(1000);
      await t.scrollBy(320);
      await t.wait(1600);
    },
  },
  {
    id: "send-to-order/2",
    viewport: "pc",
    shot: "PC. Released: a card with the green ✓ In Stock? pill; click it; the card leaves Released.",
    start: "/cots/released",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, PULLEY, 300);
    },
    run: async (t) => {
      const yes = `${PULLEY} button[aria-label^="The shelf has"]`;
      await t.zoom(PULLEY, { scale: 1.5 });
      await t.caption("The shelf already has enough");
      await t.wait(1800);
      await t.click(yes, "✓ In Stock?: tap it");
      await t.unzoom();
      await t.waitFor(`${section("In Demo Bot")}:not(:has(${PULLEY}))`);
      await t.caption("In Stock: no order needed");
      await t.wait(2200);
    },
  },
  {
    id: "send-to-order/3",
    viewport: "pc",
    shot: "PC. Released: press 🛒 Send to order, tap three cards, press ✓ Send to order list; open the In order list section at the bottom to show them.",
    start: "/cots/released",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:has-text("🛒 Send to order")', "Press 🛒 Send to order");
      await t.scrollTo(card("climber", "40A Snap-Action Breaker"));
      await t.click(pick(card("shooter", "SPARK MAX Motor Controller")), "Tap the parts to buy");
      await t.click(pick(card("climber", "40A Snap-Action Breaker")));
      await t.click(pick(card("climber", "REV Through Bore Encoder")));
      await t.click(`${BAR} button:has-text("✓ Send to order list")`, "✓ Send to order list");
      await t.wait(1200);
      await t.scrollTo(`${section("In order list")} > button`);
      await t.click(`${section("In order list")} > button`, "They're in the order list");
      await t.waitFor(`${section("In order list")} ${card("climber", "40A Snap-Action Breaker")}`);
      await t.scrollTo(`${section("In order list")} ${card("climber", "40A Snap-Action Breaker")}`);
      await t.wait(2400);
    },
  },
  {
    id: "send-to-order/4",
    viewport: "pc",
    shot: 'PC. Released: press ⧉ Merge, tap two tube cards, type "Box tube 1x2 · 1000 long", press ⧉ Merge; one Merged card shows both pictures.',
    start: "/cots/released",
    captionAt: "top",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:has-text("⧉ Merge")', "Press ⧉ Merge");
      await t.scrollTo(TUBE_450);
      await t.click(pick(TUBE_450), "Tap the parts bought as one");
      await t.click(pick(TUBE_300));
      await t.type(`${BAR} input[aria-label="Name of the merged order"]`, "Box tube 1x2 · 1000 long", "The name to order it under");
      await t.click(`${BAR} button:text-is("⧉ Merge")`, "⧉ Merge");
      await t.waitFor('main :text("Merged")');
      await t.scrollTo('main :text("Merged")');
      await t.caption("One Merged line");
      await t.wait(2600);
    },
  },
  {
    id: "send-to-order/5",
    viewport: "pc",
    shot: "PC. Released: press Status, tap two cards, press In Order List in the bottom bar; the bar closes.",
    start: "/cots/released",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click('main button:text-is("Status")', "Status: pick cards to set");
      await t.scrollTo(card("elevator", "Zip ties 200mm"));
      await t.click(pick(card("elevator", "Zip ties 200mm")), "Tap them");
      await t.click(pick(card("elevator", "M5 Nylock Nut")));
      await t.click(`${BAR} button:has-text("In Order List")`, "Give them all a status");
      await t.caption("Done: the bar closes");
      await t.wait(2400);
    },
  },
]);
