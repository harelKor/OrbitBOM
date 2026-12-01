import { clips, DEMO_IDS } from "../api";
import { robotsPanel, WIN } from "../inventory";

const ROBOT = `/robots/${DEMO_IDS.robot}`;
const PAGE = `${ROBOT}/inventory`;
// A Raw stock card, by its stock item's name.
const raw = (title: string) => `main button.card-interactive:has(div[title="${title}"])`;
const PLATE5 = raw("6061-T6 5mm Plate");
const itemCard = (name: string) => `main div[role="button"][aria-expanded]:has(button[title="${name}"])`;

export default clips([
  {
    id: "robot-inventory/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Robot dashboard: scroll to the Inventory row (“2 items short · 40/46 units covered by the shelf”), tap it; the robot's inventory page opens.",
    start: ROBOT,
    warm: [PAGE],
    run: async (t) => {
      const row = `main a[href="${PAGE}"]`;
      await t.scrollTo(row);
      await t.zoom(row, { scale: 1.4 });
      await t.caption("Items short, units the shelf covers");
      await t.wait(1800);
      await t.unzoom();
      await t.click(row, "Tap the Inventory row");
      await t.waitFor('main h1:text-is("Inventory")');
      await t.caption("The robot's inventory");
      await t.wait(2200);
    },
  },
  {
    id: "robot-inventory/2",
    viewport: "pc",
    shot: "PC. Robot inventory page: hover over the Raw stock cards, pointing at a plate card's picture, its piece count and the Material used bar.",
    start: PAGE,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.caption("Raw stock: one card per material and size");
      await t.wait(1400);
      await t.zoom(PLATE5, { scale: 1.5 });
      await t.hover(`${PLATE5} svg[role="img"]`, "The parts laid out on stock pieces");
      await t.wait(1600);
      await t.hover(`${PLATE5} div.text-accent`, "How many pieces that takes");
      await t.wait(1600);
      await t.hover(`${PLATE5} span:text-is("Material used")`, "How much of the material is used");
      await t.wait(2000);
    },
  },
  {
    id: "robot-inventory/3",
    viewport: "pc",
    shot: "PC. Click the 5 mm aluminum card; in the window click another Stock piece size; the pieces re-lay out; type 600x400 and click Use; click one part on a piece so its window opens.",
    start: PAGE,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click(PLATE5, "Click the 5 mm aluminum card");
      await t.waitFor(`${WIN} input[aria-label="Custom piece size"]`);
      await t.wait(1200);
      const sizes = `${WIN} div:has(> div:text-is("Stock piece")) button.press`;
      await t.click(`${sizes} >> nth=1`, "Another stock piece size");
      await t.caption("The pieces lay out again");
      await t.wait(1800);
      await t.type(`${WIN} input[aria-label="Custom piece size"]`, "600x400", "Or type your own: 600x400");
      await t.click(`${WIN} button:text-is("Use")`, "Use");
      await t.wait(1800);
      await t.click(`${WIN} svg[role="img"] g.cursor-pointer >> nth=0`, "Click a part: its window");
      await t.waitFor("dialog[open] >> nth=1");
      await t.wait(2200);
    },
  },
  {
    id: "robot-inventory/4",
    viewport: "phone",
    shot: "Phone. Scroll to Items, tap Short, tap a card to open its parts list, tap the item's name; its window opens.",
    start: PAGE,
    run: async (t) => {
      const short = 'main button:has-text("Short ·")';
      await t.scrollTo(short);
      await t.click(short, "Items: tap Short");
      await t.wait(1200);
      const kraken = itemCard("Kraken X60");
      await t.scrollTo(kraken);
      await t.click(`${kraken} div.border-t`, "Tap a card: its parts");
      await t.wait(1600);
      await t.click(`${kraken} button[title="Kraken X60"]`, "Tap its name: the item's window");
      await t.waitFor(`${WIN} summary:has-text("History")`);
      await t.wait(2200);
    },
  },
  {
    id: "robot-inventory/5",
    viewport: "pc",
    shot: "PC. Click Send shortages to Order List; the green note “Sent 3 parts to the Order List.” shows.",
    start: PAGE,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await page.locator('main button:has-text("Send shortages to Order List")').scrollIntoViewIfNeeded();
    },
    run: async (t) => {
      const send = 'main button:has-text("Send shortages to Order List")';
      await t.click(send, "Send shortages to Order List");
      await t.waitFor("main p.text-emerald-700");
      // The note runs the page's whole width: zoom on its words, at its left.
      const b = (await t.page.locator("main p.text-emerald-700").boundingBox())!;
      await t.zoom({ x: b.x + 260, y: b.y + b.height / 2 }, { scale: 1.5 });
      await t.wait(2600);
    },
  },
]);
