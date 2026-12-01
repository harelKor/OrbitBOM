import type { Page } from "playwright-core";
import { clips, DEMO_IDS, type Tape } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const FAB = `/robots/${R}/fab`;
const DASH = `/robots/${R}`;
const DRIVETRAIN = `/robots/${R}/systems/${DEMO_IDS.system("drivetrain")}`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const batchOf = (name: string) => `[data-batch-card]:has-text("${name}")`;
const batch = (name: string) => `main ${batchOf(name)}`;
const section = (title: string) => `main section:has(> button h2:text-is("${title}"))`;
const PANEL = "[data-batch-panel]";
const WINDOW = "dialog[open]";
const ROW = (label: string) => `${WINDOW} dt:text-is("${label}") + dd`;
const OPTION = (text: string) => `div[role="dialog"] li button:has-text("${text}")`;
const PROPERTIES = { x: 960, y: 420 };
const ELECTRONICS = card("drivetrain", "1690-26-102-02");
const GEARBOX = card("drivetrain", "1690-26-104-01");
const COVER = card("drivetrain", "1690-26-104-02");
const AXLE = card("drivetrain", "1690-26-121-01");

async function robotsPanel(page: Page, open: boolean) {
  const button = page.locator('[aria-label="Robots and systems"]').first();
  const hidden = (await button.getAttribute("title"))?.startsWith("Show") ?? false;
  if (hidden === open) {
    await button.click();
    await page.waitForTimeout(600);
  }
}
const scrollAt = (page: Page, target: string, top: number) => page.locator(target).first().evaluate((el, y) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - y), top);

// A card's part window, zoomed on its properties (the 3D side needs R2 locally).
async function openWindow(t: Tape, selector: string, caption: string) {
  await t.scrollTo(selector);
  await t.click(`${selector} >> text=/No thumbnail yet/`, caption);
  await t.zoom(PROPERTIES, { scale: 1.5, ms: 400 });
  await t.waitFor(`${WINDOW} :text("Last edited")`);
}

