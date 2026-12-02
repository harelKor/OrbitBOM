import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

// Ticking steps on the Demo Bot's Assembly page (3D: demoModel.ts stand-in). The seed's Intake
// Rollers sub-assembly has five steps nobody ticked (0/5); the Drivetrain's Swerve module has two
// of its three ticked, so ticking the third finishes it.
const R = DEMO_IDS.robot;
const PAGE = `/robots/${R}/assembly`;
const DT = DEMO_IDS.system("drivetrain");
const IN = DEMO_IDS.system("intake");
const ROLLERS = `${PAGE}?at=${IN}:22`;
const SWERVE = `${PAGE}?at=${DT}:11`;
const col = (name: string) => `main div.snap-start:has(> button span:text-is("${name}"))`;
const slide = (title: string) => `main article:has(h2:text-is("${title}"))`;
const done = (title: string) => `${slide(title)} button[role="checkbox"][aria-label="Done"]`;
const COUNT = "main header:has(> h1)";

export default clips([
  {
    id: "assembly-tick/1",
    reseed: true,
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. Assembly page: tap a sub-assembly step in the Intake column; its slides open with '0/5' at the top.",
    start: PAGE,
    warm: [ROLLERS],
    prepare: async ({ page }) => {
      await demoModel(page);
      // The Intake column sits off to the right: bring it in before the recording starts.
      await page.locator(col("Intake")).first().evaluate((el) => el.scrollIntoView({ block: "center", inline: "start" }));
      await page.waitForTimeout(500);
    },
    run: async (t) => {
      try {
        const step = `${col("Intake")} button:has(span:text-is("Build the rollers"))`;
        await t.zoom(col("Intake"), { scale: 1.4 });
        await t.caption("The Intake's steps");
        await t.wait(1400);
        await t.unzoom();
        await t.click(step, "Tap the sub-assembly you're building");
        await t.waitFor('main h1:text-is("Rollers")');
        await t.waitFor("main section.relative canvas");
        await t.wait(600);
        await t.zoom(COUNT, { scale: 1.5 });
        await t.caption("Its steps as slides: 0/5 done");
        await t.wait(2200);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-tick/2",
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. On the first slide tap Done; the name and time show beside it and the count goes to 1/5. Tap Done again to untick, then tick it again.",
    start: ROLLERS,
    prepare: async ({ page }) => {
      await demoModel(page);
      await page.locator(slide("Cut the roller shafts to length")).first().evaluate((el) => el.scrollIntoView({ block: "start" }));
      await page.evaluate(() => window.scrollBy(0, -150));
      await page.waitForTimeout(500);
    },
    run: async (t) => {
      try {
        const box = done("Cut the roller shafts to length");
        await t.zoom(`${slide("Cut the roller shafts to length")} > header`, { scale: 1.5 });
        await t.click(box, "Finished the step? Tap Done");
        await t.waitFor(`${slide("Cut the roller shafts to length")} header span.text-subtle:has-text("Demo Build")`);
        await t.caption("Your name and the time");
        await t.wait(1800);
        await t.unzoom();
        await t.page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
        await t.wait(700);
        await t.zoom(COUNT, { scale: 1.5 });
        await t.caption("The count goes up: 1/5");
        await t.wait(1800);
        await t.unzoom();
        await t.click(box, "Ticked by mistake? Tap Done again");
        await t.wait(1400);
        await t.click(box, "Tick it again");
        await t.wait(1800);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "assembly-tick/3",
    viewport: "phone",
    shot: "Phone. Tick the last step of a sub-assembly; go back to the overview with the path at the top; the sub-assembly step in the system column shows ✓.",
    start: SWERVE,
    warm: [PAGE],
    prepare: async ({ page }) => {
      await demoModel(page);
      await page.locator(slide("Fit the wheel hub and wheel")).first().evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(500);
    },
    run: async (t) => {
      try {
        const box = done("Fit the wheel hub and wheel");
        await t.caption("The last step of the Swerve module");
        await t.wait(1200);
        await t.click(box, "Tick it Done");
        await t.wait(1600);
        await t.click('main div.sticky nav button:text-is("Demo Bot")', "The path at the top: back to the overview");
        await t.waitFor('main h1:text-is("Assembly")');
        const step = `${col("Drivetrain")} button:has(span:text-is("Mount the four swerve modules"))`;
        await t.scrollTo(step);
        await t.page.locator(col("Drivetrain")).first().evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" }));
        await t.wait(800);
        await t.zoom(col("Drivetrain"), { scale: 1.5 });
        await t.caption("The sub-assembly step shows ✓");
        await t.wait(2400);
      } finally {
        await endDemoModel();
      }
    },
  },
]);
