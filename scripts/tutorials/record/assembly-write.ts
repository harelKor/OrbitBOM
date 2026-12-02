import type { Page } from "playwright-core";
import { clips, DEMO_IDS, type Tape } from "../api";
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

// The demo model loaded (the top 3D and the live slide's), so the clip doesn't open on "Loading…".
async function loaded(page: Page) {
  await robotsPanel(page, false);
  await demoModel(page);
  await page.locator("main section.relative canvas").first().waitFor({ timeout: 90_000 });
  if (page.url().includes("?at=")) await page.locator("main article canvas").first().waitFor({ timeout: 90_000 });
  await page.waitForTimeout(800);
}

// No 3D view on screen still loading. Each slide that turns live loads its own 3D for seconds in
// headless Chrome: that wait is cut from the video.
const LOADING = () =>
  ![...document.querySelectorAll("div")].some((el) => el.childElementCount === 0 && /^Loading the (robot|3D view)…$/.test(el.textContent ?? "") && el.getBoundingClientRect().height > 0);
async function settle(t: Tape) {
  await t.wait(300);
  await t.offCamera(() => t.page.waitForFunction(LOADING, null, { timeout: 30_000 }).catch(() => {}));
}

// Edit steps on, and (bottom) scrolled down to the + Step buttons with the slide there drawn.
async function editing(page: Page, bottom = false) {
  await loaded(page);
  await page.locator('main button:has-text("Edit steps")').first().click();
  await page.waitForTimeout(400);
  if (bottom) {
    await page.locator('main button:text-is("+ Step")').first().evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(500);
  }
  await page.waitForFunction(LOADING, null, { timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(500);
}

// A spot on a part in the window's 3D: the stand-in's side plates are perforated, so a guessed
// point can fall in a hole. Tries points around `guess` inside `box` until the hover label names it.
async function findPart(page: Page, name: string, guess: { x: number; y: number }, box: { x0: number; x1: number; y0: number; y1: number }) {
  const points: { x: number; y: number }[] = [];
  for (let x = box.x0; x <= box.x1; x += 5) for (let y = box.y0; y <= box.y1; y += 5) points.push({ x, y });
  points.sort((a, b) => Math.hypot(a.x - guess.x, a.y - guess.y) - Math.hypot(b.x - guess.x, b.y - guess.y));
  const label = page.locator(`${WIN} div.pointer-events-none.absolute.z-20:not(.hidden)`);
  for (const at of points.slice(0, 120)) {
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(480);
    if ((await label.count()) && (await label.first().textContent()) === name) return at;
  }
  return guess;
}
let plate = { x: 388, y: 410 };

export default clips([
  {
    id: "assembly-write/1",
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Assembly page: open the Intake system, click Edit steps; point at the ↑ ↓ Edit Delete buttons, + Step here, and the + Step / + Sub-assembly step buttons at the bottom.",
    start: PAGE,
    warm: [INTAKE],
    prepare: async ({ page }) => loaded(page),
    run: async (t) => {
      try {
        await t.click('main div.snap-start > button:has(span:text-is("Intake"))', "Open the Intake system");
        await t.waitFor('main h1:text-is("Intake")');
        await settle(t);
        await t.wait(500);
        await t.click('main button:has-text("Edit steps")', "Press Edit steps");
        await t.waitFor('main button:has-text("Done editing")');
        const tools = `${slide(SIDES)} > header div.shrink-0`;
        await t.scrollTo(slide(SIDES));
        await settle(t);
        await t.zoom(tools, { scale: 1.6 });
        await t.hover(`${slide(SIDES)} button[aria-label="Move up"]`, "↑ ↓ move a step");
        await t.wait(700);
        await t.hover(`${slide(SIDES)} button:text-is("Edit")`, "Edit changes it");
        await t.wait(700);
        await t.hover(`${slide(SIDES)} button:text-is("Delete")`, "Delete removes it");
        await t.wait(800);
        await t.unzoom();
        await t.hover('main button:text-is("+ Step here") >> nth=1', "+ Step here: a new step before this one");
        await t.wait(1100);
        await t.scrollTo('main button:text-is("+ Step")');
        await settle(t);
        await t.hover('main button:text-is("+ Step")', "At the bottom: + Step");
        await t.wait(900);
        await t.hover('main button:text-is("+ Sub-assembly step")', "+ Sub-assembly step places a sub-assembly");
        await t.wait(1400);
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
    prepare: async ({ page }) => {
      await editing(page, true);
      // Find a solid spot on the front side plate once, with the window opened off camera.
      await page.locator('main button:text-is("+ Step")').first().click();
      await page.locator(`${WIN} canvas`).first().waitFor();
      await page.waitForFunction(LOADING, null, { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(800);
      plate = await findPart(page, "Intake Side Plate", plate, { x0: 370, x1: 447, y0: 392, y1: 463 });
      await page.locator(`${WIN} button:text-is("Cancel")`).first().click();
      await page.waitForTimeout(600);
    },
    run: async (t) => {
      try {
        await t.click('main button:text-is("+ Step")', "Press + Step");
        await t.waitFor(`${WIN} canvas`);
        await settle(t);
        await t.wait(600);
        // Where the stand-in's Intake sits in the window's 3D (1280×800): the front side plate, the
        // cross bar in front, the see-through bumper plate on top. A part is picked once the mouse
        // has rested on it (it lights blue), so each gets a hover first.
        const pick = async (at: { x: number; y: number }, caption?: string) => {
          await t.hover(at, caption);
          // The first hover over the window's 3D takes a while to light a part in headless Chrome.
          await t.offCamera(() => t.page.waitForTimeout(1200));
          await t.click(at);
          await t.wait(500);
        };
        await pick(plate, "Click the parts this step adds");
        await pick({ x: 530, y: 446 });
        await pick({ x: 455, y: 365 }, "They turn orange");
        await t.wait(900);
        await t.type(`${WIN} input[placeholder^="Search this system"]`, "bearing", "Or search: bearing");
        await t.click(`${WIN} [role="option"]:has-text("Flanged Bearing")`, "Pick it");
        await t.wait(800);
        await t.press("Escape");
        await t.zoom(`${WIN} ul.flex-wrap >> nth=0`, { scale: 1.4 });
        await t.click(`${WIN} button[aria-label="Remove Intake Cross Bar"]`, "✕ drops one");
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
      await editing(page, true);
      await page.locator('main button:text-is("+ Step")').first().click();
      await page.locator(`${WIN} canvas`).first().waitFor();
      await page.waitForFunction(LOADING, null, { timeout: 60_000 }).catch(() => {});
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
        await t.drag({ x: mid.x - 120, y: mid.y }, { dx: 110, dy: 25 }, { button: "right", ms: 1200, caption: "Turn the view the way a builder looks" });
        await t.wait(600);
        await t.type(`${WIN} input[placeholder="Press bearings into the side plates"]`, "Press bearings into the side plates", "Title");
        await t.type(`${WIN} textarea`, "Flange outside.\nArbor press, no hammer.", "What to do: a few clear lines");
        await t.click(`${WIN} button[role="checkbox"]:has-text("Critical step")`, "⚠ Critical step: hard to undo");
        await t.wait(600);
        await t.click(`${WIN} button[aria-pressed]:has-text("Step 1")`, "Bring in Step 1, in its own colour");
        await t.wait(1400);
        await t.click(`${WIN} button:text-is("Save step")`, "Save step");
        await t.waitFor(slide("Press bearings into the side plates"));
        await t.scrollTo(slide("Press bearings into the side plates"));
        await settle(t);
        await t.caption("The new slide");
        await t.wait(2000);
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
    prepare: ({ page }) => editing(page, true),
    run: async (t) => {
      try {
        await t.click('main button:text-is("+ Sub-assembly step")', "Press + Sub-assembly step");
        await t.waitFor(`${WIN} select`);
        await settle(t);
        await t.wait(500);
        await t.select(`${WIN} select`, "23", "Pick Sub-assembly 230");
        await t.wait(800);
        await t.click(`${WIN} button:text-is("Save step")`, "Save step");
        const open = 'main button:has-text("Open Sub-assembly 230")';
        await t.waitFor(open);
        await t.scrollTo(open);
        await settle(t);
        await t.wait(600);
        await t.click(open, "Open that sub-assembly");
        await t.waitFor('main h1:text-is("Sub-assembly 230")');
        await settle(t);
        await t.wait(500);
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
    prepare: ({ page }) => editing(page),
    run: async (t) => {
      try {
        await t.scrollTo(slide(SIDES));
        await settle(t);
        await t.click(`${slide(SIDES)} button[aria-label="Move up"]`, "↑ moves a step up");
        await t.wait(1000);
        await t.scrollTo(slide(SIDES));
        await settle(t);
        await t.wait(400);
        await t.click(`${slide(SIDES)} button:text-is("Edit")`, "Edit: the same window");
        await t.waitFor(`${WIN} canvas`);
        await settle(t);
        await t.wait(1400);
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
