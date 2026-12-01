import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { fakeStores, freshInventory, robotsPanel } from "../inventory";

// A row of filter pills (Filters → "ID", "Type"…): its pill whose text starts with the value.
const pill = (page: Page, row: string, value: string) =>
  page
    .locator("main div.flex-wrap", { has: page.locator(`span:text-is("${row}")`) })
    .locator("button[aria-pressed]")
    .filter({ hasText: new RegExp(`^${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\d+$`) });

export default clips([
  {
    id: "browse-inventory/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Open the left panel, tap Inventory; the page shows the search box, the two Short boxes and the group boxes. Then open the left panel again and tap the arrow beside COTS & Motion to show its categories.",
    start: "/",
    warm: ["/inventory"],
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Open the left panel");
      await t.click('aside a[href="/inventory"]', "Tap Inventory");
      await t.waitFor('main button:has-text("Short for Season")');
      await t.caption("The search box, the two Short boxes…");
      await t.wait(1600);
      await t.scrollBy(380);
      await t.caption("…and one box per group");
      await t.wait(1600);
      await t.click('[aria-label="Pages"]', "The left panel again");
      await t.zoom('aside button[aria-label="Show COTS & Motion categories"]', { scale: 1.4 });
      await t.click('aside button[aria-label="Show COTS & Motion categories"]', "The arrow: the group's categories");
      await t.wait(2400);
    },
  },
  {
    id: "browse-inventory/2",
    viewport: "phone",
    shot: 'Phone. On Inventory, tap the box and type "608"; the matching cards show; tap the ✕ in the box to clear it.',
    start: "/inventory",
    prepare: async ({ page }) => {
      await freshInventory(page);
      await fakeStores(page);
    },
    run: async (t) => {
      const box = 'main input[aria-label="Add or find an item"]';
      await t.type(box, "608", "Type in the box: 608");
      await t.caption("Already on the shelf lists the matches");
      await t.wait(1800);
      await t.press("Enter", "Enter: just the matching cards");
      await t.wait(1200);
      await t.scrollBy(260);
      await t.wait(1600);
      await t.scrollTo(box);
      await t.zoom(box, { scale: 1.4 });
      await t.click('main button[aria-label="Clear"]', "✕ clears it");
      await t.wait(1600);
    },
  },
  {
    id: "browse-inventory/3",
    viewport: "pc",
    shot: "PC. Inventory home: click the COTS & Motion group box, then the Bearings category box; the category page opens. Click COTS & Motion in the route line at the top to go back.",
    start: "/inventory",
    warm: ["/inventory/c/bearings"],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      await t.click('main button:has-text("COTS & Motion")', "Click a group: COTS & Motion");
      await t.caption("Its categories, how many items, how many short");
      await t.wait(1800);
      await t.click('main a[href="/inventory/c/bearings"]', "Then a category: Bearings");
      await t.waitFor('main h1:text-is("Bearings")');
      await t.wait(1400);
      const back = 'main nav[aria-label="Category route"] a[href="/inventory?group=cots"]';
      await t.zoom(back, { scale: 1.5 });
      await t.click(back, "The route line takes you back up");
      await t.unzoom();
      await t.wait(2000);
    },
  },
  {
    id: "browse-inventory/4",
    viewport: "phone",
    shot: "Phone. Bearings page: tap Filters, tap ID 8, then a Type value; the cards narrow. Close Filters; the two picks show as pills; tap Clear.",
    start: "/inventory/c/bearings",
    prepare: async ({ page }) => freshInventory(page),
    run: async (t) => {
      const filters = 'main button[aria-expanded]:has-text("Filters")';
      await t.scrollTo(filters);
      await t.click(filters, "Tap Filters");
      await t.click(pill(t.page, "ID", "8"), "ID: 8");
      await t.click(pill(t.page, "Type", "Radial"), "Type: Radial");
      await t.caption("Only those cards stay");
      await t.wait(1500);
      await t.click(filters, "Close Filters");
      await t.zoom(filters, { scale: 1.5 });
      await t.caption("The picks stay beside Filters");
      await t.wait(1800);
      await t.click('main button:text-is("Clear")', "Clear drops them all");
      await t.wait(1500);
    },
  },
  {
    id: "browse-inventory/5",
    viewport: "pc",
    shot: "PC. A category page in Cards; switch to List, then to Table; click one row so the item window opens; close it.",
    start: "/inventory/c/motors",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      const picker = 'main [aria-label^="Show items as:"]';
      await t.click(picker, "Cards, List or Table");
      await t.click('[role="menuitemradio"]:has-text("List")', "List: one line each");
      await t.wait(1600);
      await t.click(picker);
      await t.click('[role="menuitemradio"]:has-text("Table")', "Table: columns");
      await t.wait(1800);
      await t.click(`main tr[data-item="${DEMO_IDS.item("vortex")}"] td >> nth=2`, "Click a row: its window");
      await t.waitFor("dialog[open]");
      await t.wait(1800);
      await t.click('dialog[open] button[aria-label="Close"]', "Close it");
      await t.wait(1000);
    },
  },
  {
    id: "browse-inventory/6",
    viewport: "pc",
    shot: "PC. Inventory home: scroll down, open Recent actions, then All items; pick 2027 in Any season.",
    start: "/inventory",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await freshInventory(page);
    },
    run: async (t) => {
      const recent = 'main button[aria-expanded]:has-text("Recent actions")';
      await t.scrollTo(recent);
      await t.click(recent, "Recent actions: this week's changes");
      await t.wait(2000);
      const all = 'main button[aria-expanded]:has-text("All items (")';
      await t.click(all, "All items: the whole shelf");
      await t.wait(1000);
      await t.scrollTo('main select[aria-label="Season"]');
      await t.select('main select[aria-label="Season"]', "2027", "Any season → 2027");
      await t.wait(2200);
    },
  },
]);
