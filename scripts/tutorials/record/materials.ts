import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const system = (key: "elevator" | "climber") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, key: string) => `#part-${demoId(`part:${sys}:${key}`)}`;
const WINDOW = "dialog[open]";
const ROW = (label: string) => `${WINDOW} dt:text-is("${label}") + dd`;
const OPTION = (text: string) => `div[role="dialog"] li button:has-text("${text}")`;
const SEARCH = 'div[role="dialog"] input[placeholder="Search material…"]';
const VIEW_MENU = 'main button:has([aria-label^="View: "])';
// A plate nobody gave a material yet.
const PLATE = card("elevator", "1690-26-521-01");
const ADD_MATERIAL = `${PLATE} button[aria-haspopup="dialog"]:has-text("+ Material")`;

// The List view (each browser remembers Cards or List).
async function listView(page: Page) {
  const menu = page.locator(VIEW_MENU).first();
  if (!(await menu.textContent())?.includes("List")) {
    await menu.click();
    await page.locator('[role="menuitemradio"]:has-text("List")').click();
    await page.waitForTimeout(500);
  }
}

export default clips([
  {
    id: "materials/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. System page in List view: tap a dashed + Material pill, type '6 mm', the list narrows to the 6 mm sheets.",
    start: system("elevator"),
    prepare: async ({ page }) => {
      await listView(page);
      await page.locator(PLATE).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 300));
    },
    run: async (t) => {
      await t.click(ADD_MATERIAL, "Tap the dashed + Material");
      await t.waitFor(SEARCH);
      await t.caption("Raw Stock first: plates, tubes, shafts");
      await t.wait(1600);
      await t.type(SEARCH, "6 mm", "Type to search: 6 mm");
      await t.caption("Only the 6 mm sheets are left");
      await t.wait(2500);
    },
  },
  {
    id: "materials/2",
    viewport: "phone",
    shot: "Phone. Tap '6 mm Aluminum 6061' in the list; the card's material pill shows it.",
    start: system("elevator"),
    // Where materials/1 ends: the list open, "6 mm" typed.
    prepare: async ({ page }) => {
      await listView(page);
      await page.locator(PLATE).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 300));
      await page.locator(ADD_MATERIAL).click();
      await page.locator(SEARCH).fill("6 mm");
    },
    run: async (t) => {
      await t.click(OPTION("6 mm Aluminum 6061"), "Tap 6 mm Aluminum 6061");
      await t.waitFor(`${PLATE} :text("6 mm Aluminum 6061")`);
      await t.caption("The part shows its material");
      await t.zoom(PLATE, { scale: 1.5 });
      await t.wait(2500);
    },
  },
  {
    id: "materials/3",
    viewport: "pc",
    shot: "PC. Part window: click the box button beside Material; the inventory item window opens on top with its stock; close it.",
    start: system("climber"),
    run: async (t) => {
      const plate = card("climber", "1690-26-411-02");
      await t.scrollTo(plate);
      await t.click(`${plate} >> text=No thumbnail yet`, "Open a part's window");
      // Its properties (locally the 3D part on the left can't load: no R2).
      await t.zoom({ x: 960, y: 400 }, { scale: 1.6, ms: 400 });
      await t.waitFor(`${WINDOW} :text("Last edited")`);
      await t.click(`${ROW("Material")} [aria-label="See it in the inventory"]`, "The box beside Material");
      await t.unzoom();
      await t.waitFor(`${WINDOW} :text("6061-T6 3mm Plate") >> nth=1`);
      await t.caption("The shelf item: its stock and place");
      await t.wait(3000);
      await t.press("Escape", "Close it");
      await t.wait(1200);
    },
  },
  {
    id: "materials/4",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Part window of a part with no material: click Suggest; the Material row shows old → new with the amber rounding note; click Approve.",
    start: system("elevator"),
    run: async (t) => {
      const plate = card("elevator", "1690-26-511-03");
      await t.scrollTo(plate);
      await t.click(`${plate} >> text=No thumbnail yet`, "A part with no material");
      await t.zoom({ x: 800, y: 300 }, { scale: 1.6, ms: 400 });
      await t.waitFor(`${WINDOW} :text("Last edited")`);
      await t.click(`${WINDOW} button:has-text("Suggest")`, "Press Suggest");
      await t.waitFor(`${WINDOW} :text("Rounded to nearest")`);
      await t.zoom({ x: 960, y: 400 }, { scale: 1.6 });
      await t.hover(ROW("Material"), "Old → new, and how it rounded");
      await t.wait(2800);
      await t.click(`${WINDOW} button:text-is("Approve")`, "Approve keeps it");
      await t.wait(2000);
    },
  },
]);
