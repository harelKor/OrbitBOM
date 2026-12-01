import { clips, DEMO_IDS } from "../api";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const SEARCH = 'header input[placeholder^="Search parts"]';
const LIST = '[role="listbox"]';

export default clips([
  {
    id: "search-and-shortcuts/1",
    viewport: "pc",
    shot: "PC. On the robot dashboard, click the search box, type “bearing”; the dropdown shows BOM parts and Inventory items; click an inventory item so its window opens over the page; close it, click × in the search box.",
    start: dash,
    run: async (t) => {
      await t.type(SEARCH, "bearing", "Type in the search box");
      await t.waitFor(`${LIST} :text-is("Inventory")`);
      await t.caption("BOM parts, then Inventory items");
      await t.zoom(LIST, { scale: 1.4 });
      await t.wait(2200);
      await t.click(`${LIST} button:has-text("Flanged Bearing"):has-text("on the shelf")`, "Tap an item: its window opens");
      await t.waitFor("dialog[open]");
      await t.unzoom();
      await t.wait(2000);
      await t.click('dialog[open] button[aria-label="Close"]', "Close it");
      await t.wait(600);
      await t.click('[aria-label="Clear search"]', "× clears the box");
      await t.wait(1200);
    },
  },
  {
    id: "search-and-shortcuts/2",
    viewport: "phone",
    shot: "Phone. On Inventory, tap the search button in the top bar, type “m5”; scroll the results; hold on one result to show the preview, lift; tap it so the item window opens.",
    start: "/inventory",
    run: async (t) => {
      await t.click('[aria-label="Search parts and inventory"]', "Tap 🔍 in the top bar");
      await t.type(SEARCH, "m5", "Type “m5”");
      await t.waitFor(`${LIST} button:has-text("on the shelf")`);
      await t.wait(800);
      await t.scrollBy(160, LIST);
      await t.caption("The list scrolls");
      await t.wait(900);
      const nut = `${LIST} button:has-text("M5 Nylock Nut")`;
      await t.longPress(nut, { ms: 1800, caption: "Hold a result to see it whole" });
      await t.wait(600);
      await t.click(nut, "Tap it: the item window opens");
      await t.waitFor("dialog[open]");
      await t.wait(2200);
    },
  },
  {
    id: "search-and-shortcuts/3",
    viewport: "pc",
    shot: "PC. On a system page with many cards, type “plate” in the search box; the cards narrow to plates; clear with ×.",
    start: `/robots/${R}/systems/${DEMO_IDS.system("shooter")}`,
    run: async (t) => {
      await t.caption("A system's cards");
      await t.wait(1200);
      await t.type(SEARCH, "plate", "Type “plate”");
      await t.wait(400);
      // The dropdown would cover the cards: Esc closes it, the filter stays.
      await t.press("Escape");
      await t.caption("The cards narrow to the plates");
      await t.scrollBy(300);
      await t.wait(2400);
      await t.click('[aria-label="Clear search"]', "× shows everything again");
      await t.press("Escape");
      await t.wait(1800);
    },
  },
  {
    id: "search-and-shortcuts/4",
    viewport: "pc",
    shot: "PC. With a caption showing each key: press Ctrl K (the search box focuses), Esc, click an empty spot of the page, then Shift F (Shop Fab opens), Shift V (Inventory), Shift D (the dashboard), then ? (the help window opens), Esc.",
    start: dash,
    warm: [`${dash}/fab`, "/inventory"],
    run: async (t) => {
      await t.press("Control+K", "Ctrl K: the search box");
      await t.wait(1000);
      await t.press("Escape", "Esc");
      await t.wait(900);
      // The page's side margin: nothing there to open.
      await t.click({ x: 177, y: 470 }, "Click the page (keys don't work while typing)");
      await t.press("Shift+F", "Shift F: Shop Fab");
      await t.waitFor('main h1:has-text("Shop Fab")');
      await t.wait(1000);
      await t.press("Shift+V", "Shift V: Inventory");
      await t.waitFor('main h1:has-text("Inventory")');
      await t.wait(1000);
      await t.press("Shift+D", "Shift D: the dashboard");
      await t.waitFor('main :text("3D Assembly Status View")');
      await t.wait(1000);
      await t.press("?", "?: help for this page");
      await t.waitFor("dialog[open]");
      await t.wait(1600);
      await t.press("Escape", "Esc closes it");
      await t.wait(1000);
    },
  },
]);
