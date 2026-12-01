import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const review = `/robots/${R}/review`;
const system = (key: "intake" | "elevator") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const box = (name: string) => `main details[aria-label="${name}"]`;
const reviewCard = (name: string) => `main [role="button"][aria-label="Open ${name}"]`;
const WINDOW = "dialog[open]";

async function unfold(page: Page, name: string) {
  const d = page.locator(box(name));
  if (!(await d.evaluate((el) => (el as HTMLDetailsElement).open))) await d.locator("summary").click();
}

export default clips([
  {
    id: "ai-review/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Left panel: click AI review; point at the count line, fold and unfold one system box, point at a run's title (Suggest setup, Claude).",
    start: system("intake"),
    warm: [review],
    run: async (t) => {
      await t.click(`aside a[href="${review}"]`, "AI review, in the left panel");
      await t.waitFor(box("Elevator"));
      const count = 'main div.mr-auto:has-text("for their designer")';
      await t.hover(count, "How many parts wait for their designer");
      await t.zoom(count, { scale: 1.5 });
      await t.wait(1800);
      await t.unzoom();
      await t.click(`${box("Elevator")} summary h2`, "A box per system: tap to unfold");
      await t.wait(1000);
      await t.hover(`${box("Elevator")} button[aria-expanded] span:text-is("Suggest setup")`, "Inside, one group per run: Suggest setup");
      await t.wait(1800);
      await t.click(`${box("Elevator")} summary h2`, "Tap again to fold it");
      await t.wait(800);
      await t.click(`${box("Climber")} summary h2`);
      await t.hover(`${box("Climber")} button[aria-expanded] span:text-is("Claude Opus 5.5")`, "A member's Claude, by name");
      await t.wait(2200);
    },
  },
  {
    id: "ai-review/2",
    viewport: "pc",
    shot: "PC. AI review: hover one card's old → new rows and its reason line, then click the card so the part window opens with the change; close it.",
    start: review,
    prepare: async ({ page }) => {
      await unfold(page, "Elevator");
      await page.locator(reviewCard("Carriage Plate")).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
    },
    run: async (t) => {
      const c = reviewCard("Carriage Plate");
      await t.zoom(c, { scale: 1.5 });
      await t.hover(`${c} ul`, "What it changed: old → new");
      await t.wait(2000);
      await t.hover(`${c} p.line-clamp-2`, "Why, in grey");
      await t.wait(1800);
      await t.unzoom();
      await t.click(`${c} >> text=No thumbnail yet`, "Tap the card: the part window");
      // Its properties (locally the 3D part on the left can't load: no R2).
      await t.zoom({ x: 960, y: 400 }, { scale: 1.6, ms: 400 });
      await t.waitFor(`${WINDOW} button:text-is("Approve")`);
      await t.caption("The change, row by row");
      await t.wait(2500);
      await t.press("Escape", "Close it");
      await t.unzoom();
      await t.wait(1000);
    },
  },
  {
    id: "ai-review/3",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. AI review: click Approve on one card (it disappears), Reject on another; in a run pick 'Laser' in the machine filter, click Approve shown N.",
    start: review,
    captionAt: "top",
    prepare: async ({ page }) => {
      await unfold(page, "Elevator");
      await page.locator(box("Elevator")).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70));
    },
    run: async (t) => {
      await t.click(`${reviewCard("Cable Guide")} button:text-is("Approve")`, "Approve keeps the change");
      await t.page.locator(reviewCard("Cable Guide")).waitFor({ state: "detached" });
      await t.wait(1000);
      await t.click(`${reviewCard("Carriage Spacer Plate")} button:text-is("Reject")`, "Reject puts the old values back");
      await t.page.locator(reviewCard("Carriage Spacer Plate")).waitFor({ state: "detached" });
      await t.wait(1000);
      await t.select(`${box("Elevator")} select[aria-label="Machine"]`, "laser", "Filter the run: Laser");
      await t.wait(1200);
      const shown = `${box("Elevator")} button.btn-primary:has-text("Approve shown")`;
      await t.zoom(shown, { scale: 1.5 });
      await t.wait(1200);
      await t.click(shown, "Approve shown: just these");
      await t.unzoom();
      await t.wait(2000);
    },
  },
  {
    id: "ai-review/4",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. AI review: click Suggest setup, pick Intake; the notice says how many parts got suggestions and a new run appears. Then on the Intake system page click Suggest, Select undefined, Suggest setup for N parts.",
    start: review,
    warm: [system("intake")],
    run: async (t) => {
      await t.click('main button[aria-haspopup="dialog"]:has-text("Suggest setup")', "Press Suggest setup");
      await t.click('div[role="dialog"] li button:has-text("Intake")', "Pick a system: Intake");
      await t.waitFor('main div[role="status"]', { timeout: 60_000 });
      await t.caption("It says how many parts got a suggestion");
      await t.zoom('main div[role="status"]', { scale: 1.4 });
      await t.wait(2500);
      await t.unzoom();
      await t.click(`${box("Intake")} summary h2`, "A new run, in Intake");
      await t.wait(2200);
      await t.goto(system("intake"));
      await t.caption("Or from the system page");
      await t.click('main button:has-text("Suggest")', "Press Suggest");
      await t.click('div.fixed button:text-is("Select undefined")', "Select undefined");
      await t.wait(1000);
      await t.click('div.fixed button.btn-primary:has-text("Suggest setup for")', "Suggest setup for these parts");
      await t.waitFor('div.fixed button.btn-primary:has-text("Suggest setup for 0")', { timeout: 60_000 }).catch(() => {});
      await t.wait(2500);
    },
  },
  {
    id: "ai-review/5",
    // ai-review/3 approves this run's laser parts.
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. System page: click the To review chip (list narrows), open one card's part window showing old → new rows, click Approve.",
    start: system("elevator"),
    run: async (t) => {
      await t.click('main button:has-text("To review")', "Tap the To review chip");
      await t.wait(1600);
      const plate = `#part-${demoId("part:elevator:1690-26-501-01")}`;
      await t.click(`${plate} >> text=No thumbnail yet`, "Open one");
      await t.zoom({ x: 960, y: 400 }, { scale: 1.6, ms: 400 });
      await t.waitFor(`${WINDOW} button:text-is("Approve")`);
      await t.caption("Old → new, waiting for you");
      await t.wait(2500);
      await t.click(`${WINDOW} button:text-is("Approve")`, "Approve");
      await t.wait(2200);
    },
  },
]);
