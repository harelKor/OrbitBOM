import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// The Demo Bot's CAD page (its 3D: the sandbox robot standing in, demoModel.ts). The seed has one
// Design Review open (DR 1), so Finish (step 4) is recorded first, then Start (step 1) opens DR 2,
// which steps 2 and 3 use.
const R = DEMO_IDS.robot;
const CAD = `/robots/${R}/cad-review`;
const COMMENTS = "div[data-comments]";
const DIALOG = "dialog[open]";
const INTAKE_PLATE = { x: 655, y: 522 }; // the intake's front side plate, whole robot view

export default clips([
  {
    id: "design-reviews/4",
    reseed: true,
    viewport: "pc",
    shot: "PC as admin. Press Finish DR; point at Started at robot version …; tick Create a robot version for it, leave the name; press Confirm; the toast shows and the blue glow goes.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.click('button:text-is("Finish DR"):visible', "Finish DR");
        await t.waitFor(`${DIALOG} :text("Started at robot version")`);
        await t.zoom(DIALOG, { scale: 1.4 });
        await t.hover(`${DIALOG} p:has-text("Started at robot version")`, "Where it started");
        await t.wait(1600);
        await t.click(`${DIALOG} label:has-text("Create a robot version for it") input`, "Create a robot version for it");
        await t.waitFor(`${DIALOG} :text("Version name")`);
        await t.caption("Its name: the next R number");
        await t.wait(1800);
        await t.unzoom();
        await t.click(`${DIALOG} button:text-is("Confirm")`, "Confirm");
        await t.waitFor('text="DR 1 finished"');
        await t.caption("Finished: the blue glow goes");
        await t.wait(2500);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-reviews/1",
    viewport: "pc",
    shot: `PC as admin. Demo robot CAD page: press Start DR; pick Choose systems, tick Intake; type "Intake and arm, first full CAD" in State; press Start DR; the toast and the blue corner glow show.`,
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.click('button:text-is("Start DR"):visible', "Press Start DR");
        await t.waitFor(`${DIALOG} [role="radiogroup"][aria-label="Systems included"]`);
        await t.click(`${DIALOG} button[role="radio"]:text-is("Choose systems")`, "Choose systems…");
        // Only systems linked to Onshape are offered: the demo robot's Intake.
        await t.click(`${DIALOG} label:has-text("Intake") input`, "…and tick them");
        await t.type(`${DIALOG} textarea`, "Intake and arm, first full CAD", "State: what's reviewed, where it's at");
        await t.click(`${DIALOG} button:text-is("Start DR")`, "Start DR");
        await t.waitFor('text="Design Review started"');
        await t.caption("A blue glow: a DR is open");
        await t.wait(2800);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-reviews/2",
    viewport: "pc",
    shot: "PC. With the DR open, add a comment on an Intake part; point at its DR tag; open an older comment's ⋯ menu → Add to DR…, pick the DR.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        await t.click('button:text-is("+ Add comment"):visible', "Add a comment on an Intake part");
        await t.click(INTAKE_PLATE);
        await t.waitFor(`${DIALOG} >> text=Intake Side Plate`);
        await t.type(`${DIALOG} textarea`, "Can the side plates be 3 mm instead of 5?");
        await t.click(`${DIALOG} button:text-is("Add comment")`);
        const mine = `${COMMENTS} li:has-text("side plates be 3 mm")`;
        await t.waitFor(mine);
        await t.scrollTo(mine);
        const tag = `${mine} span[title^="DR 2:"]`;
        await t.hover(tag, "It joins the open DR: its DR tag");
        await t.zoom(mine, { scale: 1.5 });
        await t.wait(2000);
        await t.unzoom();
        const older = `${COMMENTS} li:has-text("front rail")`;
        await t.scrollTo(older);
        await t.click(`${older} [aria-label="More"]`, "An older comment: ⋯ → Add to DR…");
        await t.click('button:text-is("Add to DR…")');
        await t.waitFor(`${DIALOG}:has-text("Add to a Design Review")`);
        await t.wait(800);
        await t.click(`${DIALOG} button:has-text("DR 2")`, "Pick the DR");
        await t.waitFor(`${older} span[title^="DR 2:"]`);
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "design-reviews/3",
    viewport: "pc",
    shot: "PC. Open the DR's ▾ filter above the comments, pick the open DR; then set the status funnel to All; switch the DR filter back to All comments.",
    start: CAD,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('button[aria-label="View options"]');
        const drs = `${COMMENTS} span[title="Show one Design Review's comments"]`;
        const list = '[role="listbox"][aria-label="Design Reviews"]';
        await t.zoom(COMMENTS, { scale: 1.3 });
        await t.click(drs, "DR's ▾: one Design Review's comments");
        await t.click(`${list} [role="option"]:has-text("DR 2")`, "Pick the open DR");
        await t.wait(1800);
        await t.click(`${COMMENTS} [aria-label^="State filter:"]`, "With the status funnel: All");
        await t.click('[role="listbox"][aria-label="State filter"] button:has-text("All")');
        await t.wait(1800);
        await t.click(drs, "Back to All comments");
        await t.click(`${list} [role="option"]:has-text("All comments")`);
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
