import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";
import { robotsPanel } from "../inventory";

// Writing steps on the Demo Bot's Assembly page as a CAD member (3D: demoModel.ts stand-in). The
// seed's Intake column: Build the rollers (sub-assembly 22, "Rollers"), Bolt the side plates to the
// cross bar; Sub-assembly 230 not placed yet; the Bumper Plate in no step. Stills can't upload
// locally (no R2): steps save without their picture.
const R = DEMO_IDS.robot;
const PAGE = `/robots/${R}/assembly`;
const IN = DEMO_IDS.system("intake");
const INTAKE = `${PAGE}?at=${IN}`;
const WIN = "dialog[open]";
const slide = (title: string) => `main article:has(h2:text-is("${title}"))`;
const SIDES = "Bolt the side plates to the cross bar";

async function editing({ page }: { page: Page }) {
  await robotsPanel(page, false);
  await demoModel(page);
  await page.locator('main button:has-text("Edit steps")').first().click();
  await page.waitForTimeout(400);
}

export default clips([
  {
    id: "assembly-write/1",
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Assembly page: open the Intake system, click Edit steps; point at the ↑ ↓ Edit Delete buttons, + Step here, and the + Step / + Sub-assembly step buttons at the bottom.",
    start: PAGE,
    warm: [INTAKE],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await demoModel(page);
    },
    run: async (t) => {
      try {
        await t.scrollBy(330);
        await t.click('main div.snap-start > button:has(span:text-is("Intake"))', "Open the Intake system");
        await t.waitFor('main h1:text-is("Intake")');
        await t.wait(1000);
        await t.click('main button:has-text("Edit steps")', "Press Edit steps");
        await t.waitFor('main button:has-text("Done editing")');
        await t.wait(600);
        const tools = `${slide(SIDES)} > header div.shrink-0`;
        await t.scrollTo(slide(SIDES));
        await t.zoom(tools, { scale: 1.6 });
        await t.hover(`${slide(SIDES)} button[aria-label="Move up"]`, "↑ ↓ move a step");
        await t.wait(900);
        await t.hover(`${slide(SIDES)} button:text-is("Edit")`, "Edit changes it");
        await t.wait(900);
        await t.hover(`${slide(SIDES)} button:text-is("Delete")`, "Delete removes it");
        await t.wait(1000);
        await t.unzoom();
        await t.hover('main button:text-is("+ Step here") >> nth=1', "+ Step here: a new step before this one");
        await t.wait(1400);
        await t.scrollTo('main button:text-is("+ Step")');
        await t.hover('main button:text-is("+ Step")', "At the bottom: + Step");
        await t.wait(1200);
        await t.hover('main button:text-is("+ Sub-assembly step")', "+ Sub-assembly step places a sub-assembly");
        await t.wait(1600);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-write/2",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Click + Step; in the New step window click three parts in the 3D (they turn orange), then search 'bearing' in Parts in this step and pick one; remove one with ✕.",
    start: INTAKE,
    prepare: editing,
    run: async (t) => {
      try {
        await t.scrollTo('main button:text-is("+ Step")');
        await t.click('main button:text-is("+ Step")', "Press + Step");
        await t.waitFor(`${WIN} canvas`);
        await t.wait(1500);
        await t.click({ x: 300, y: 300 }, "Click the parts this step adds");
        await t.wait(700);
        await t.click({ x: 360, y: 340 });
        await t.wait(700);
        await t.click({ x: 420, y: 380 }, "They turn orange");
        await t.wait(1200);
        await t.type(`${WIN} input[placeholder^="Search this system"]`, "bearing", "Or search: bearing");
        await t.click(`${WIN} [role="option"]:has-text("Flanged Bearing")`, "Pick it");
        await t.wait(1000);
        await t.press("Escape");
        const remove = `${WIN} button[aria-label^="Remove "] >> nth=0`;
        await t.zoom(`${WIN} ul.flex-wrap`, { scale: 1.5 });
        await t.click(remove, "✕ drops one");
        await t.wait(1600);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-write/3",
    viewport: "pc",
    as: "cad",
    shot: `PC as CAD. In the New step window rotate the view, type "Press bearings into the side plates" as Title and two lines in What to do, tick Critical step, click Step 1 under Bring in earlier steps, press Save step; the new slide appears.`,
    start: INTAKE,
    prepare: async ({ page }) => {
      await editing({ page });
      await page.locator('main button:text-is("+ Step")').first().click();
      await page.locator(`${WIN} canvas`).first().waitFor();
      const search = page.locator(`${WIN} input[placeholder^="Search this system"]`).first();
      for (const q of ["Intake Side Plate", "Flanged Bearing"]) {
        await search.fill(q);
        await search.press("Enter");
      }
      await search.fill("");
      await page.waitForTimeout(1500);
    },
    run: async (t) => {
      try {
        const box = await t.page.locator(`${WIN} canvas`).first().boundingBox();
        const mid = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
        await t.drag({ x: mid.x - 120, y: mid.y }, { dx: 200, dy: 40 }, { button: "right", ms: 1400, caption: "Turn the view the way a builder looks" });
        await t.wait(600);
        await t.type(`${WIN} input[placeholder="Press bearings into the side plates"]`, "Press bearings into the side plates", "Title");
        await t.type(`${WIN} textarea`, "Flange on the outside of each plate.\nUse the arbor press, not a hammer.", "What to do: a few clear lines");
        await t.click(`${WIN} button[role="checkbox"]:has-text("Critical step")`, "⚠ Critical step: hard to undo");
        await t.wait(600);
        await t.click(`${WIN} button[aria-pressed]:has-text("Step 1")`, "Bring in Step 1, in its own colour");
        await t.wait(1400);
        await t.click(`${WIN} button:text-is("Save step")`, "Save step");
        await t.waitFor(slide("Press bearings into the side plates"));
        await t.scrollTo(slide("Press bearings into the side plates"));
        await t.caption("The new slide");
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-write/4",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Intake system in Edit steps: click + Sub-assembly step, pick 'Sub-assembly 230', Save step; open that sub-assembly, click Rename, type 'Roller arm', OK.",
    start: INTAKE,
    prepare: editing,
    run: async (t) => {
      try {
        await t.scrollTo('main button:text-is("+ Sub-assembly step")');
        await t.click('main button:text-is("+ Sub-assembly step")', "Press + Sub-assembly step");
        await t.waitFor(`${WIN} select`);
        await t.wait(800);
        await t.select(`${WIN} select`, "23", "Pick Sub-assembly 230");
        await t.wait(800);
        await t.click(`${WIN} button:text-is("Save step")`, "Save step");
        const open = 'main button:has-text("Open Sub-assembly 230")';
        await t.waitFor(open);
        await t.scrollTo(open);
        await t.wait(1000);
        await t.click(open, "Open that sub-assembly");
        await t.waitFor('main h1:text-is("Sub-assembly 230")');
        await t.wait(800);
        await t.click('main button:has-text("Edit steps")', "Edit steps");
        // Rename asks with the browser's own prompt, which the video can't show: answered here.
        t.page.once("dialog", (d) => void d.accept("Roller arm"));
        await t.click('main button:text-is("Rename")', "Rename: type Roller arm, OK");
        await t.waitFor('main h1:text-is("Roller arm")');
        await t.zoom("main h1", { scale: 1.6 });
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-write/5",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. In Edit steps, move a step up with ↑, open Edit on it and close, then click Done editing.",
    start: INTAKE,
    prepare: editing,
    run: async (t) => {
      try {
        await t.scrollTo(slide(SIDES));
        await t.click(`${slide(SIDES)} button[aria-label="Move up"]`, "↑ moves a step up");
        await t.wait(1600);
        await t.scrollTo(slide(SIDES));
        await t.click(`${slide(SIDES)} button:text-is("Edit")`, "Edit: the same window");
        await t.waitFor(`${WIN} canvas`);
        await t.wait(1800);
        await t.click(`${WIN} button:text-is("Cancel")`, "Close it");
        await t.wait(600);
        await t.page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
        await t.wait(800);
        await t.click('main button:has-text("Done editing")', "Done editing");
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
