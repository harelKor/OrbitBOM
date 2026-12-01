import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const system = (key: "drivetrain" | "shooter" | "climber") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, key: string) => `#part-${demoId(`part:${sys}:${key}`)}`;
const pill = (c: string, status: string) => `${c} button[aria-haspopup="dialog"]:has-text("${status}")`;
const OPTION = (text: string) => `div[role="dialog"] button:has-text("${text}")`;

export default clips([
  {
    id: "part-status/1",
    viewport: "pc",
    as: "cad",
    // system-bom/5 (Kanban) releases the Hook Pad when recorded in the same run.
    reseed: true,
    shot: "PC as CAD. System page: click Release, tap three Not Started cards, press Release in the bottom bar; in the checklist tick the three boxes, press Confirm Release; the cards turn Released.",
    start: system("climber"),
    run: async (t) => {
      await t.click('main button:text-is("Release")', "Press Release");
      for (const [name, caption] of [
        ["Hook", "Tap the parts that are ready"],
        ["Hook Pad", undefined],
        ["MaxPlanetary 25:1", undefined],
      ] as const)
        await t.click(`[aria-label="Select ${name}"]`, caption);
      const bar = 'div:has(> span:text-matches("^\\\\d+ selected$"))';
      await t.click(`${bar} > button.btn-primary`, "Release, in the bar at the bottom");
      await t.waitFor('dialog[open] button:has-text("Confirm Release")');
      const boxes = t.page.locator('dialog[open] button[role="checkbox"]');
      const n = await boxes.count();
      for (let i = 0; i < n; i++) await t.click(boxes.nth(i), i === 0 ? "Tick every question" : undefined);
      await t.click('dialog[open] button:has-text("Confirm Release")', "Confirm Release");
      await t.waitFor(pill(card("climber", "MaxPlanetary 25:1"), "Released"));
      await t.caption("Released: the shop can make them");
      await t.zoom(card("climber", "1690-26-421-01"), { scale: 1.2 });
      await t.wait(2500);
    },
  },
  {
    id: "part-status/2",
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. System page: tap a Released card's status pill, pick Cutting (In Process 1 at the laser); the pill and the card's tint change.",
    start: system("climber"),
    captionAt: "top",
    run: async (t) => {
      const gusset = card("climber", "1690-26-401-02");
      await t.scrollTo(gusset);
      await t.click(pill(gusset, "Released"), "Tap the status pill");
      // A laser part's In Process 1 is called Cutting.
      await t.click(OPTION("Cutting"), "Pick Cutting: In Process 1 at the laser");
      await t.wait(1200);
      await t.scrollTo(gusset);
      await t.caption("New status, new colour");
      await t.wait(2500);
    },
  },
  {
    id: "part-status/3",
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. A Released card with quantity 4: tap + twice (2/4, status In Process 1), tap − once (1/4).",
    start: system("climber"),
    captionAt: "top",
    run: async (t) => {
      const plate = card("climber", "1690-26-411-02");
      await t.scrollTo(plate);
      await t.caption("Released: 0 of 4 done");
      await t.wait(1400);
      await t.click(`${plate} [aria-label="One more done"]`, "Tap + for each piece done");
      await t.wait(700);
      await t.click(`${plate} [aria-label="One more done"]`);
      await t.waitFor(`${plate} :text("2/4")`);
      await t.caption("2/4: it's being made now");
      await t.wait(2000);
      await t.click(`${plate} [aria-label="One less done"]`, "− takes one back");
      await t.waitFor(`${plate} :text("1/4")`);
      await t.wait(2000);
    },
  },
  {
    id: "part-status/4",
    viewport: "phone",
    as: "build",
    shot: "Phone as Build. A card at 3/4: tap + (4/4), the Move to QA? question shows, tap No; the card shows Move to QA; tap it; the part turns Ready for QA.",
    start: system("climber"),
    captionAt: "top",
    run: async (t) => {
      const plate = card("climber", "1690-26-421-03");
      await t.scrollTo(plate);
      await t.caption("3 of 4 cut");
      await t.wait(1200);
      await t.click(`${plate} [aria-label="One more done"]`, "Tap + for the last one");
      await t.waitFor(`${plate} [role="dialog"][aria-label="Move to QA?"]`);
      await t.caption("Move to QA?");
      await t.wait(1500);
      await t.click(`${plate} [role="dialog"] button:text-is("No")`, "No: it stays at its machine");
      await t.waitFor(`${plate} button:text-is("Move to QA")`);
      await t.wait(1600);
      await t.click(`${plate} button:text-is("Move to QA")`, "Later: tap Move to QA");
      await t.waitFor(`${plate} :text("Ready for QA")`);
      await t.scrollTo(plate);
      await t.caption("Ready for QA");
      await t.wait(2200);
    },
  },
  {
    id: "part-status/5",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. System page with a Ready for QA section: click the check on one card (it's struck through, In Stock), click it again to undo, click it once more.",
    start: system("shooter"),
    run: async (t) => {
      const hub = card("shooter", "1690-26-321-02");
      const check = `${hub} [aria-label^="Checked: move"]`;
      const undo = `${hub} [aria-label^="Undo: put"]`;
      await t.click('main details:has(summary:has-text("Ready for QA")) > summary', "Ready for QA: tap to open the section");
      await t.waitFor(check);
      await t.zoom(hub, { scale: 1.4 });
      await t.caption("Ready for QA: check it against its drawing");
      await t.wait(1400);
      await t.click(check, "Tap the check: it goes to In Stock");
      await t.waitFor(undo);
      await t.wait(1800);
      await t.click(undo, "Tap again to undo");
      await t.waitFor(check);
      await t.wait(1400);
      await t.click(check, "Checked");
      await t.waitFor(undo);
      await t.wait(2000);
    },
  },
  {
    id: "part-status/6",
    viewport: "pc",
    as: "cad",
    shot: 'PC as CAD. Tap an In Stock part\'s status pill, pick Reproduction, type "Bearing bore came out oversize", press Confirm; the pill turns red and the note shows the reason.',
    start: system("drivetrain"),
    captionAt: "top",
    prepare: async ({ page }) => {
      await page.locator(card("drivetrain", "1690-26-111-01")).evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 260));
    },
    run: async (t) => {
      const plate = card("drivetrain", "1690-26-111-01");
      await t.click(pill(plate, "In Stock"), "Tap the status pill");
      await t.click(OPTION("Reproduction"), "Reproduction: make it again");
      await t.waitFor("dialog[open] textarea");
      await t.zoom("dialog[open] textarea", { scale: 1.5 });
      await t.type("dialog[open] textarea", "Bearing bore came out oversize", "Say why");
      await t.click('dialog[open] button:text-is("Confirm")', "Confirm");
      await t.unzoom();
      await t.waitFor(pill(plate, "Reproduction"));
      await t.caption("Red, and the reason is in its note");
      await t.zoom(plate, { scale: 1.5 });
      await t.wait(2800);
    },
  },
]);
