import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";
import { robotsPanel } from "../inventory";

// The Demo Bot's Assembly page. Its 3D is the sandbox robot standing in (demoModel.ts: no Onshape
// or R2 locally), renamed to the demo robot's Drivetrain / Intake / Elevator parts; the seed's
// steps (seed.ts seedAssembly) use those parts' keys. Steps have no stills locally (no R2), so a
// slide that isn't live shows "Tap to show in 3D" instead of its picture.
const R = DEMO_IDS.robot;
const PAGE = `/robots/${R}/assembly`;
const DT = DEMO_IDS.system("drivetrain");
const IN = DEMO_IDS.system("intake");
const ROLLERS = `${PAGE}?at=${IN}:22`;
const SYSTEM_DT = `${PAGE}?at=${DT}`;
const TOP = "main section.relative";
const slide = (title: string) => `main article:has(h2:text-is("${title}"))`;

export default clips([
  {
    id: "assembly-guide/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Left panel: click Assembly; the 3D robot in sub-assembly colours; hover one part so its sub-assembly lights with its name; switch to CAD colours and back to Assembly.",
    start: `/robots/${R}`,
    warm: [PAGE],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await demoModel(page);
    },
    run: async (t) => {
      try {
        await t.click(`nav a[href="${PAGE}"]`, "In the left panel, press Assembly");
        await t.page.waitForURL(`**${PAGE}`);
        await t.waitFor(`${TOP} canvas`);
        await t.caption("The robot, each sub-assembly in its own colour");
        await t.wait(2200);
        await t.hover({ x: 630, y: 297 }, "Hover a part: its whole sub-assembly lights up");
        await t.waitFor(`${TOP} span.font-semibold:text-is("Swerve module")`);
        await t.zoom(`${TOP} div.pointer-events-none.bottom-3.left-3`, { scale: 1.5 });
        await t.wait(2000);
        await t.unzoom();
        await t.click(`${TOP} button:text-is("CAD colours")`, "CAD colours: Onshape's colours");
        await t.wait(2000);
        await t.click(`${TOP} button:text-is("Assembly")`, "Assembly: the sub-assembly colours again");
        await t.wait(2000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-guide/2",
    viewport: "pc",
    shot: "PC. Assembly page: point at the system columns and their progress, click a sub-assembly step (layers icon) so its page opens.",
    start: PAGE,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await demoModel(page);
    },
    run: async (t) => {
      try {
        await t.waitFor(`${TOP} canvas`);
        await t.scrollBy(330);
        const col = (name: string) => `main div.snap-start:has(> button span:text-is("${name}"))`;
        await t.hover(`${col("Drivetrain")} > button`, "One column per system, its steps in order");
        await t.wait(1600);
        await t.zoom(`${col("Drivetrain")} > button span.rounded-full`, { scale: 1.6 });
        await t.caption("Steps done out of all");
        await t.wait(1600);
        await t.unzoom();
        await t.hover(`${col("Intake")} li:has(button.border-dashed)`, "Dashed: a sub-assembly not placed yet");
        await t.wait(1600);
        const sub = `${col("Drivetrain")} button:has(span:text-is("Mount the four swerve modules"))`;
        await t.zoom(sub, { scale: 1.5 });
        await t.click(sub, "The layers icon: a whole sub-assembly");
        await t.waitFor('main h1:text-is("Swerve module")');
        await t.waitFor(`${TOP} canvas`);
        await t.unzoom();
        await t.caption("Its own page: its steps as slides");
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-guide/3",
    viewport: "phone",
    shot: "Phone. An opened sub-assembly: scroll through two slides, tap a slide's picture so it turns into live 3D, rotate it, tap a part so its window opens; close.",
    start: ROLLERS,
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('main h1:text-is("Rollers")');
        await t.waitFor(`${TOP} canvas`);
        await t.caption("Each step is a slide");
        await t.scrollTo(slide("Slide the spacers and wheels on"));
        await t.wait(1400);
        await t.scrollTo(slide("Fit the pulley on the top roller"));
        await t.caption("Picture, title, what to do, parts");
        await t.wait(1600);
        // The next slide's picture peeks in under the live one: tap its visible part.
        const four = slide("Mount the motor on the side plate");
        const pic = await t.page.locator(`${four} button[aria-label="Show this step in 3D"]`).first().boundingBox();
        await t.click({ x: pic!.x + pic!.width / 2, y: (pic!.y + Math.min(pic!.y + pic!.height, 844 - 70)) / 2 }, "Tap a picture: live 3D");
        await t.waitFor(`${four} canvas`);
        await t.scrollTo(four);
        await t.wait(1000);
        const box = await t.page.locator(`${four} canvas`).boundingBox();
        const mid = { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
        await t.drag({ x: mid.x - 30, y: mid.y + 60 }, { dx: 45, dy: 0 }, { ms: 900, caption: "Drag to turn it" });
        await t.wait(800);
        await t.click(mid, "Tap a part: its window");
        await t.waitFor("dialog[open]");
        await t.wait(2000);
        await t.press("Escape", "Close it");
        await t.wait(1000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-guide/4",
    viewport: "phone",
    shot: "Phone. Opened system: tap Branches, tap another sub-assembly; then scroll down and tap ↓ Back to step N; tap the robot's name in the path to go back to the overview.",
    start: SYSTEM_DT,
    warm: [PAGE],
    captionAt: "top",
    prepare: async ({ page }) => demoModel(page),
    run: async (t) => {
      try {
        await t.waitFor('main h1:text-is("Drivetrain")');
        await t.click('main div.sticky button:text-is("Branches")', "Tap Branches");
        await t.waitFor("dialog[open]");
        await t.wait(1200);
        await t.click('dialog[open] button:has(span:text-is("Swerve module"))', "Tap a sub-assembly");
        await t.waitFor('main h1:text-is("Swerve module")');
        await t.waitFor(`${TOP} canvas`);
        await t.wait(1200);
        await t.click('main button[aria-expanded]:has-text("Finished")', "Steps already done: Finished");
        await t.wait(800);
        await t.scrollBy(420);
        await t.wait(600);
        const back = 'main button:has-text("Back to step")';
        await t.waitFor(back);
        await t.click(back, "↓ Back to step 3: the first still to do");
        await t.wait(1600);
        await t.click('main div.sticky nav button:text-is("Demo Bot")', "The robot's name: back to the overview");
        await t.waitFor('main h1:text-is("Assembly")');
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
