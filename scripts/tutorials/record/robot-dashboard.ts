import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const DASH_ACTIONS = 'main h2 button:has-text("Recent actions")';
const SEARCH = 'input[placeholder="Search parts, inventory, pages, help"]';

// The right column (Robots panel) open or closed: each browser remembers it, so a clip sets it.
async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}

export default clips([
  {
    id: "robot-dashboard/1",
    viewport: "pc",
    shot: "PC. Any page with the Robots panel open on the right: click Demo Bot (it highlights, its systems list under it), click it again so its dashboard opens.",
    start: "/inventory",
    warm: [dash],
    // No robot picked yet in this browser: the panel starts on the newest robot.
    prepare: async ({ page }) => {
      await robotsPanel(page, true);
      await page.context().clearCookies({ name: "orbit-robot" });
      await page.reload({ waitUntil: "load" });
    },
    run: async (t) => {
      const card = 'aside a[title]:has-text("Demo Bot")';
      await t.click(card, "Tap Demo Bot in the Robots panel");
      await t.waitFor('aside :text("Demo Bot systems")');
      await t.caption("Picked: its systems show under it");
      await t.zoom('aside :text("Demo Bot systems")', { scale: 1.3 });
      await t.wait(1800);
      await t.unzoom();
      await t.click(card, "Tap it again: its dashboard");
      await t.waitFor('main a:has-text("Shop Fab")');
      await t.wait(2200);
    },
  },
  {
    id: "robot-dashboard/2",
    viewport: "pc",
    shot: "PC. Dashboard top: hover the Shop Fab box (point at its 'You have 2' tag), then the 3D Printing and Factory Fab boxes; click Shop Fab so it opens filtered to My batches.",
    start: dash,
    warm: [`/robots/${R}/fab?mine=1`],
    run: async (t) => {
      const fab = `main a[href^="/robots/${R}/fab"]`;
      await t.hover(fab, "Shop Fab: parts on the team's machines");
      await t.wait(1200);
      await t.hover(`${fab} >> text=You have 2`, "You have 2: batches of yours to make");
      await t.zoom(`${fab} >> text=You have 2`, { scale: 1.6 });
      await t.wait(1800);
      await t.unzoom();
      await t.hover(`main a[href="/robots/${R}/printing"]`, "3D Printing: parts for the printers");
      await t.wait(1500);
      await t.hover(`main a[href="/robots/${R}/factory"]`, "Factory Fab: parts for partner factories");
      await t.wait(1500);
      await t.click(fab, "Tap Shop Fab: only your batches");
      await t.waitFor('main :text("Ready to Fab")');
      await t.wait(2500);
    },
  },
  {
    id: "robot-dashboard/3",
    viewport: "pc",
    shot: "PC. Dashboard: point at the completion ring and the status list, hover one By process bar, then click the Ready for QA box so its window opens; close it.",
    start: dash,
    // With both side columns open the Status box is left out: close the Robots panel.
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      const open = '[aria-label="Open the status box"]';
      if (await t.page.locator(open).count()) await t.click(open, "Open the Status box");
      const ring = 'main :text("By process")';
      await t.waitFor(ring);
      // The Status box: the ring, the list and By process.
      await t.zoom({ x: 420, y: 440 }, { scale: 1.5 });
      await t.hover("main svg circle >> nth=0", "The percent of parts done");
      await t.wait(1600);
      await t.hover('main li:has-text("Released") >> nth=0', "How many parts in each status");
      await t.wait(1600);
      await t.hover('main a[href*="/fab?machine=laser"]', "By process: each machine's progress");
      await t.wait(1800);
      await t.unzoom();
      await t.click('main button:has-text("Ready for QA")', "Ready for QA: parts for the CAD Team to check");
      await t.waitFor('dialog[open] :text("Ready for QA")');
      await t.wait(2200);
      await t.press("Escape", "Close it");
      await t.wait(800);
    },
  },
  {
    id: "robot-dashboard/4",
    viewport: "pc",
    shot: "PC. Dashboard 3D view: drag to turn, scroll to zoom, click a part, right-click it to show Open part / Open system, Esc; click beside the model so it opens large; switch Part colours from Status to CAD and back; Esc.",
    start: dash,
    captionAt: "top",
    // The 3D is the sandbox robot standing in (demoModel.ts: no Onshape or R2 locally), its parts
    // renamed to the demo robot's. Part colours start on Status, as the shot has it.
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await page.evaluate(() => localStorage.setItem("orbit-bom-3d-view", "status"));
      await demoModel(page);
    },
    run: async (t) => {
      try {
        await t.waitFor("#viewer canvas");
        await t.caption("Every part in its status colour");
        await t.wait(1300);
        // Turned there and back about a point on the bellypan, so the robot ends where it was.
        await t.drag({ x: 790, y: 520 }, { dx: 140, dy: 25 }, { button: "right", ms: 1500, caption: "Drag (right button): turn the robot" });
        await t.drag({ x: 790, y: 520 }, { dx: -140, dy: -25 }, { button: "right", ms: 1300 });
        await t.wheel({ x: 790, y: 525 }, -500, { stepMs: 70, caption: "Scroll: zoom" });
        await t.wait(900);
        // The Bellypan (Released), between the elevator's upright and the Intake.
        const PART = { x: 825, y: 515 };
        await t.hover(PART, "Point at a part: its name");
        await t.wait(800);
        await t.click(PART, "Click it to pick it");
        await t.wait(1000);
        await t.rightClick(PART, "Right-click: Open part, Open system");
        await t.waitFor('[role="menu"]');
        await t.zoom('[role="menu"]', { scale: 1.4 });
        await t.wait(2000);
        await t.unzoom();
        await t.press("Escape", "Esc closes the menu, then drops the pick");
        await t.wait(600);
        await t.press("Escape");
        await t.wait(700);
        await t.click({ x: 560, y: 330 }, "Click beside the model: it opens large");
        await t.waitFor('button[aria-label="Back to the dashboard"]');
        await t.wait(1000);
        await t.click('#viewer [role="radio"]:text-is("CAD")', "Part colours: CAD, as Onshape draws it");
        await t.wait(1600);
        await t.click('#viewer [role="radio"]:text-is("Status")', "Status: see-through, in status colours");
        await t.wait(1600);
        await t.press("Escape", "Esc: back to the dashboard");
        await t.wait(1000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "robot-dashboard/5",
    viewport: "pc",
    shot: "PC. Scroll down the dashboard: point at the Inventory box, the Recent actions boxes, then type 'bearing' in the top bar search so All parts filters; clear it.",
    start: dash,
    captionAt: "top",
    prepare: async ({ page }) => {
      const b = page.locator(DASH_ACTIONS).first();
      if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
    },
    run: async (t) => {
      const inventory = `main a[href="/robots/${R}/inventory"]`;
      await t.scrollTo(inventory);
      await t.hover(inventory, "Inventory: items short for this robot");
      await t.zoom(inventory, { scale: 1.4 });
      await t.wait(1800);
      await t.unzoom();
      await t.hover('main section:has(h2 button:has-text("Recent actions")) li >> nth=0', "Recent actions: the team's latest changes");
      await t.wait(2000);
      await t.scrollTo('main h2:text-is("All parts")');
      await t.caption("All parts: every part, by system");
      await t.wait(1200);
      await t.type(SEARCH, "bearing", "Type in the top bar search");
      await t.wait(800);
      await t.press("Escape");
      await t.scrollTo('main h2:text-is("All parts")');
      await t.caption("Only the bearings are left");
      await t.wait(2200);
      await t.click('[aria-label="Clear search"]', "Clear it: every part again");
      await t.wait(1500);
    },
  },
]);
