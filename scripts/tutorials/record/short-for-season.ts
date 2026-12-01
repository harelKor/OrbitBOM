import { clips } from "../api";
import { card, freshInventory, robotsPanel, WIN } from "../inventory";

const NUT = card("m5nut"); // M5 Hex Nut: 12 on the shelf, no season need yet
const BATTERY = card("battery"); // 9 counted of 10 needed, on no order
const fold = (title: string) => `main button[aria-expanded]:has-text("${title}")`;

export default clips([
  {
    id: "short-for-season/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Open an M5 nut item, tap Season needs, type 20, tap away; close the window; its card reads 12 / 20 and turns red.",
    start: "/inventory/c/fasteners",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.scrollTo(NUT);
      await t.click(`${NUT} .thumb-well`, "Open the M5 nuts");
      const need = `${WIN} input[aria-label="Season needs"]`;
      await t.waitFor(need);
      await t.zoom(need, { scale: 1.4 });
      await t.type(need, "20", "Season needs: 20");
      await t.click(`${WIN} span:text-is("Season needs")`, "Tap away: saved");
      await t.wait(1200);
      await t.unzoom();
      await t.click(`${WIN} button[aria-label="Close"]`, "Close the window");
      await t.scrollTo(NUT);
      await t.zoom(NUT, { scale: 1.3 });
      await t.caption("12 / 20, and red: short");
      await t.wait(2400);
    },
  },
  {
    id: "short-for-season/2",
    viewport: "pc",
    shot: "PC. Inventory: click Short for Season (it turns amber); click the Hardware group box, then the Screws & nuts and Zip ties, rope & rigging boxes; open the Short for Season fold; open All items.",
    start: "/inventory",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      await t.click('main button[aria-pressed]:has-text("Short for Season")', "Short for Season");
      await t.caption("The boxes now count only this view (red: short)");
      await t.wait(1600);
      await t.click('main button:has-text("Hardware & Assembly")', "The Hardware group");
      await t.wait(900);
      await t.click('main button:has-text("Screws & nuts")', "Pick one or more categories");
      await t.click('main button:has-text("Zip ties, rope & rigging")');
      await t.wait(900);
      await t.scrollTo(fold("Short for Season ("));
      await t.click(fold("Short for Season ("), "The short and on-order cards");
      await t.wait(1800);
      await t.scrollTo(fold("All items ("));
      await t.click(fold("All items ("), "All items: the covered ones");
      await t.wait(2200);
    },
  },
  {
    id: "short-for-season/3",
    viewport: "phone",
    shot: "Phone. Short for Robots on: scroll past a red card, an orange one and (in All items) a green one.",
    start: "/inventory?view=robots",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.click(fold("Short for Robots ("), "Short for Robots: open the list");
      await t.wait(800);
      await t.scrollBy(420);
      await t.caption("Red: short");
      await t.wait(1600);
      await t.scrollBy(600);
      await t.caption("Orange: on order already");
      await t.wait(1600);
      await t.scrollTo(fold("All items ("));
      await t.click(fold("All items ("), "All items");
      await t.scrollBy(380);
      await t.caption("Green: covered");
      await t.wait(2200);
    },
  },
  {
    id: "short-for-season/4",
    viewport: "phone",
    shot: "Phone. On a red card, tap the cart; the toast “Sent to orders: …” shows and the card turns orange; tap the orange cart; the order card on the COTS page opens.",
    start: "/inventory?view=season",
    warm: ["/cots/released"],
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.click(fold("Short for Season ("), "The short cards");
      await t.waitFor(BATTERY);
      await t.scrollTo(BATTERY);
      await t.zoom(BATTERY, { scale: 1.2 });
      await t.click(`${BATTERY} button[aria-label$="to Released"]`, "Red: tap the cart");
      await t.waitFor(':text("Sent to orders: 12V 18Ah Battery")');
      await t.caption("Sent to orders: it turns orange");
      await t.wait(2000);
      const open = `${BATTERY} button[aria-label$="open it on the COTS page"]`;
      await t.waitFor(open);
      await t.click(open, "The orange cart: its order card");
      await t.waitFor('main h1:has-text("Released")');
      await t.wait(2600);
    },
  },
  {
    id: "short-for-season/5",
    viewport: "phone",
    shot: "Phone. On a card with a red 2026 tag, tap it; it turns green 2027. Scroll to All items and pick 2026 in Any season.",
    start: "/inventory",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const all = fold("All items (");
      const pulley = card("gear60"); // still tagged 2026
      await t.scrollTo(all);
      await t.click(all, "All items");
      await t.scrollTo(pulley);
      await t.zoom(`${pulley} button[aria-label="Season 2026"]`, { scale: 1.5 });
      await t.caption("Red 2026: still last season's");
      await t.wait(1400);
      await t.click(`${pulley} button[aria-label="Season 2026"]`, "Checked it? Tap: green 2027");
      await t.wait(1800);
      await t.unzoom();
      await t.scrollTo('main select[aria-label="Season"]');
      await t.select('main select[aria-label="Season"]', "2026", "Any season → 2026");
      await t.caption("Only the items still on 2026");
      await t.wait(1000);
      await t.scrollBy(300);
      await t.wait(1800);
    },
  },
]);
