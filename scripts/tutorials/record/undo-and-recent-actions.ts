import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const dash = `/robots/${R}`;
const drivetrain = `/robots/${R}/systems/${DEMO_IDS.system("drivetrain")}`;
const intake = `/robots/${R}/systems/${DEMO_IDS.system("intake")}`;
// Intake Side Plate: quantity 2, none made yet, so 3 doesn't move its status.
const rail = `#part-${demoId("part:intake:1690-26-201-01")}`;
const qty = `${rail} button[aria-haspopup="dialog"] >> nth=0`;
const QTY_INPUT = 'div[role="dialog"] input[type="number"]';
const TOAST = (text: string) => `div[role="status"]:has-text("${text}")`;
const DASH_ACTIONS = 'main h2 button:has-text("Recent actions")';

// Opens the dashboard's Recent actions when this browser remembers it folded.
async function unfold(page: Page) {
  const b = page.locator(DASH_ACTIONS).first();
  await b.scrollIntoViewIfNeeded();
  if ((await b.getAttribute("aria-expanded")) !== "true") await b.click();
}

// Ordered so the clips that change parts come after the ones that read Recent actions.
export default clips([
  {
    id: "undo-and-recent-actions/4",
    viewport: "pc",
    shot: "PC. On a system page, click the Recent actions title, pick In system; the list changes. Then open Inventory and unfold its Recent actions.",
    start: drivetrain,
    warm: ["/inventory"],
    prepare: async ({ page }) => {
      const show = page.locator('main [aria-label="Show recent actions"]');
      if (await show.count()) await show.first().click();
    },
    run: async (t) => {
      await t.click('main h2 button[aria-haspopup="dialog"]:has-text("Recent actions")', "Tap the Recent actions title");
      await t.click('div[role="dialog"] button:text-is("In system")', "In system: every change here");
      await t.wait(2200);
      await t.click('aside a[href="/inventory"]', "Inventory has its own");
      await t.waitFor('main button[aria-expanded]:has-text("Recent actions")');
      await t.scrollTo('main button[aria-expanded]:has-text("Recent actions")');
      await t.click('main button[aria-expanded]:has-text("Recent actions")', "Unfold Recent actions");
      await t.wait(800);
      await t.scrollBy(260);
      await t.wait(2000);
    },
  },
  {
    id: "undo-and-recent-actions/3",
    viewport: "pc",
    shot: "PC. On the robot dashboard, click Recent actions to unfold it; point at one box (name, → status, part count, time); click it so the system page opens with that part highlighted; go back and click × on another box.",
    start: dash,
    prepare: async ({ page }) => {
      const b = page.locator(DASH_ACTIONS).first();
      if ((await b.getAttribute("aria-expanded")) === "true") await b.click();
      await b.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 360));
    },
    run: async (t) => {
      await t.click(DASH_ACTIONS, "Recent actions: tap to unfold");
      const box = "main section li";
      await t.waitFor(box);
      await t.scrollTo(box);
      // The second box: a visit to the Intake system's page.
      await t.hover(`${box} >> nth=1`, "Who, what, how many parts, when");
      await t.zoom(`${box} >> nth=1`, { scale: 1.6 });
      await t.wait(2200);
      await t.unzoom();
      await t.click(`${box} >> nth=1 >> a`, "Tap it: the page, at the part");
      await t.waitFor('main h1:has-text("Intake")');
      await t.wait(2200);
      await t.goto(dash);
      await t.offCamera(() => t.page.locator(box).first().scrollIntoViewIfNeeded());
      await t.caption("Back on the dashboard");
      await t.wait(800);
      await t.click(`${box} >> nth=0 >> [aria-label="Clear this action"]`, "× hides a box, for you only");
      await t.wait(1800);
    },
  },
  {
    id: "undo-and-recent-actions/5",
    viewport: "pc",
    reseed: true,
    shot: "PC. As an admin in Edit, on the dashboard's Recent actions, click the round Revert arrow on a box, confirm Revert; the message shows and the arrow turns blue; click it again to re-apply.",
    start: dash,
    prepare: async ({ page }) => {
      await unfold(page);
      await page.locator("main section li").first().evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 300));
    },
    run: async (t) => {
      const revert = 'main section li >> nth=0 >> [aria-label="Revert this action"]';
      await t.zoom("main section li >> nth=0", { scale: 1.5 });
      await t.click(revert, "Admins: the round Revert arrow");
      await t.waitFor('dialog[open] button:text-is("Revert")');
      await t.unzoom();
      await t.click('dialog[open] button:text-is("Revert")', "Revert this change?");
      await t.waitFor('main section li >> nth=0 >> [aria-label="Re-apply this action"]');
      await t.caption("Reverted: the arrow turns blue");
      await t.zoom("main section li >> nth=0", { scale: 1.5 });
      await t.wait(2200);
      await t.click('main section li >> nth=0 >> [aria-label="Re-apply this action"]', "Press it again to re-apply");
      await t.wait(400);
      const again = t.page.locator('dialog[open] button:has-text("Re-apply"), dialog[open] button:text-is("Revert")');
      if (await again.count()) {
        await t.unzoom();
        await t.click(again.first());
      }
      await t.wait(2200);
    },
  },
  {
    id: "undo-and-recent-actions/1",
    viewport: "phone",
    shot: "Phone. On a system page, change a part's quantity from 2 to 3; tap Undo in the top bar; the message “Undone…” shows and the quantity is back to 2.",
    start: intake,
    captionAt: "top",
    run: async (t) => {
      await t.scrollTo(rail);
      await t.click(qty, "Tap the quantity");
      await t.type(QTY_INPUT, "3", "Change 2 to 3", { replace: true });
      await t.press("Enter");
      await t.caption("Quantity 3");
      await t.wait(1400);
      await t.click('[aria-label="Undo"]', "Tap Undo in the top bar");
      await t.waitFor(TOAST("Undid"));
      await t.caption("Undid: the quantity is back to 2");
      await t.scrollTo(rail);
      await t.wait(2200);
    },
  },
  {
    id: "undo-and-recent-actions/2",
    viewport: "pc",
    shot: "PC. Right after an undo: click Redo; the quantity goes back to 3; the message “Redone.” shows.",
    start: intake,
    captionAt: "top",
    // The change and its undo, in this tab (each tab keeps its own Redo).
    prepare: async ({ page }) => {
      await page.locator(rail).scrollIntoViewIfNeeded();
      await page.locator(qty).click();
      await page.locator(QTY_INPUT).fill("3");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(1500);
      await page.click('[aria-label="Undo"]');
      await page.locator(TOAST("Undid")).first().waitFor();
      await page.waitForTimeout(6000); // the toast fades
      await page.locator(rail).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 200));
    },
    run: async (t) => {
      await t.caption("Just undone: quantity 2");
      await t.zoom(rail, { scale: 1.4 });
      await t.wait(1500);
      await t.unzoom();
      await t.click('[aria-label="Redo"]', "Redo puts it back");
      await t.waitFor(TOAST("Redid"));
      await t.caption("Redid: quantity 3 again");
      await t.zoom(rail, { scale: 1.4 });
      await t.wait(2200);
    },
  },
]);
