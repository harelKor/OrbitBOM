import { clips, DEMO_IDS, type Point, type Tape } from "../api";
import { card, freshInventory, robotsPanel, WIN } from "../inventory";

const zone = (key: string) => `[data-zone="${DEMO_IDS.place(key)}"]`;
const spot = (key: string) => `[data-spot="${DEMO_IDS.place(key)}"]`;
const MAP = `${WIN} [aria-label="Shop map"]`;
// The middle of an element on screen (for gestures that start on the map, not on a button).
const middle = async (t: Tape, target: string): Promise<Point> => {
  const b = (await t.page.locator(target).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

export default clips([
  {
    id: "shop-map/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. On an M5 screw card, tap the map icon; the Where is it? window flies from the floor plan into the zone photo and lights the drawer; hold 2 s on the drawer.",
    start: "/inventory/c/fasteners",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const screws = card("shcs");
      await t.scrollTo(screws);
      await t.zoom(`${screws} button[aria-label="Where is it?"]`, { scale: 1.5 });
      await t.click(`${screws} button[aria-label="Where is it?"]`, "Tap the map icon");
      await t.unzoom();
      await t.waitFor(MAP);
      await t.caption("It flies there: zone, photo, drawer");
      await t.wait(3200);
      await t.caption("The drawer is lit: go get it");
      await t.wait(2200);
    },
  },
  {
    id: "shop-map/2",
    viewport: "phone",
    shot: "Phone. In the map window, pinch out from the floor plan into a zone until its photo stands up; drag the drawer slider left and back; tap ↩ Floor plan; tap Look inside → on the zone's bar.",
    start: "/inventory",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await page.locator('main button:has-text("Map")').click();
      await page.locator(MAP).waitFor();
      await page.waitForTimeout(1500);
    },
    run: async (t) => {
      const out = `${WIN} button:has-text("↩ Floor plan")`;
      await t.pinch(await middle(t, `${WIN} ${zone("hardware")}`), 2.2, { ms: 1100, caption: "Pinch out on a zone…" });
      for (let i = 0; i < 5 && !(await t.page.locator(out).isVisible()); i++) {
        await t.wait(300);
        await t.pinch(await middle(t, `${WIN} ${zone("hardware")}`), 2.4, { ms: 1000, caption: "…until its photo stands up" });
      }
      await t.wait(1600);
      const slider = `${WIN} input[aria-label="Drawer tag opacity"]`;
      await t.waitFor(slider);
      const b = (await t.page.locator(slider).boundingBox())!;
      const y = b.y + b.height / 2;
      await t.drag({ x: b.x + b.width - 6, y }, { x: b.x + 6, y }, { ms: 900, caption: "The slider fades the drawer boxes" });
      await t.wait(800);
      await t.drag({ x: b.x + 6, y }, { x: b.x + b.width - 6, y }, { ms: 900 });
      await t.wait(600);
      await t.click(`${WIN} button:has-text("↩ Floor plan")`, "↩ Floor plan");
      await t.wait(1200);
      await t.click(`${WIN} button:has-text("Look inside →")`, "Look inside → steps back in");
      await t.wait(2200);
    },
  },
  {
    id: "shop-map/3",
    viewport: "phone",
    shot: "Phone. Step into a 360° zone, drag to turn around, tap a round door arrow; the next zone's picture comes in; tap Back.",
    start: "/inventory",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await page.locator('main button:has-text("Map")').click();
      await page.locator(MAP).waitFor();
      await page.waitForTimeout(1500);
    },
    run: async (t) => {
      await t.click(`${WIN} ${zone("build")}`, "Tap the 360° zone: you stand in it");
      await t.wait(2000);
      const view = await middle(t, MAP);
      const door = `${WIN} button[aria-label="Walk to the next zone"]`;
      // Turn round until the door to the hardware drawers comes into view.
      for (let i = 0; i < 8 && !(await t.page.locator(door).isVisible()); i++) {
        await t.drag({ x: view.x + 120, y: view.y + 60 }, { x: view.x - 120, y: view.y + 60 }, { ms: 900, caption: "Drag to turn around" });
        await t.wait(300);
      }
      await t.wait(800);
      await t.click(`${WIN} button[aria-label="Walk to the next zone"]`, "A round arrow is a door: tap it");
      await t.wait(2200);
      await t.click(`${WIN} button[title="Back to the zone you came from"]`, "Back: where you came from");
      await t.wait(2200);
    },
  },
  {
    id: "shop-map/4",
    viewport: "pc",
    shot: "PC. On Inventory, click the docked map's floor to open it as a window, step into a zone, click a drawer; the bar lists its items; click Show these items; the page filters and a chip with ✕ shows; click ✕.",
    start: "/inventory",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      const docked = 'main [aria-label="Shop map"]';
      const b = (await t.page.locator(docked).first().boundingBox())!;
      await t.click({ x: b.x + b.width * 0.12, y: b.y + b.height * 0.8 }, "Click the map's floor: it opens big");
      await t.waitFor(MAP);
      await t.wait(1400);
      await t.click(`${WIN} ${zone("hardware")}`, "Click a zone: into its photo");
      await t.wait(2000);
      await t.click(`${WIN} ${spot("drawer-screws")}`, "Click a drawer");
      await t.caption("The bar: how many items, and which");
      await t.wait(2200);
      await t.click(`${WIN} button:has-text("Show these items")`, "Show these items");
      const chip = 'main button[title="Clear the place filter"]';
      await t.waitFor(chip);
      await t.zoom(chip, { scale: 1.5 });
      await t.caption("Only what's in that drawer");
      await t.wait(2000);
      await t.click(chip, "✕ shows everything again");
      await t.wait(1600);
    },
  },
  {
    id: "shop-map/5",
    viewport: "phone",
    shot: "Phone. In an item window tap the map icon, tap Move to another place, step into a zone, tap a shelf; the window shows the new place.",
    start: "/inventory/c/fasteners",
    captionAt: "top",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await page.locator(`${card("bhcs")} .thumb-well`).click();
      await page.locator(`${WIN} summary:has-text("History")`).waitFor();
    },
    run: async (t) => {
      await t.click(`${WIN} button[aria-label="Where is it?"]`, "The map icon");
      await t.wait(2600);
      await t.click('dialog[open] button[aria-label="Move to another place"]', "Move to another place");
      // The innermost window: the item window holds "Where is it?", which holds this one.
      const pick = 'dialog[open]:not(:has(dialog[open])):has(h2:text-is("Choose a place"))';
      await t.waitFor(`${pick} [aria-label="Shop map"]`);
      await t.wait(2000);
      await t.click(`${pick} button:has-text("↩ Floor plan")`, "Out to the floor plan");
      await t.wait(1000);
      await t.click(`${pick} button:has-text("Look inside →")`, "Step into a zone");
      await t.wait(1800);
      await t.click(`${pick} ${spot("tool-shelf")}`, "Tap a shelf: chosen");
      await t.wait(1200);
      await t.click(`${WIN} button[aria-label="Where is it?"]`, "The map icon: its new place");
      await t.wait(3000);
    },
  },
]);
