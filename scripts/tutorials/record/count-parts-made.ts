import type { Page } from "playwright-core";
import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const FAB = `/robots/${R}/fab`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const batchOf = (name: string) => `[data-batch-card]:has-text("${name}")`;
const batch = (name: string) => `main ${batchOf(name)}`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const PANEL = "[data-batch-panel]";
const OPTION = (text: string) => `div[role="dialog"] button:has-text("${text}")`;
const WINCH = card("climber", "1690-26-411-02");
const SKID = card("drivetrain", "1690-26-103-01");
const MOTOR = card("drivetrain", "1690-26-103-02");
const SENSOR = card("drivetrain", "1690-26-103-03");
const HOOD_ARC = card("shooter", "1690-26-331-02");
const TRAY = card("drivetrain", "1690-26-103-04");

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

export default clips([
  {
    id: "count-parts-made/1",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Shop Fab, open a batch, tap + on one part three times (0/4 → 3/4, status turns Cutting), then tap − once (2/4).",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => scrollAt(page, batch("Winch Plate"), 300),
    run: async (t) => {
      await t.click(`${batch("Winch Plate")} [aria-label^="Open the"]`, "Open the batch");
      await t.waitFor(`${PANEL} ${WINCH}`);
      await t.scrollTo(`${PANEL} ${WINCH}`);
      await t.caption("Winch Plate: 0 of 4 made");
      await t.wait(1200);
      const plus = `${PANEL} ${WINCH} [aria-label="One more made"]`;
      await t.click(plus, "Tap + for each piece");
      await t.wait(600);
      await t.click(plus);
      await t.wait(600);
      await t.click(plus);
      await t.waitFor(`${PANEL} ${WINCH} :text("3/4")`);
      await t.scrollTo(`${PANEL} ${WINCH}`);
      await t.caption("3/4, and it's Cutting now");
      await t.wait(1800);
      await t.click(`${PANEL} ${WINCH} [aria-label="One less made"]`, "One too many? − takes it back");
      await t.waitFor(`${PANEL} ${WINCH} :text("2/4")`);
      await t.wait(1800);
    },
  },
  {
    id: "count-parts-made/2",
    viewport: "phone",
    shot: "Phone. A part at 3/4: tap +, the card asks Move to QA?, tap Yes; the part turns Ready for QA and the batch moves to Finished.",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => {
      await scrollAt(page, batch("Skid Plate"), 300);
      await page.locator(`${batch("Skid Plate")} [aria-label^="Open the"]`).click();
      await page.locator(`${PANEL} ${SKID}`).waitFor();
      await scrollAt(page, `${PANEL} ${SKID}`, 220);
    },
    run: async (t) => {
      await t.caption("Skid Plate: 3 of 4 cut");
      await t.wait(1400);
      await t.click(`${PANEL} ${SKID} [aria-label="One more made"]`, "Tap + for the last one");
      await t.waitFor(`${PANEL} ${SKID} [role="dialog"][aria-label="Move to QA?"]`);
      await t.caption("Move to QA?");
      await t.wait(1400);
      await t.click(`${PANEL} ${SKID} [role="dialog"] button:text-is("Yes")`, "Yes");
      await t.waitFor(`${section("Finished")} ${batchOf("Skid Plate")}`);
      await t.scrollTo(`${section("Finished")} ${batchOf("Skid Plate")}`);
      await t.caption("Ready for QA: the batch is Finished");
      await t.wait(2400);
    },
  },
  {
    id: "count-parts-made/3",
    viewport: "pc",
    shot: "PC. Inside an open batch set one part to Post Processing; scroll up to To Post Process, tap + twice, then tap the check on another part (it's struck through).",
    start: FAB,
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, `${section("In process")} ${batchOf("Motor Plate")}`, 260);
      await page.locator(`${section("In process")} ${batchOf("Motor Plate")} [aria-label^="Open the"]`).click();
      await page.locator(`${PANEL} ${MOTOR}`).waitFor();
    },
    run: async (t) => {
      const motor = `${section("In process")} ${PANEL} ${MOTOR}`;
      await t.scrollTo(motor);
      await t.click(`${motor} button[aria-haspopup="dialog"]:has-text("Cutting")`, "Tap the part's status");
      await t.click(OPTION("Post Processing"), "Post Processing");
      await t.wait(1200);
      await t.caption("It shows at the top too");
      await t.scrollTo(section("To Post Process"));
      await t.click(`${section("To Post Process")} ${batchOf("Motor Plate")} [aria-label^="Open the"]`, "To Post Process: open the batch");
      const post = `${section("To Post Process")} ${MOTOR}`;
      await t.waitFor(post);
      await t.click(`${post} [aria-label="One more post-processed"]`, "Tap + for each one finished");
      await t.wait(600);
      await t.click(`${post} [aria-label="One more post-processed"]`);
      await t.waitFor(`${post} :text("2/4")`);
      await t.wait(1200);
      const arc = `${section("To Post Process")} ${TRAY}`;
      await t.click(`${arc} [aria-label^="Checked: move"]`, "All done at once? Tap its check");
      await t.waitFor(`${arc} [aria-label^="Undo: put"]`);
      await t.zoom(arc, { scale: 1.3 });
      await t.caption("Struck through: Ready for QA");
      await t.wait(2200);
    },
  },
  {
    id: "count-parts-made/4",
    reseed: true,
    viewport: "phone",
    shot: "Phone. Robot dashboard: tap the Post Process box, tap + on a part in the window, then tap To Fab.",
    start: `/robots/${R}`,
    warm: [FAB],
    run: async (t) => {
      await t.scrollTo('main button:has-text("Post Process")');
      await t.click('main button:has-text("Post Process")', "Tap the Post Process box");
      await t.waitFor(`dialog[open] ${HOOD_ARC}`);
      await t.wait(900);
      await t.click(`dialog[open] ${HOOD_ARC} [aria-label="One more post-processed"]`, "Tap + for each one finished");
      await t.waitFor(`dialog[open] ${HOOD_ARC} :text("1/2")`);
      await t.wait(1400);
      await t.click('dialog[open] a:has-text("To Fab")', "To Fab: on to Shop Fab");
      await t.waitFor('main h1:has-text("Shop Fab")');
      await t.wait(1800);
    },
  },
  {
    id: "count-parts-made/5",
    viewport: "pc",
    shot: "PC. Open a batch, tap one part's status pill, pick Post Processing; then drag another finished part back to In process and show the Clear the pieces counted? question, press Cancel.",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, `${section("In process")} ${batchOf("Motor Plate")}`, 260);
    },
    run: async (t) => {
      const box = `${section("In process")} ${batchOf("Motor Plate")}`;
      await t.click(`${box} [aria-label^="Open the"]`, "Open the batch");
      const motor = `${section("In process")} ${PANEL} ${MOTOR}`;
      await t.waitFor(motor);
      await t.scrollTo(motor);
      await t.click(`${motor} button[aria-haspopup="dialog"]:has-text("Cutting")`, "Tap a part's status");
      await t.click(OPTION("Post Processing"), "Pick another: Post Processing");
      await t.wait(1400);
      const sensor = `${section("In process")} ${PANEL} ${SENSOR}`;
      const head = `${section("In process")} > button`;
      await t.scrollTo(sensor);
      await t.drag(sensor, head, { ms: 1400, caption: "Drag a finished part back to In process" });
      await t.waitFor('dialog[open]:has-text("Clear the pieces counted?")');
      await t.zoom("dialog[open]", { scale: 1.4 });
      await t.caption("Its count would go back to 0");
      await t.wait(2200);
      await t.click('dialog[open] button:text-is("Cancel")', "Cancel: keep it");
      await t.unzoom();
      await t.wait(1200);
    },
  },
]);
