import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const system = (key: "drivetrain" | "intake" | "shooter" | "climber") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const SEARCH = 'input[placeholder="Search parts, inventory, pages, help"]';
const GROUPS = 'section[aria-label="Groups"]';
const OPTION = (text: string) => `div[role="dialog"] li button:has-text("${text}")`;
const VIEW = (name: string) => `[role="menuitemradio"]:has-text("${name}")`;
const VIEW_MENU = 'main button:has([aria-label^="View: "])';
const COLUMN = (name: string) => `main div.w-64:has(span.uppercase:text-is("${name}"))`;

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}

export default clips([
  {
    id: "system-bom/1",
    viewport: "pc",
    shot: "PC. Robots panel: click the Intake tile under Demo Bot; the system page opens. Hover the progress bar, then the Versions button and the CAD chip.",
    start: dash,
    warm: [system("intake")],
    prepare: async ({ page }) => robotsPanel(page, true),
    run: async (t) => {
      await t.click('aside a[title="Intake"]', "Tap Intake under Demo Bot");
      await t.waitFor('main h1:text-is("Intake")');
      await t.wait(1000);
      await t.hover('main :text("parts done")', "How many parts are done, by status");
      await t.zoom('main :text("parts done")', { scale: 1.4 });
      await t.wait(1800);
      await t.unzoom();
      await t.hover('main button:has-text("Versions")', "Versions: every update from Onshape");
      await t.wait(1600);
      await t.hover('main a[href$="/cad-review"]:has-text("CAD")', "CAD: open comments on its CAD page");
      await t.wait(2000);
    },
  },
  {
    id: "system-bom/2",
    viewport: "phone",
    shot: 'Phone. A system page: tap the top bar search, type "bearing"; the cards narrow down; clear the search.',
    start: system("drivetrain"),
    run: async (t) => {
      await t.type(SEARCH, "bearing", "Tap the search and type");
      await t.wait(600);
      // The dropdown of matches across the app closes; the page's cards stay filtered.
      await t.press("Escape");
      await t.caption("Only the matching cards are left");
      await t.scrollBy(380);
      await t.wait(2200);
      await t.scrollBy(-380);
      await t.click('[aria-label="Clear search"]', "Clear it: every part again");
      await t.press("Escape");
      await t.wait(1500);
    },
  },
  {
    id: "system-bom/3",
    viewport: "pc",
    shot: "PC. System page bar: open Type and pick COTS; open Material and pick one; point at the '… of … parts' count; press Clear; set Type back to All; pick Released in the status menu, then All statuses.",
    start: system("drivetrain"),
    captionAt: "top",
    run: async (t) => {
      const type = 'main button[aria-haspopup="dialog"]:has-text("Type:")';
      const count = 'main div.text-xs:text-matches("^\\\\d+ (of \\\\d+ )?parts$")';
      await t.click(type, "Open Type");
      await t.click(OPTION("COTS"), "COTS: the bought parts");
      await t.hover(count, "The count: how many are shown");
      await t.wait(1500);
      await t.click('main button[aria-haspopup="dialog"]:text-is("Material")', "Open Material");
      await t.click(OPTION("6061-T6 3mm Plate"), "Pick a material");
      await t.wait(600);
      await t.hover(count, "Both at once: no bought part is cut from it");
      await t.zoom(count, { scale: 1.6 });
      await t.wait(2000);
      await t.unzoom();
      await t.click('main button:text-is("Clear")', "Clear removes Material and Process");
      await t.wait(1000);
      await t.click(type, "Type back to All");
      await t.click(OPTION("All"));
      await t.wait(800);
      await t.select('main select[aria-label="Status"]', "Released", "Only one status: Released");
      await t.hover(count);
      await t.wait(2000);
      await t.select('main select[aria-label="Status"]', "", "All statuses again");
      await t.wait(1500);
    },
  },
  {
    id: "system-bom/4",
    viewport: "phone",
    shot: "Phone. System page: swipe the group cards row, tap Bearings (list narrows), tap its ✕, tap Screws so it opens into threads, tap M5, then the back chevron.",
    start: system("drivetrain"),
    captionAt: "top",
    prepare: async ({ page }) => {
      // Mid-screen: the bar above the cards sticks under the top bar and would cover them.
      await page.locator(GROUPS).evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    run: async (t) => {
      const row = `${GROUPS} > div`;
      await t.swipe(`${row} >> nth=0`, { dx: -240 }, { caption: "Swipe the group cards" });
      await t.wait(900);
      await t.swipe(`${row} >> nth=0`, { dx: 240 });
      await t.wait(600);
      await t.click(`${GROUPS} button:has-text("Bearings")`, "Tap Bearings: only the bearings");
      await t.scrollBy(300);
      await t.wait(1800);
      await t.scrollTo(GROUPS);
      await t.click('[aria-label="Show every part, not just Bearings"]', "Its ✕: everything again");
      await t.wait(900);
      await t.click(`${GROUPS} button:has-text("Screws")`, "Screws open into threads");
      await t.wait(1500);
      await t.click(`${GROUPS} div > button:has-text("M5")`, "Tap M5");
      await t.scrollBy(300);
      await t.wait(1800);
      await t.scrollTo(GROUPS);
      await t.click(`${GROUPS} > button`, "The back chevron");
      await t.wait(1500);
    },
  },
  {
    id: "system-bom/5",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. System page: open the view menu at the bar's right end, pick List, then Table (scroll it sideways), then Kanban and drag one Not Started card to Released; back to Cards.",
    start: system("climber"),
    captionAt: "top",
    run: async (t) => {
      await t.click(VIEW_MENU, "The view menu, at the bar's right end");
      await t.click(VIEW("List"), "List: one row per part");
      await t.wait(1800);
      await t.click(VIEW_MENU);
      await t.click(VIEW("Table"), "Table: a spreadsheet");
      await t.waitFor("main table");
      await t.wait(800);
      await t.page.locator("main table").evaluate((el) => {
        const box = el.closest(".overflow-x-auto") as HTMLElement | null;
        box?.scrollBy({ left: 600, behavior: "smooth" });
      });
      await t.wait(1600);
      await t.click(VIEW_MENU);
      await t.click(VIEW("Kanban"), "Kanban: one column per status");
      await t.waitFor(COLUMN("Not Started"));
      await t.wait(800);
      await t.drag(`${COLUMN("Not Started")} div.cursor-grab:has-text("Hook Pad")`, COLUMN("Released"), { ms: 1200, caption: "Drag a card to Released" });
      await t.waitFor(`${COLUMN("Released")} :text("Hook Pad")`);
      await t.wait(1800);
      await t.click(VIEW_MENU, "Back to Cards");
      await t.click(VIEW("Cards"));
      await t.wait(1500);
    },
  },
  {
    id: "system-bom/6",
    viewport: "pc",
    shot: "PC. System page in Cards: point at the type tag, status pill, material and machine pills of one card, then click the card's picture so the part window opens; close it; right-click a part in the 3D View and pick Open part.",
    start: system("shooter"),
    prepare: async ({ page }) => {
      await page.locator(card("shooter", "1690-26-301-01")).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 220));
    },
    run: async (t) => {
      const plate = card("shooter", "1690-26-301-01");
      await t.zoom(plate, { scale: 1.6 });
      await t.hover(`${plate} :text("IN-HOUSE")`, "The type: made by the team");
      await t.wait(1300);
      await t.hover(`${plate} button[aria-haspopup="dialog"]:has-text("In Process 2")`, "Its status");
      await t.wait(1300);
      await t.hover(`${plate} button:has-text("5mm Plate")`, "Its material");
      await t.wait(1300);
      await t.hover(`${plate} button:has-text("Countersunk")`, "Its machines; the one it's at now is lit");
      await t.wait(1800);
      await t.unzoom();
      await t.click(`${plate} >> text=No thumbnail yet`, "Tap the picture: the part window");
      // Its properties: locally the 3D part on the left can't load (no R2).
      await t.zoom({ x: 960, y: 400 }, { scale: 1.6, ms: 400 });
      await t.waitFor('dialog[open] :text("Last edited")');
      await t.wait(2200);
      await t.press("Escape", "Close it");
      await t.unzoom();
      await t.wait(1000);
    },
  },
]);
