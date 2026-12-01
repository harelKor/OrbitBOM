import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page with the sandbox robot standing in for its 3D (demoModel.ts). The check
// runs in the browser on that model (its made-up clashes: a gusset placed twice, a standoff through
// the front rail). Step 1's run is saved, so the later steps open on its results.
// Step 6 (Write it up with AI) isn't recorded: it needs Gemini.
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const PANEL = 'main section:has(> button:has-text("Design check"))';
const HEAD = `${PANEL} > button[aria-expanded]`;
type P = { page: import("playwright-core").Page };
// The model loaded, the Design check open with its results.
const openCheck = async ({ page }: P, run = false) => {
  await demoModel(page);
  await page.locator('button[aria-label="View options"]').waitFor();
  await page.waitForTimeout(1200);
  await page.locator(HEAD).click();
  if (run) {
    await page.locator(`${PANEL} button:text-is("Run the check"), ${PANEL} button:text-is("Run again")`).first().click();
    await page.locator(`${PANEL} button:text-is("Run again")`).waitFor({ timeout: 120_000 });
  }
  await page.locator(`${PANEL} :text("Overlapping parts")`).waitFor({ timeout: 60_000 });
};

export default clips([
  {
    id: "design-check/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Demo robot CAD page (or /dev/viewer's check panel): open the Design check heading, press Run the check; let the progress bar run through its steps; end on the results.",
    start: CAD,
    prepare: async ({ page }) => {
      await demoModel(page);
      await page.locator('button[aria-label="View options"]').waitFor();
      await page.waitForTimeout(1200);
    },
    run: async (t) => {
      try {
        await t.click(HEAD, "Open the Design check");
        await t.wait(800);
        await t.zoom(PANEL, { scale: 1.4 });
        await t.click(`${PANEL} button:text-is("Run the check")`, "Run the check: it runs in this browser");
        await t.waitFor(`${PANEL} button:text-is("Run again")`, { timeout: 120_000 });
        await t.caption("Done: who ran it, and the results");
        await t.unzoom();
        await t.wait(2600);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-check/2",
    viewport: "pc",
    shot: "PC. Design check results: point at the Weight total and the limit bar; open Weight unknown, tap one part's weight, type 120, press Save; scroll to Size.",
    start: CAD,
    prepare: (t) => openCheck(t),
    run: async (t) => {
      try {
        const weight = `${PANEL} div:has(> h3:text-is("Weight"))`;
        await t.scrollTo(weight);
        await t.zoom(weight, { scale: 1.5 });
        await t.hover(`${weight} span.text-2xl`, "The robot's weight…");
        await t.wait(1500);
        await t.hover(`${weight} div.h-1\\.5`, "…against its limit");
        await t.wait(1600);
        const unknown = `${weight} li:has(button[title^="guess"])`;
        await t.click(`${unknown} button[title^="guess"] >> nth=0`, "Weight unknown: tap a part's weight");
        await t.type(`${PANEL} input[aria-label="Grams, one copy"]`, "120", "Type the real one, in grams", { replace: true });
        await t.click(`${PANEL} form button:text-is("Save")`, "Save");
        await t.wait(1400);
        await t.unzoom();
        const size = `${PANEL} div:has(> h3:text-is("Size"))`;
        await t.scrollTo(size);
        await t.zoom(size, { scale: 1.5 });
        await t.caption("Size: frame perimeter, frame and height");
        await t.wait(2400);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-check/3",
    viewport: "pc",
    shot: "PC. In Overlapping parts press Show on the first row (the red overlap shows); press Esc; press Comment on it (Add a comment opens filled in), close it; press It's fine on a press-fit row.",
    start: CAD,
    prepare: (t) => openCheck(t),
    run: async (t) => {
      try {
        const block = `${PANEL} div:has(> h3:has-text("Overlapping parts"))`;
        await t.scrollTo(block);
        const first = `${block} > ul > li:first-child`;
        await t.click(`${first} button:text-is("Show")`, "Show: the overlap in red");
        await t.wait(2600);
        await t.press("Escape", "Esc ends it");
        await t.wait(800);
        await t.click(`${first} button:text-is("Comment")`, "Comment: Add a comment, filled in");
        await t.waitFor("dialog[open] textarea");
        await t.wait(2200);
        await t.click('dialog[open] button[aria-label="Close"]', "Close it");
        await t.wait(600);
        await t.click(`${block} > ul > li:last-child button:text-is("It's fine")`, "It's fine: meant to be (a press fit)");
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-check/4",
    viewport: "pc",
    shot: "PC. Scroll to the other findings; press Show on a Hard to reach row (red dot); press Esc.",
    start: CAD,
    prepare: (t) => openCheck(t),
    run: async (t) => {
      try {
        // The stand-in model has no Hard to reach findings: its Not attached ones work the same way.
        const block = `${PANEL} div:has(> h3:has-text("Not attached"))`;
        await t.scrollTo(block);
        await t.caption("The other findings");
        await t.wait(1200);
        await t.click(`${block} li:first-child button:text-is("Show")`, "Show: the spot in red");
        await t.wait(2600);
        await t.press("Escape", "Esc");
        await t.wait(1200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-check/5",
    viewport: "pc",
    shot: "PC. Tap a flat plate in 3D, press Stress test …; tap one hole twice (red) and two holes once (blue); set the force to 200 N and Pushes ↓ down; press Run; point at the result's safety factor.",
    start: CAD,
    prepare: (t) => openCheck(t),
    run: async (t) => {
      try {
        await t.click(PLATE, "Tap a plate in the 3D view");
        const stress = `${PANEL} button:has-text("Stress test")`;
        await t.scrollTo(stress);
        await t.click(stress, "Stress test");
        await t.waitFor("dialog[open] svg circle");
        const hole = (n: number) => `dialog[open] svg circle.cursor-pointer >> nth=${n}`;
        await t.click(hole(0), "First tap: bolted down (blue)");
        await t.click(hole(2));
        await t.click(hole(13), "Tap twice: where the load goes in (red)");
        await t.click(hole(13));
        await t.type('dialog[open] label:has-text("Force") input', "200", "Force: 200 N", { replace: true });
        await t.select('dialog[open] label:has-text("Pushes") select', "-90", "Pushes ↓ down");
        await t.click('dialog[open] button:text-is("Run")', "Run");
        await t.waitFor("dialog[open] >> text=/safety factor/");
        await t.hover("dialog[open] >> text=/safety factor/", "The safety factor: under 2 is thin for a robot");
        await t.zoom("dialog[open] >> text=/safety factor/", { scale: 1.5 });
        await t.wait(2600);
      } finally {
        await endDemoModel();
      }
    },
  },
]);

// The intake's front side plate, whole robot view (a flat plate with holes).
const PLATE = { x: 655, y: 522 };