export default clips([
  {
    id: "multi-process-parts/1",
    reseed: true,
    viewport: "pc",
    shot: "PC. Open a laser part's window, scroll to Process 1 (Laser), tap + Add process, pick CNC; a Process 2 row appears. Close it; the card shows Laser → CNC.",
    start: FAB,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await openWindow(t, ELECTRONICS, "Open the part's window");
      await t.scrollTo(ROW("Process 1"));
      await t.caption("Process 1: the laser");
      await t.wait(1200);
      await t.click(`${WINDOW} button:has-text("+ Add process")`, "+ Add process");
      await t.click(OPTION("CNC"), "Pick the next machine: CNC");
      await t.waitFor(ROW("Process 2"));
      await t.caption("A Process 2 row");
      await t.wait(1600);
      await t.unzoom();
      await t.press("Escape", "Close it");
      await t.waitFor(`${ELECTRONICS} :text("CNC")`);
      await t.zoom(ELECTRONICS, { scale: 1.5 });
      await t.caption("The card: Laser → CNC");
      await t.wait(2200);
    },
  },
  {
    id: "multi-process-parts/2",
    viewport: "pc",
    shot: "PC. In the part window, on the Process 1 row, tick QA after; hover it to show the tooltip.",
    start: FAB,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await openWindow(t, ELECTRONICS, "The part's window");
      await t.scrollTo(ROW("Process 1"));
      await t.click(`${ROW("Process 1")} label:has-text("QA after")`, "Tick QA after on Process 1");
      await t.wait(900);
      await t.hover(`${ROW("Process 1")} label:has-text("QA after")`, "QA after the laser, before Process 2 starts");
      await t.wait(2400);
    },
  },
  {
    id: "multi-process-parts/3",
    viewport: "phone",
    shot: "Phone. A Laser → CNC part at 3/4 in a laser batch: tap +, it reads Released P2 and CNC is highlighted in the chain; tap + again, it reads In Process 2.",
    start: FAB,
    captionAt: "top",
    prepare: async ({ page }) => {
      await scrollAt(page, batch("Gearbox Plate"), 300);
      await page.locator(`${batch("Gearbox Plate")} [aria-label^="Open the"]`).click();
      await page.locator(`${PANEL} ${GEARBOX}`).waitFor();
      await scrollAt(page, `${PANEL} ${GEARBOX}`, 200);
    },
    run: async (t) => {
      const part = `${PANEL} ${GEARBOX}`;
      await t.caption("Laser → CNC, 3 of 4 cut");
      await t.wait(1600);
      await t.click(`${part} [aria-label="One more made"]`, "Tap + for the last one at the laser");
      await t.waitFor(`${part} :text("Released P2")`);
      await t.zoom(part, { scale: 1.3 });
      await t.caption("Released P2: CNC is next");
      await t.wait(2200);
      await t.unzoom();
      await t.click(`${part} [aria-label="One more made"]`, "+ now counts at the CNC");
      await t.waitFor(`${part} :text("In Process 2")`);
      await t.zoom(part, { scale: 1.3 });
      await t.caption("In Process 2");
      await t.wait(2200);
    },
  },
  {
    id: "multi-process-parts/4",
    viewport: "pc",
    shot: "PC. A part with QA after at 4/4 shows QA before P2 under In process; switch to the dashboard, approve it in Ready for QA; back on Shop Fab it's a loose Released card at CNC.",
    start: FAB,
    warm: [DASH],
    prepare: async ({ page }) => {
      await robotsPanel(page, false);
      await scrollAt(page, batch("Gearbox Cover"), 280);
      await page.locator(`${batch("Gearbox Cover")} [aria-label^="Open the"]`).click();
      await page.locator(`${PANEL} ${COVER}`).waitFor();
    },
    run: async (t) => {
      const part = `${PANEL} ${COVER}`;
      await t.scrollTo(part);
      await t.zoom(part, { scale: 1.4 });
      await t.caption("4/4 at the laser: QA before P2");
      await t.wait(2200);
      await t.unzoom();
      await t.click(`aside a[href="${DASH}"]`, "The CAD Team checks it from the dashboard");
      await t.waitFor('main button:has-text("Ready for QA")');
      await t.click('main button:has-text("Ready for QA")', "Ready for QA");
      await t.click('dialog[open] button:has-text("Drivetrain")', "Drivetrain");
      const qa = `dialog[open] ${COVER}`;
      await t.waitFor(qa);
      await t.scrollTo(qa);
      await t.click(`${qa} [aria-label^="Checked: move"]`, "Check it: approved");
      await t.waitFor(`${qa} [aria-label^="Undo: put"]`);
      await t.wait(1400);
      await t.press("Escape");
      await t.press("Escape");
      await t.click(`aside a[href="${FAB}"]`, "Back on Shop Fab");
      await t.waitFor(`${section("Released")} ${COVER}`);
      await t.scrollTo(`${section("Released")} ${COVER}`);
      await t.zoom(`${section("Released")} ${COVER}`, { scale: 1.4 });
      await t.caption("A loose Released card, at the CNC");
      await t.wait(2400);
    },
  },
  {
    id: "multi-process-parts/5",
    viewport: "pc",
    shot: "PC. Part window: set Process 1 to COTS, + Add process → LATHE; the card's chain reads COTS → LATHE.",
    start: DRIVETRAIN,
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await openWindow(t, AXLE, "A shaft's part window");
      await t.click(`${ROW("Process 1")} button[aria-haspopup="dialog"]`, "Process 1");
      await t.click(OPTION("COTS"), "COTS: it's bought first");
      await t.wait(1000);
      await t.click(`${WINDOW} button:has-text("+ Add process")`, "+ Add process");
      await t.click(OPTION("LATHE"), "LATHE: turned after it arrives");
      await t.waitFor(ROW("Process 2"));
      await t.wait(1200);
      await t.unzoom();
      await t.press("Escape");
      await t.waitFor(`${AXLE} :text("LATHE")`);
      await t.zoom(AXLE, { scale: 1.5 });
      await t.caption("COTS → LATHE");
      await t.wait(2400);
    },
  },
]);
