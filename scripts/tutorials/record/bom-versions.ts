import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const intake = `/robots/${R}/systems/${DEMO_IDS.system("intake")}`;
const card = (pn: string) => `#part-${demoId(`part:intake:${pn}`)}`;
const WINDOW = "dialog[open]";
const VERSIONS = 'main button:has-text("Versions")';
const version = (label: string) => `${WINDOW} li:has(> div span.font-mono:text-is("${label}"))`;

// Ordered so Revert (which changes the Intake's parts) comes last.
export default clips([
  {
    id: "bom-versions/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "pc",
    shot: "PC. System page: click Versions; the window lists V3, V2, V1 with counts; point at the Current tag.",
    start: intake,
    run: async (t) => {
      await t.click(VERSIONS, "Press Versions");
      await t.waitFor(version("V1"));
      await t.caption("Every version, newest first");
      await t.zoom(`${WINDOW} ul`, { scale: 1.3 });
      await t.wait(1800);
      await t.hover(`${version("V3")} span.rounded-full:has-text("modified")`, "How many parts each one changed");
      await t.wait(1800);
      await t.hover(`${version("V3")} span:text-is("Current")`, "Current: the version the system is on");
      await t.wait(2200);
    },
  },
  {
    id: "bom-versions/2",
    viewport: "pc",
    shot: "PC. Versions window: click V3 to unfold it, click one Modified part to show its before / after pictures; fold it.",
    start: intake,
    prepare: async ({ page }) => {
      await page.locator(VERSIONS).first().click();
      await page.locator(version("V3")).waitFor();
    },
    run: async (t) => {
      const head = `${version("V3")} button[aria-expanded]`;
      await t.click(head, "Tap V3 to unfold it");
      await t.waitFor(`${version("V3")} :text("Intake Side Plate")`);
      await t.zoom(`${WINDOW} ul`, { scale: 1.3 });
      await t.caption("Each part it changed, added or removed");
      await t.wait(3000);
      await t.unzoom();
      await t.click(head, "Tap it again to fold it");
      await t.wait(1500);
    },
  },
  {
    id: "bom-versions/4",
    viewport: "pc",
    shot: "PC. System page: click a blue V3 tag on a card (popover shows Last updated), then click a red Outdated tag; the Outdated window shows Missed update and Update.",
    start: intake,
    prepare: async ({ page }) => {
      await page.locator(card("1690-26-201-01")).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
    },
    run: async (t) => {
      const tag = `${card("1690-26-201-01")} button[aria-haspopup="dialog"]:has(span.font-mono:text-is("V3"))`;
      await t.zoom(card("1690-26-201-01"), { scale: 1.5 });
      await t.click(tag, "The blue V3 tag: up to date");
      await t.waitFor('div[role="dialog"] :text("Last updated")');
      await t.unzoom();
      await t.zoom('div[role="dialog"]:has-text("Last updated")', { scale: 1.5 });
      await t.caption("Last updated: the version it last changed in");
      await t.wait(2500);
      await t.unzoom();
      await t.press("Escape");
      const pivot = card("1690-26-231-01");
      await t.scrollTo(pivot);
      await t.click(`${pivot} button:has-text("Outdated")`, "A red Outdated tag: it missed an update");
      await t.waitFor(`${WINDOW} :text("Missed update")`);
      await t.zoom(`${WINDOW}:has-text("Missed update")`, { scale: 1.3 });
      await t.hover(`${WINDOW} button:has-text("V3")`, "Missed update: the change it missed");
      await t.wait(1800);
      await t.hover(`${WINDOW} button:text-is("Update")`, "Update brings just this part up to date");
      await t.wait(2200);
    },
  },
  {
    id: "bom-versions/5",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Open a released part with a Changed tag: point at Fab: V2 by the name, click Versions (Part versions window), close, click Update fab version; the tag updates.",
    start: intake,
    run: async (t) => {
      const shaft = card("1690-26-221-01");
      await t.scrollTo(shaft);
      await t.click(`${shaft} >> text=No thumbnail yet`, "Open a released part");
      await t.waitFor(`${WINDOW} :text("Last edited")`);
      // Its flat picture instead of the 3D part, which can't load locally (no R2).
      await t.click(`${WINDOW} button[aria-pressed]:has-text("Thumbnail")`, "Thumbnail: its flat picture");
      await t.zoom({ x: 600, y: 170 }, { scale: 1.5 });
      await t.hover(`${WINDOW} :text("Fab: V2")`, "Fab: V2: Shop Fab makes it as V2; red, the BOM moved on");
      await t.wait(2200);
      await t.click(`${WINDOW} button:has-text("Versions")`, "Versions: only the ones that changed it");
      await t.waitFor(`${WINDOW} :text("Part versions")`);
      await t.wait(2500);
      await t.press("Escape", "Close it");
      await t.click(`${WINDOW} button:has-text("Update fab version")`, "Update fab version");
      await t.waitFor(`${WINDOW} :text("Fab: V3")`);
      await t.caption("Fab: V3: the shop gets the newest");
      await t.wait(2500);
    },
  },
  {
    id: "bom-versions/3",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Versions window: click Revert on V2, confirm; V3 is marked Latest and the button reads Outdated; then click Back to latest.",
    start: intake,
    prepare: async ({ page }) => {
      await page.locator(VERSIONS).first().click();
      await page.locator(version("V2")).waitFor();
    },
    run: async (t) => {
      await t.click(`${version("V2")} button:text-is("Revert")`, "Revert on V2");
      await t.waitFor(`${WINDOW} button:text-is("Revert") >> nth=-1`);
      await t.caption("Revert this system to V2?");
      await t.wait(1500);
      const confirm = t.page.locator(`${WINDOW} button:text-is("Revert")`).last();
      await t.click(confirm, "Revert: Onshape isn't changed");
      await t.waitFor(`${version("V3")} span:text-is("Latest")`);
      await t.zoom(`${WINDOW} ul`, { scale: 1.3 });
      await t.caption("V3 stays on top, marked Latest");
      await t.wait(2500);
      await t.unzoom();
      await t.press("Escape");
      await t.hover(VERSIONS, "The Versions button reads Outdated");
      await t.zoom(VERSIONS, { scale: 1.6 });
      await t.wait(2000);
      await t.unzoom();
      await t.click('main button:text-is("Back to latest (V3)")', "Back to latest undoes the revert");
      await t.page.locator('main button:text-is("Back to latest (V3)")').waitFor({ state: "detached", timeout: 15_000 });
      await t.wait(2000);
    },
  },
]);
