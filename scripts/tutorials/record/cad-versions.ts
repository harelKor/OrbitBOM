import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page with the Intake isolated. Its tree (seed.ts seedVersions / seedCad): V4
// (a CAD change the BOM hasn't taken) with its sub-version V4 v1, then the BOM releases V3 (BOM is
// on this), V2 and V1. The 3D of each version is the sandbox robot standing in (demoModel.ts),
// older versions with the rollers lower, no cross bar, one side plate…
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const INTAKE = `${CAD}?system=${DEMO_IDS.system("intake")}`;
const node = (name: string) => `main div.flex.items-start:has(> button span.font-mono:text-is("${name}"))`;
const show = (name: string) => `${node(name)} > button[title="Show this version in 3D"]`;
const more = (name: string) => `${node(name)} svg[aria-label="${name}: more"]`;
// The banner's button sometimes misses the recorder's slow press (the banner re-lays out as the
// diff comes in): pressed again at once if it's still there.
const sureClick = async (page: import("playwright-core").Page, sel: string) => {
  await page.waitForTimeout(400);
  const b = page.locator(sel);
  if (await b.isVisible()) await b.click();
};
const ready = async (page: import("playwright-core").Page) => page.locator('button[aria-label="View options"]').waitFor();

export default clips([
  {
    id: "cad-versions/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Demo robot CAD page: Isolate Intake; scroll its Versions tree; point at a version's marks, its 💬 count and a sub-version branch.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await ready(t.page);
        await t.click('button:text-is("Isolate")', "Isolate the Intake: its Versions tree");
        await t.waitFor(node("V3 BOM release"));
        await t.wait(1000);
        await t.zoom(node("V4"), { scale: 1.5 });
        await t.hover(`${node("V4")} span:has-text("Newer in Onshape")`, "Newest on top: a CAD change the BOM hasn't taken");
        await t.wait(2000);
        await t.hover('main :text("V4 v1")', "A sub-version hangs off its version");
        await t.wait(2000);
        await t.unzoom();
        await t.scrollTo(node("V3 BOM release"));
        await t.hover(`${node("V3 BOM release")} span:has-text("BOM is on this")`, "BOM is on this: the version the BOM uses");
        await t.zoom(node("V3 BOM release"), { scale: 1.5 });
        await t.wait(1800);
        await t.unzoom();
        await t.scrollTo(node("V2 BOM release"));
        await t.hover(`${node("V2 BOM release")} button:has-text("💬")`, "💬: its comments");
        await t.zoom(node("V2 BOM release"), { scale: 1.5 });
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-versions/2",
    viewport: "pc",
    shot: "PC. In Intake's Versions tree tap an older version; the 3D recolours; point at the banner (Viewing …, N changed) and the legend; press Back to current.",
    start: INTAKE,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await ready(t.page);
        await t.click(show("V2 BOM release"), "Tap an older version");
        await t.waitFor('text=/Viewing V2/');
        await t.wait(1500);
        const banner = 'main div:has(> button:text-is("Back to current"))';
        await t.hover({ x: 628, y: 430 }, "The 3D shows it then, coloured by what changed");
        await t.wait(1600);
        await t.zoom(banner, { scale: 1.6 });
        await t.hover(banner, "Viewing V2: what changed since V1");
        await t.wait(2200);
        await t.unzoom();
        await t.click(`${banner} button:text-is("Back to current")`, "Back to current");
        await sureClick(t.page, 'button:text-is("Back to current")');
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-versions/3",
    viewport: "pc",
    shot: "PC. Open a version's ⋮ → Compare with Current; drag the fade slider from one end to the other slowly; press Close compare.",
    start: INTAKE,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await ready(t.page);
        await t.click(more("V1 BOM release"), "⋮ on a version");
        await t.click('button:has-text("Compare with")', "Compare with Current");
        const fade = 'input[aria-label="Fade between the two versions"]';
        await t.waitFor(fade);
        await t.wait(1500);
        const box = (await t.page.locator(fade).boundingBox())!;
        const y = box.y + box.height / 2;
        await t.drag({ x: box.x + box.width / 2, y }, { x: box.x + 2, y }, { ms: 1500, caption: "Newer in green, older in yellow: fade between them" });
        await t.drag({ x: box.x + 2, y }, { x: box.x + box.width - 2, y }, { ms: 2600 });
        await t.wait(600);
        await t.click('button:text-is("Close compare")', "Close compare");
        await sureClick(t.page, 'button:text-is("Close compare")');
        await t.wait(1600);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-versions/4",
    viewport: "pc",
    shot: "PC. Open a BOM version's ⋮ → Commit window; open one change's before / after; close the window.",
    start: INTAKE,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await ready(t.page);
        await t.click(more("V2 BOM release"), "⋮ on a BOM version");
        await t.click('button:text-is("Commit window")', "Commit window: what it committed");
        await t.waitFor('dialog[open] :text("Commit window · V2")');
        await t.wait(1400);
        const row = 'dialog[open] li button[aria-expanded]:has-text("Roller Shaft")';
        await t.click(row, "Open a change: before and after");
        await t.waitFor('dialog[open] li:has-text("Roller Shaft") canvas');
        await t.wait(2600);
        await t.press("Escape", "Close it");
        await t.wait(1000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-versions/5",
    viewport: "pc",
    as: "cad",
    shot: `PC as CAD. Demo robot CAD page, Whole robot fold: press + Create version; leave the name, type "Before week 1" in Note; press Create version; the new R version shows on top.`,
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await ready(t.page);
        await t.click('button:text-is("+ Create version"):visible', "Whole robot: + Create version");
        await t.waitFor('dialog[open] :text("Create a robot version")');
        await t.zoom("dialog[open]", { scale: 1.4 });
        await t.hover('dialog[open] input[placeholder^="R"]', "The name: the next R number");
        await t.wait(1200);
        await t.type("dialog[open] textarea", "Before week 1", "A note, if you like");
        await t.unzoom();
        await t.click('dialog[open] button:text-is("Create version")', "Create version");
        await t.waitFor('text=/R1 created/');
        await t.caption("R1 shows on top of the Whole robot tree");
        await t.wait(2500);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
