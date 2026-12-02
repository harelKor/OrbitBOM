import { clips, DEMO_IDS, type Point, type Tape } from "../api";
import { card, freshInventory, robotsPanel } from "../inventory";

const BAR = "main div.sticky.bottom-3";
// The seed's deleted system and item (seed.ts seedTrash).
const entry = (label: string) => `main ul li:has(span:text-is('${label}'))`;
const OMNI = `3" Omni Wheel`;
// The left part of a full-width row or list (name, kind, when), where a zoom should look.
const leftOf = async (t: Tape, target: string): Promise<Point> => {
  const b = (await t.page.locator(target).first().boundingBox())!;
  return { x: b.x + 300, y: b.y + Math.min(b.height / 2, 60) };
};

export default clips([
  {
    id: "recently-deleted/1",
    viewport: "pc",
    shot: "PC. As an admin in Edit, delete a test inventory item from Inventory (confirm the window); then open Settings → Recently deleted and point at its new row.",
    start: "/inventory/c/other",
    warm: ["/settings?tab=deleted"],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      await t.click('main button[aria-pressed]:text-is("Delete")', "Delete, then pick the item");
      await t.click(`${card("horns")} button[aria-pressed][aria-label^="Select "]`, "Long gone: these servo horns");
      await t.click(`${BAR} button:has-text("Delete 1 item")`, "Delete 1 item");
      const ask = 'dialog[open]:has(h2:has-text("Delete 1 item from the inventory?"))';
      await t.waitFor(ask);
      await t.caption("It stays in Recently deleted for 30 days");
      await t.zoom(ask, { scale: 1.5 });
      await t.wait(2200);
      await t.click(`${ask} button.btn-danger`, "Delete");
      await t.unzoom();
      await t.wait(1200);
      await t.click('aside a[href="/settings"]', "Now Settings…");
      await t.click('main button[role="tab"]:text-is("Recently deleted")', "…Recently deleted");
      const row = entry("Broken servo horns");
      await t.waitFor(row);
      await t.hover(`${row} span:text-is("Broken servo horns")`, "There it is, on top");
      await t.zoom(await leftOf(t, row), { scale: 1.5 });
      await t.wait(2600);
    },
  },
  {
    id: "recently-deleted/2",
    reseed: true,
    viewport: "pc",
    shot: "PC. As an admin in Edit: Settings → Recently deleted; the list shows a deleted system and an inventory item with their kind tags, time, name and row counts.",
    start: "/settings?tab=deleted",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.caption("What was deleted in the last 30 days");
      await t.zoom(await leftOf(t, "main ul"), { scale: 1.5 });
      await t.wait(1600);
      await t.hover(`${entry("Turret")} span:text-is("System")`, "What it was: a system…");
      await t.wait(1400);
      await t.hover(`${entry(OMNI)} span:text-is("Inventory item")`, "…an inventory item");
      await t.wait(1400);
      await t.hover(`${entry("Turret")} span.text-xs`, "When, who, and how many rows went with it");
      await t.wait(2800);
    },
  },
  {
    id: "recently-deleted/3",
    viewport: "pc",
    shot: "PC. Click Bring back on the inventory item; it reads Bringing back… then the success note shows and the row is gone; open Inventory to show the item is back.",
    start: "/settings?tab=deleted",
    warm: ["/inventory", "/inventory/c/wheels"],
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click(`${entry(OMNI)} button:text-is("Bring back")`, "Bring back");
      await t.waitFor('main [role="status"]:has-text("Brought back")');
      await t.caption("Back, with everything that went with it");
      await t.zoom(await leftOf(t, 'main [role="status"]:has-text("Brought back")'), { scale: 1.5 });
      await t.wait(2400);
      await t.unzoom();
      await t.click('aside a[href="/inventory"]', "In Inventory…");
      await t.click('main button:has-text("COTS & Motion")', "…COTS & Motion…");
      await t.click('main a[href="/inventory/c/wheels"]', "…Wheels & rollers");
      const omni = `main [data-item="${DEMO_IDS.item("omni")}"]`;
      await t.waitFor(omni);
      await t.scrollTo(omni);
      await t.caption("The item is back on the shelf");
      await t.zoom(omni, { scale: 1.5 });
      await t.wait(2400);
    },
  },
]);
