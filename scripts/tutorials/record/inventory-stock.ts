// Pilot: Inventory on a phone, open a category, open an item, take one and put it back.
import { clips } from "../api";

export default clips([
  {
    id: "inventory-stock/1",
    viewport: "phone",
    shot: "Phone. Inventory: tap COTS & Motion, tap Gears, tap the 14T gear; in its window tap − then +.",
    start: "/inventory",
    warm: ["/inventory?group=cots", "/inventory/c/gears"],
    run: async (t) => {
      await t.wait(600);
      await t.click('button:has-text("COTS & Motion"):visible', "Open a group of categories");
      await t.click('a[href="/inventory/c/gears"]:visible', "Pick a category");
      await t.click('[aria-label="Open 14T 20 DP 1/2\\" Hex Gear"]', "Tap an item to open it");
      const dialog = t.page.locator("dialog[open]").last();
      await t.waitFor(dialog);
      await t.wait(500);
      await t.zoom(dialog.getByRole("button", { name: "One less" }).first(), { scale: 1.8 });
      await t.click(dialog.getByRole("button", { name: "One less" }).first(), "Took one from the shelf? Tap −");
      await t.wait(900);
      await t.click(dialog.getByRole("button", { name: "One more" }).first(), "Put one back? Tap +");
      await t.wait(1200);
      await t.unzoom();
      await t.caption("Every change is saved and shows in the item's history");
      await t.wait(1800);
    },
  },
]);
