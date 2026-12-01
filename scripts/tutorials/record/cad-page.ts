import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page. Its 3D is the sandbox robot standing in (demoModel.ts: no Onshape or
// R2 locally), renamed to the demo robot's Drivetrain / Intake / Elevator parts.
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const INTAKE = DEMO_IDS.system("intake");
const VIEW = { x: 628, y: 430 }; // the middle of the 3D view between the two side columns
const COMMENTS = 'div[data-comments]';

export default clips([
  {
    id: "cad-page/1",
    viewport: "pc",
    shot: "PC. Demo robot: open the left panel, press CAD; the page loads; point at the left panel, the 3D view and the Comments column in turn; press › to fold the comments and ‹ to bring them back.",
    start: `/robots/${R}`,
    warm: [CAD],
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.click(`nav a[href="${CAD}"]`, "In the left panel, press CAD");
        await t.page.waitForURL(`**${CAD}`);
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(1500);
        await t.hover('main h1, main :text-is("Demo Bot") >> nth=0', "Left: + Add comment, Design check, the versions");
        await t.hover('button:text-is("Isolate")');
        await t.wait(1200);
        await t.hover(VIEW, "Middle: the 3D view, view cube top right");
        await t.wait(1600);
        await t.hover(`${COMMENTS} >> text=Whole robot >> nth=0`, "Right: the Comments column");
        await t.wait(1500);
        await t.click('button[aria-label="Hide comments"]', "› folds it into a strip");
        await t.wait(1200);
        await t.click('button[title="Show comments"]', "‹ brings it back");
        await t.wait(1500);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-page/2",
    viewport: "pc",
    shot: "PC. Demo robot CAD page: press Isolate on the Intake fold; only Intake shows in 3D and its Versions tree appears; press ← Demo Bot · whole robot to go back.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.click('button:text-is("Isolate")', "Isolate: only the Intake");
        await t.page.waitForURL(`**system=${INTAKE}*`);
        await t.waitFor('text="Versions"');
        await t.wait(1600);
        await t.hover(VIEW, "Only its parts in 3D");
        await t.wait(1200);
        await t.hover('main :text-is("Versions") >> nth=0', "Its Versions tree");
        await t.wait(1600);
        await t.click('button:has-text("Demo Bot · whole robot")', "← Demo Bot · whole robot: back");
        await t.page.waitForURL((u) => !u.search.includes("system="));
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-page/3",
    viewport: "pc",
    shot: "PC. CAD page of a robot with both models (demo robot or /dev/cad-review): click Basepart at the top of the 3D view, wait for the model, click Final.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page, { basepart: true }),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        const toggle = 'button[role="radio"]:text-is("Basepart"):visible';
        await t.zoom(toggle, { scale: 1.5 });
        await t.click(toggle, "Basepart: the early design");
        await t.wait(800);
        await t.unzoom();
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(1800);
        await t.click('button[role="radio"]:text-is("Final"):visible', "Final: the assembly the BOM comes from");
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "cad-page/4",
    viewport: "phone",
    shot: "Phone. Demo robot CAD page: tap the Versions button top left, the panel slides in; tap Isolate on Intake; close the panel; point at the Intake ✕ chip and tap it to go back; tap + Add comment and close it.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.wait(800);
        await t.click('button[aria-label="Versions"]', "Versions: the panel slides in");
        await t.wait(1200);
        await t.click('button:text-is("Isolate")', "Isolate on Intake");
        await t.page.waitForURL(`**system=${INTAKE}*`);
        await t.wait(1200);
        // The panel's backdrop, right of the panel.
        await t.click({ x: 372, y: 420 }, "Close the panel");
        await t.wait(800);
        const chip = 'button[title="Back to the whole robot"]';
        await t.hover(chip, "Intake ✕: the isolated system");
        await t.wait(1200);
        await t.click(chip, "Tap it: the whole robot again");
        await t.wait(1500);
        await t.click('button:text-is("+ Add comment"):visible', "+ Add comment, at the bottom");
        await t.waitFor('dialog[open]');
        await t.wait(1500);
        await t.click('dialog[open] button[aria-label="Close"]', "Close it");
        await t.wait(1200);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
