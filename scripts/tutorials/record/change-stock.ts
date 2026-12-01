import { clips } from "../api";
import { card, fakeStores, freshInventory, robotsPanel, WIN } from "../inventory";

const BEARING = card("bearing8"); // 608 Bearing, 10 on the shelf
const PLATE = card("al3"); // 6061-T6 3mm Plate: 2 whole sheets and a half
const COUNT = 'button[aria-label="Type the real count"]';
const POP = 'div[role="dialog"]';

export default clips([
  {
    // Replaces the first pilot clip (Inventory on a phone: category → item → − / +).
    id: "change-stock/1",
    reseed: true,
    viewport: "phone",
    shot: 'Phone. Inventory: type "608" in the box, tap − twice on the bearing card (count goes 10 → 8), tap + once (→ 9).',
    start: "/inventory",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await fakeStores(page);
    },
    run: async (t) => {
      await t.type('main input[aria-label="Add or find an item"]', "608", "Find it: type 608");
      await t.press("Enter");
      await t.waitFor(BEARING);
      await t.scrollTo(BEARING);
      await t.zoom(`${BEARING} ${COUNT}`, { scale: 1.5 });
      await t.click(`${BEARING} button[aria-label="One less"]`, "− : you took one");
      await t.wait(600);
      await t.click(`${BEARING} button[aria-label="One less"]`, "− again: 8");
      await t.wait(1200);
      await t.click(`${BEARING} button[aria-label="One more"]`, "+ : one back, 9");
      await t.caption("Each tap saves right away");
      await t.wait(2000);
    },
  },
  {
    id: "change-stock/2",
    viewport: "phone",
    shot: "Phone. On a card, tap the count 9, type 12, tap away; the card shows 12. Open the item, open History: “Set to 12 (was 9)”.",
    start: "/inventory/c/bearings",
    prepare: async ({ page }) => {
      await freshInventory(page);
      // Where change-stock/1 left it (10 → 9), also when this clip is recorded alone.
      const count = page.locator(`${BEARING} ${COUNT}`);
      if ((await count.innerText()).trim() === "10") {
        await page.locator(`${BEARING} button[aria-label="One less"]`).click();
        await page.waitForTimeout(1500);
      }
    },
    run: async (t) => {
      await t.scrollTo(BEARING);
      await t.zoom(`${BEARING} ${COUNT}`, { scale: 1.5 });
      await t.click(`${BEARING} ${COUNT}`, "Tap the count");
      await t.type(`${BEARING} input[aria-label="Real count"]`, "12", "Type the real number: 12", { replace: true });
      await t.press("Enter", "Enter (or tap away): saved");
      await t.wait(1400);
      await t.unzoom();
      await t.click(`${BEARING} .thumb-well`, "Open the item");
      await t.waitFor(`${WIN} summary:has-text("History")`);
      await t.scrollTo(`${WIN} summary:has-text("History")`);
      await t.click(`${WIN} summary:has-text("History")`, "History");
      await t.waitFor(`${WIN} li:has-text("Set to")`);
      await t.zoom(`${WIN} li:has-text("Set to") >> nth=0`, { scale: 1.5 });
      await t.caption("Set to 12 (was 9)");
      await t.wait(2400);
    },
  },
  {
    id: "change-stock/3",
    reseed: true,
    viewport: "phone",
    shot: "Phone. An aluminum plate card: tap pieces ▾, tap − on ½; then on a box tube card type 430 in + New size and tap Add; the list shows the new size.",
    start: "/inventory/c/aluminum-plates",
    warm: ["/inventory/c/square-tubes"],
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const pieces = `${PLATE} button:has-text("pieces ▾")`;
      await t.scrollTo(PLATE);
      await t.click(pieces, "Tap pieces ▾");
      await t.waitFor(`${POP} button[aria-label="Take 1250×1250"]`);
      await t.caption("Every size on the shelf: ½ is half a sheet");
      await t.wait(1500);
      await t.click(`${POP} button[aria-label="Take 1250×1250"]`, "− on ½: you cut it up");
      await t.wait(1400);
      // A plate's + New size comes back as a strip of the whole sheet's width (1250×24 for 200×150,
      // stepStock's rowFor), so the new size is shown on a box tube, as the step's text says.
      await t.goto("/inventory/c/square-tubes");
      const tube = `${card("box4020")} button:has-text("pieces ▾")`;
      await t.scrollTo(tube);
      await t.click(tube, "A box tube: pieces ▾");
      await t.type(`${POP} input[aria-label="Length (mm)"]`, "430", "+ New size: a 430 mm offcut");
      await t.click(`${POP} button:text-is("Add")`, "Add");
      await t.wait(1200);
      await t.click(tube, "The new size is on the list");
      await t.waitFor(`${POP} :text("430mm")`);
      await t.wait(2200);
    },
  },
  {
    id: "change-stock/4",
    reseed: true,
    viewport: "pc",
    shot: "PC. Open a box-tube item, click Spread, click a row's count and type 2, use the pencil to change 600 to 550, add + Length 300.",
    start: "/inventory/c/square-tubes",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      await t.click(`${card("box4020")} .thumb-well`, "Open the box tube");
      await t.click(`${WIN} button[aria-expanded]:has-text("Spread")`, "Spread");
      const panel = `${WIN} div.max-w-md`;
      await t.zoom(panel, { scale: 1.4 });
      await t.caption("Every length, biggest first");
      await t.wait(1400);
      await t.click(`${panel} li:has-text("1000mm") button[aria-label="Type how many pieces"]`, "Tap a count to type it");
      await t.type(`${panel} li:has-text("1000mm") input[aria-label="Pieces of this size"]`, "2", "2 pieces of 1000", { replace: true });
      await t.press("Enter");
      await t.wait(900);
      await t.click(`${panel} button[aria-label="Change size 600mm"]`, "The pencil changes a size");
      await t.type(`${panel} li input[aria-label="Length (mm)"]`, "550", "It was cut to 550", { replace: true });
      await t.click(`${panel} li button:text-is("Add")`);
      await t.wait(900);
      await t.type(`${panel} > div input[aria-label="Length (mm)"]`, "300", "+ Length: a new 300 piece");
      await t.click(`${panel} > div button:text-is("Add")`);
      await t.wait(2000);
    },
  },
  {
    id: "change-stock/5",
    viewport: "phone",
    shot: "Phone. In an item window, tap History; scroll the list showing a Counted line and a Received line.",
    start: "/inventory/c/fasteners",
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.click(`${card("shcs")} .thumb-well`, "Open the item");
      const history = `${WIN} summary:has-text("History")`;
      await t.scrollTo(history);
      await t.click(history, "Tap History");
      await t.waitFor(`${WIN} li:has-text("Set to")`);
      await t.zoom(`${WIN} details ul`, { scale: 1.15 });
      await t.caption("Newest first: who, what, when");
      await t.wait(1400);
      await t.hover(`${WIN} li:has-text("Set to")`, "Counted: “Set to 370 (was 382)”");
      await t.wait(1400);
      await t.scrollBy(300, `${WIN} details div.max-h-56`);
      await t.hover(`${WIN} li:has-text("Received")`, "Received: when it arrived");
      await t.wait(2000);
    },
  },
]);
