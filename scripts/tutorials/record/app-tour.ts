import type { Page } from "playwright-core";
import { clips, DEMO_IDS, type Tape } from "../api";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const system = (key: "drivetrain" | "intake") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;

// Whether the docked robots column is on screen (a PC remembers it folded or open).
const robotsOpen = (page: Page) => page.evaluate(() => [...document.querySelectorAll("aside")].some((a) => a.textContent?.includes("Demo Bot systems") && a.getBoundingClientRect().left < window.innerWidth - 10 && a.offsetWidth > 0));

// A range slider's thumb at a value, as a screen point (the thumb's travel is the track less its width).
async function thumb(t: Tape, selector: string, value: number) {
  const el = t.page.locator(selector).first();
  const box = (await el.boundingBox())!;
  const { min, max } = await el.evaluate((e) => ({ min: Number((e as HTMLInputElement).min), max: Number((e as HTMLInputElement).max) }));
  const pad = 8;
  return { x: box.x + pad + ((value - min) / (max - min)) * (box.width - 2 * pad), y: box.y + box.height / 2 };
}
const valueOf = (t: Tape, selector: string) => t.page.locator(selector).first().evaluate((e) => Number((e as HTMLInputElement).value));
async function slide(t: Tape, selector: string, to: number, caption?: string) {
  const from = await thumb(t, selector, await valueOf(t, selector));
  await t.drag(from, await thumb(t, selector, to), { caption, ms: 900 });
}

const SIZE = 'aside label:has-text("Card size") input[type="range"]';
const TEXT = 'aside label:has-text("Card text") input[type="range"]';
const SHADE = '[aria-label="Light to dark"]';
const HUE = '[aria-label="Site colour"]';

