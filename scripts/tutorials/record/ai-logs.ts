import { clips } from "../api";
import { robotsPanel } from "../inventory";

// The runs seed.ts makes (seedReviews, seedAiLogs), newest first: the dev account's Claude on the
// Intake plates, Dana's Claude, Yael's Suggest setup (RULE), Itai's Claude setting up the hood
// plates (with an inventory change), and an older run of his that was reverted.
const ROW = (text: string) => `main ul > li:has(summary:has-text("${text}"))`;
const NEWEST = "main ul.space-y-2 > li:nth-child(1)";

export default clips([
  {
    id: "ai-logs/1",
    viewport: "pc",
    shot: "PC. Open ☰ → AI logs; the list of runs shows, newest first.",
    start: "/",
    warm: ["/ai-logs"],
    run: async (t) => {
      await t.click('aside a[href="/ai-logs"]', "In the left panel: AI logs");
      await t.waitFor("main ul > li");
      await t.caption("One row per run, newest on top");
      await t.zoom("main ul", { scale: 1.3 });
      await t.wait(3200);
    },
  },
  {
    id: "ai-logs/2",
    viewport: "pc",
    shot: "PC. AI logs: zoom along one row from its blue AI-name tag to the member name and time; then point at a RULE row and a Reverted row.",
    start: "/ai-logs",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      const row = ROW("Set up 2 parts");
      await t.zoom(`${row} summary > span >> nth=0`, { scale: 1.6 });
      await t.caption("The AI's own name");
      await t.wait(1600);
      await t.zoom(`${row} summary > span >> nth=2`, { scale: 1.6, ms: 1200 });
      await t.caption("What it used, and what it did");
      await t.wait(1800);
      await t.zoom(`${row} summary > span:has-text("inventory change")`, { scale: 1.6, ms: 1000 });
      await t.caption("Its inventory changes");
      await t.wait(1400);
      await t.zoom(`${row} summary > span:has-text("Itai Mizrahi")`, { scale: 1.6, ms: 1000 });
      await t.caption("Who asked, and when");
      await t.wait(1800);
      await t.unzoom();
      const rule = `${ROW("Suggest setup")} summary > span:text-is("RULE")`;
      await t.hover(rule, "RULE: a Suggest setup run");
      await t.zoom(rule, { scale: 1.6 });
      await t.wait(1800);
      await t.unzoom();
      const reverted = 'main ul > li summary > span:text-is("Reverted")';
      await t.hover(reverted, "Reverted: already taken back");
      await t.zoom(reverted, { scale: 1.6 });
      await t.wait(2200);
    },
  },
  {
    id: "ai-logs/3",
    viewport: "pc",
    shot: "PC. Click a row to open it: show a part with Material: (crossed out) none → 6061 Aluminum, then an inventory item's line; click the row again to fold it.",
    start: "/ai-logs",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      const row = ROW("Set up 2 parts");
      await t.click(`${row} summary span:text-is("Set up parts")`, "Click a row to open it");
      await t.waitFor(`${row} details[open] > div`);
      const part = `${row} details > div > div:has(span:has-text("Hood Side Plate"))`;
      await t.zoom(part, { scale: 1.6 });
      await t.caption("A part: each field, old → new");
      await t.wait(2800);
      const item = `${row} details > div > div:has(span:has-text("Inventory ›"))`;
      await t.zoom(item, { scale: 1.6, ms: 900 });
      await t.caption("An inventory item, under Inventory › its category");
      await t.wait(2800);
      await t.unzoom();
      await t.click(`${row} summary span:text-is("Set up parts")`, "Click it again to fold it");
      await t.wait(1400);
    },
  },
  {
    id: "ai-logs/4",
    viewport: "pc",
    as: "build",
    shot: "PC. As a Build Team member, click Revert change on a row; the Revert …? window shows its text; click Revert; the row's button turns into Reverted.",
    start: "/ai-logs",
    prepare: async ({ page }) => robotsPanel(page, false),
    run: async (t) => {
      await t.click(`${NEWEST} button:text-is("Revert change")`, "Revert change");
      const ask = 'dialog[open]:has(h2:has-text("Revert Update parts"))';
      await t.waitFor(ask);
      await t.caption("It asks first");
      await t.zoom(ask, { scale: 1.4 });
      await t.wait(2600);
      await t.click(`${ask} button.btn-danger`, "Revert");
      await t.unzoom();
      await t.waitFor(`${NEWEST} summary > span:text-is("Reverted")`);
      await t.caption("Everything it changed is back: Reverted");
      await t.zoom(`${NEWEST} summary > span:text-is("Reverted")`, { scale: 1.6 });
      await t.wait(2600);
    },
  },
]);
