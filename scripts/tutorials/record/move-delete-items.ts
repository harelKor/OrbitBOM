import { clips, DEMO_IDS } from "../api";
import { card, freshInventory, robotsPanel, WIN } from "../inventory";

const BAR = "main div.sticky.bottom-3";
const select = (key: string) => `${card(key)} button[aria-pressed][aria-label^="Select "]`;

export default clips([
  {
    id: "move-delete-items/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. On a category page, hold a card until it's ticked and the bar shows 1 selected; tap two more cards; hold again and drag across a row of cards; the count goes up.",
    start: "/inventory/c/gears",
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.scrollTo(card("gear14"));
      await t.longPress(`${card("gear14")} .thumb-well`, { ms: 900, caption: "Hold a card" });
      await t.waitFor(`${BAR}:has-text("1 selected")`);
      await t.caption("Ticked: the bar says 1 selected");
      await t.wait(1400);
      await t.click(select("gear48"), "Tap more to add them");
      await t.click(select("gear30"));
      await t.wait(800);
      await t.drag(`${card("gear40")} .thumb-well`, { dx: 60, dy: 260 }, { hold: 700, ms: 1400, caption: "Hold again and drag across" });
      await t.wait(800);
      await t.zoom(`${BAR} span:has-text("selected")`, { scale: 1.5 });
      await t.caption("The count goes up");
      await t.wait(2000);
    },
  },
  {
    id: "move-delete-items/2",
    viewport: "phone",
    shot: "Phone. With 3 selected, tap Move, pick Hubs, adapters & spacers in the category menu, tap the location button and choose a drawer on the map; tap ✓ Confirm move; “Moved 3 items.” shows.",
    start: "/inventory/c/other",
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.longPress(`${card("spacer025")} .thumb-well`, { ms: 900, caption: "Three spacers with no category" });
      await t.click(select("spacer050"));
      await t.click(select("spacer100"));
      await t.wait(600);
      await t.click(`${BAR} button:text-is("Move")`, "Move");
      await t.select(`${BAR} select[aria-label="Move to category"]`, "Hubs, adapters & spacers", "Category: Hubs, adapters & spacers");
      await t.click(`${BAR} button[aria-label="Move to location"]`, "The place: on the shop map");
      const map = `${WIN} [aria-label="Shop map"]`;
      await t.waitFor(map);
      await t.wait(1200);
      await t.click(`${WIN} [data-zone="${DEMO_IDS.place("hardware")}"]`, "Tap the zone: its photo");
      await t.wait(1800);
      // A touch tap here would close the map and land again on the card under it (the touch's
      // click arrives after the window has gone, unselecting that card): picked with the mouse.
      const drawer = `${WIN} [data-spot="${DEMO_IDS.place("drawer-nuts")}"]`;
      await t.hover(drawer, "Tap the drawer");
      const b = (await t.page.locator(drawer).boundingBox())!;
      await t.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await t.wait(800);
      await t.click(`${BAR} button:has-text("Confirm move")`, "✓ Confirm move");
      await t.waitFor(`main :text("Moved 3 items.")`);
      await t.wait(2200);
    },
  },
  {
    id: "move-delete-items/3",
    viewport: "phone",
    shot: "Phone. Hold one card, tap Edit; the item window opens on its form; change the name and tap Save.",
    start: "/inventory/c/rigging-ties",
    captionAt: "top",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      await t.scrollTo(card("zipties"));
      await t.longPress(`${card("zipties")} .thumb-well`, { ms: 900, caption: "Hold one card" });
      await t.click(`${BAR} button:has-text("Edit")`, "Edit");
      await t.waitFor(`${WIN} #item-name`);
      await t.wait(900);
      await t.type(`${WIN} #item-name`, "Zip ties 200mm black", "Change the name", { replace: true });
      await t.click(`${WIN} button:text-is("Save")`, "Save");
      await t.waitFor(`${WIN} p:text-is("Saved.")`);
      await t.wait(2000);
    },
  },
  {
    id: "move-delete-items/4",
    viewport: "pc",
    shot: "PC. Click Delete, pick two items, click Delete 2 items; the question “Delete 2 items from the inventory?” shows; click Delete; the note says they can be brought back from Settings → Recently deleted.",
    start: "/inventory/c/other",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      await t.click('main button[aria-pressed]:text-is("Delete")', "Delete, then pick the items");
      await t.click(select("fabric"), "Long gone: this one…");
      await t.click(select("horns"), "…and this one");
      await t.wait(600);
      await t.click(`${BAR} button:has-text("Delete 2 items")`, "Delete 2 items");
      const ask = 'dialog[open]:has(h2:has-text("Delete 2 items from the inventory?"))';
      await t.waitFor(ask);
      await t.caption("It asks first");
      await t.wait(1600);
      await t.click(`${ask} button.btn-danger`, "Delete");
      await t.waitFor('main :text("Recently deleted")');
      await t.zoom('main :text("Recently deleted")', { scale: 1.4 });
      await t.caption("Back from Settings → Recently deleted");
      await t.wait(2400);
    },
  },
]);
