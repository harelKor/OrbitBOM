import type { Page } from "playwright-core";
import { clips } from "../api";

// The robot these clips make. The demo seed deletes it again (seed.ts wipe), so every run starts
// without it; clips 3 and 4 make what they need when run on their own (--only).
const NAME = "Demo Bot 2";
const ROBOT_CARD = `aside div.relative:has(> a[title]:has-text("${NAME}"))`;
const ROBOT_LINK = `aside a[title]:has-text("${NAME}")`;
const TILE = 'aside div.relative:has(> a[title="Drivetrain"])';

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}

// Demo Bot 2 exists and is the picked robot (its dashboard open); with `system`, it has a Drivetrain.
async function ensureRobot(page: Page, system: boolean) {
  await robotsPanel(page, true);
  if (!(await page.locator(ROBOT_LINK).count())) {
    await page.goto(new URL("/robots/new", page.url()).href);
    await page.locator("input#name").fill(NAME);
    await page.locator('button:has-text("Create robot")').click();
    await page.locator(ROBOT_LINK).first().waitFor();
  }
  // Its dashboard: the robot is picked, its systems listed under it.
  const href = await page.locator(ROBOT_LINK).first().getAttribute("href");
  await page.goto(new URL(href!, page.url()).href);
  await page.locator('aside button:has-text("+ Add system")').first().waitFor();
  if (system && !(await page.locator(TILE).count())) {
    await page.locator('aside button:has-text("+ Add system")').click();
    await page.locator("input#sys-name").fill("Drivetrain");
    await page.locator('dialog[open] button:has-text("Create system")').click();
    await page.locator(TILE).waitFor();
  }
}

export default clips([
  {
    id: "new-robot/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "pc",
    shot: "PC, admin in Edit mode. Robots panel open on the right: click + New robot at its top; the New robot page opens.",
    start: "/",
    warm: ["/robots/new"],
    prepare: async ({ page }) => robotsPanel(page, true),
    run: async (t) => {
      await t.zoom('aside a[href="/robots/new"]', { scale: 1.5 });
      await t.click('aside a[href="/robots/new"]', "Edit mode: + New robot");
      await t.unzoom();
      await t.waitFor("input#name");
      await t.caption("The New robot page");
      await t.wait(2200);
    },
  },
  {
    id: "new-robot/2",
    viewport: "pc",
    shot: 'PC. New robot page: type "Demo Bot 2" in Robot name, leave the year, leave Main assembly URL empty, click Create robot; the robot appears in the Robots panel.',
    start: "/robots/new",
    prepare: async ({ page }) => robotsPanel(page, true),
    run: async (t) => {
      await t.type("input#name", NAME, "Robot name");
      await t.hover("input#year", "The year is filled in");
      await t.wait(1200);
      await t.hover("input#mainAssemblyUrl", "The Onshape link can wait");
      await t.wait(1200);
      await t.click('main button:has-text("Create robot")', "Create robot");
      await t.waitFor(ROBOT_LINK);
      await t.caption("It's in the Robots panel");
      await t.zoom(ROBOT_LINK, { scale: 1.5 });
      await t.wait(2500);
    },
  },
  {
    id: "new-robot/3",
    viewport: "pc",
    shot: 'PC. Robots panel with the new robot picked: click + Add system, type "Drivetrain", click Create system; the system tile appears under the robot.',
    start: "/",
    prepare: async ({ page }) => ensureRobot(page, false),
    run: async (t) => {
      await t.click('aside button:has-text("+ Add system")', "+ Add system, beside its systems");
      await t.waitFor("input#sys-name");
      await t.type("input#sys-name", "Drivetrain", "System name");
      await t.click('dialog[open] button:has-text("Create system")', "Create system");
      await t.waitFor(TILE);
      await t.caption("Its tile shows under the robot");
      await t.zoom(TILE, { scale: 1.5 });
      await t.wait(2500);
    },
  },
  {
    id: "new-robot/4",
    viewport: "pc",
    shot: "PC, Edit mode. Click the gear on a robot card to show Robot settings, close; click the gear on a system tile to show System settings, tick Follow Onshape versions, Save.",
    start: "/",
    prepare: async ({ page }) => ensureRobot(page, true),
    run: async (t) => {
      // The Robots panel and the settings that open beside it.
      await t.zoom({ x: 1050, y: 300 }, { scale: 1.4 });
      await t.click(`${ROBOT_CARD} button[aria-haspopup="dialog"]`, "The gear on a robot card");
      await t.waitFor('div[role="dialog"] button:has-text("Save")');
      await t.caption("Robot settings");
      await t.wait(2500);
      await t.press("Escape", "Close it");
      await t.click(`${TILE} button[aria-haspopup="dialog"]`, "The gear on a system tile");
      await t.waitFor('div[role="dialog"] :text("Follow Onshape versions")');
      await t.caption("System settings");
      await t.wait(1500);
      await t.click('div[role="dialog"] button[role="checkbox"]:has-text("Follow Onshape versions")', "Follow Onshape versions");
      await t.click('div[role="dialog"] button:text-is("Save")', "Save");
      await t.waitFor('div[role="dialog"] :text("Saved.")');
      await t.wait(2000);
    },
  },
]);