export default clips([
  {
    id: "app-tour/1",
    viewport: "phone",
    // The orange badge counts comments waiting on you: a mentor sees the ones to approve.
    as: "mentor",
    shot: "Phone. Home page with the four tiles; tap nothing, slowly scroll the eye over BOM, Inventory, Orders, CAD (zoom on the CAD tile's orange badge), then tap BOM so the robot dashboard opens.",
    start: "/",
    warm: [dash],
    run: async (t) => {
      await t.caption("Home: four big tiles");
      await t.wait(1000);
      await t.hover(`main a[href="${dash}"] span.display`, "BOM: the robot you're working on");
      await t.wait(1200);
      await t.hover('main a[href="/inventory"] span.display', "Inventory: the shop's shelves");
      await t.wait(1200);
      await t.hover('main a[href="/cots"] span.display', "Orders: parts to buy");
      await t.wait(1200);
      await t.hover(`main a[href="${dash}/cad-review"] span.display`, "CAD: the robot in 3D, with comments");
      await t.wait(1000);
      await t.caption("Orange: comments waiting for you");
      await t.zoom('main [aria-label$="waiting on you"]', { scale: 1.6 });
      await t.wait(1800);
      await t.unzoom();
      await t.click(`main a[href="${dash}"]`, "Tap BOM");
      await t.waitFor('main :text("Shop Fab")');
      await t.caption("The robot dashboard");
      await t.wait(1500);
    },
  },
  {
    id: "app-tour/2",
    viewport: "phone",
    shot: "Phone. Tap ☰ (top left); the pages panel slides in. Tap the arrow beside Shop Fab to show the machines, then the arrow beside Inventory; scroll to the bottom to show Tutorials, Members, Profile. Tap outside the panel to close it.",
    start: "/",
    run: async (t) => {
      await t.click('[aria-label="Pages"]', "Tap ☰ for the pages");
      await t.wait(1200);
      await t.click('[aria-label="Show processes"]', "The arrow shows Shop Fab's machines");
      await t.wait(1400);
      await t.click('[aria-label="Show inventory categories"]', "And Inventory's categories");
      await t.wait(1400);
      await t.caption("At the bottom: Tutorials, Members, Profile");
      await t.scrollTo('aside a[href="/profile"]');
      await t.zoom('aside a[href="/tutorials"]', { scale: 1.4 });
      await t.wait(1800);
      await t.unzoom();
      await t.click({ x: 368, y: 430 }, "Tap outside to close");
      await t.wait(900);
    },
  },
  {
    id: "app-tour/3",
    viewport: "pc",
    shot: "PC. Click the stacked-squares button at the top right; the Robots panel shows. Click Demo Bot's card, then a system tile (Intake) so its BOM page opens.",
    start: "/",
    warm: [dash, system("intake")],
    // The robots column starts folded, so the button shows it.
    prepare: async ({ page }) => {
      if (await robotsOpen(page)) await page.click('[aria-label="Robots and systems"]');
    },
    run: async (t) => {
      await t.click('[aria-label="Robots and systems"]', "The stacked squares: the robots panel");
      await t.wait(1200);
      await t.hover('aside a[aria-pressed]:has-text("Demo Bot")', "Each robot: its year and % done");
      await t.wait(800);
      await t.click('aside a[aria-pressed]:has-text("Demo Bot")', "Tap a robot to work on it");
      await t.waitFor('main :text("Shop Fab")');
      await t.wait(800);
      await t.hover('aside a[title="Intake"]', "Its systems, each with its % done");
      await t.wait(700);
      await t.click('aside a[title="Intake"]', "Tap a system to open its parts");
      await t.waitFor('main h1:has-text("Intake")');
      await t.wait(1500);
    },
  },
  {
    id: "app-tour/4",
    viewport: "pc",
    shot: "PC. On a system page with part cards and the robots panel open: drag Card size bigger then smaller, drag Card text up, drag Grayscale all the way right (dark) and back to the middle, drag Colour to green then press Reset.",
    start: system("drivetrain"),
    prepare: async ({ page }) => {
      if (!(await robotsOpen(page))) await page.click('[aria-label="Robots and systems"]');
      await page.evaluate(() => window.scrollTo(0, 420));
    },
    run: async (t) => {
      await slide(t, SIZE, 1.6, "Card size: bigger…");
      await t.wait(900);
      await slide(t, SIZE, 0.8, "…or smaller");
      await t.wait(900);
      await slide(t, TEXT, 1.4, "Card text: the text in the cards");
      await t.wait(900);
      await slide(t, SHADE, 100, "Grayscale: right is the dark theme");
      await t.wait(1100);
      await slide(t, SHADE, 45, "Any grey in between");
      await t.wait(1100);
      await slide(t, HUE, 125, "Colour: the app's main colour");
      await t.wait(1100);
      await t.click('aside label:has-text("Colour") button:text-is("Reset")', "Reset: back to Orbit blue");
      await t.wait(1200);
      // Put this browser's sliders back for the next clips (the page keeps its look until reloaded).
      await t.page.evaluate(() => {
        localStorage.removeItem("orbit-appearance");
        localStorage.setItem("orbit-shade", "0");
      });
    },
  },
  {
    id: "app-tour/5",
    viewport: "pc",
    as: "build",
    shot: "PC. Point at each top bar control in turn, left to right (☰, search box with its Ctrl K hint, Undo, Redo, ?, the robots button), with a caption naming each. Signed in as a Build Team member, so no mode switch.",
    start: dash,
    run: async (t) => {
      // The bar is thin: zoom on its left half, then its right half.
      await t.zoom({ x: 420, y: 20 }, { scale: 1.6 });
      await t.hover('[aria-label="Pages"]', "☰: the pages panel");
      await t.wait(1000);
      await t.hover('header input[placeholder^="Search parts"]', "Search: parts, items, pages and help");
      await t.wait(900);
      await t.hover('header kbd:text-is("Ctrl K")', "Ctrl K jumps to it");
      await t.wait(1000);
      await t.zoom({ x: 900, y: 20 }, { scale: 1.6 });
      await t.hover('[aria-label="Undo"]', "Undo your last change");
      await t.wait(1000);
      await t.hover('[aria-label="Redo"]', "Redo");
      await t.wait(1000);
      await t.hover('[aria-label="Help for this page"]', "?: help for this page");
      await t.wait(1000);
      await t.hover('[aria-label="Robots and systems"]', "The robots panel");
      await t.wait(1300);
    },
  },
]);
