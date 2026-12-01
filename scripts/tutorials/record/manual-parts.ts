import { clips, DEMO_IDS } from "../api";

const R = DEMO_IDS.robot;
const elevator = `/robots/${R}/systems/${DEMO_IDS.system("elevator")}`;
const byName = (name: string) => `main div[id^="part-"]:has(div.truncate:has-text("${name}"))`;
const WINDOW = "dialog[open]";

// In order: 1 adds "Zip ties", 2 merges the two 608 bearing rows, 3 unmerges them, 4 deletes the
// zip ties again.
export default clips([
  {
    id: "manual-parts/1",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "pc",
    as: "cad",
    shot: 'PC as CAD. System page: click + Manual part, type "Zip ties" in Part Name, quantity 20, Process 1 → COTS (bought), Save; the new card shows \'Manual part\'.',
    start: elevator,
    run: async (t) => {
      await t.click('main button:has-text("+ Manual part")', "Press + Manual part");
      await t.waitFor(`${WINDOW} :text("Add Manual Part")`);
      await t.zoom(`${WINDOW} form`, { scale: 1.6 });
      await t.type(`${WINDOW} input[name="name"]`, "Zip ties", "Its name");
      await t.type(`${WINDOW} input[name="quantity"]`, "20", "How many", { replace: true });
      await t.select(`${WINDOW} select[name="process1"]`, "cots", "Process 1: COTS (bought)");
      await t.wait(600);
      await t.click(`${WINDOW} button:text-is("Save")`, "Save");
      await t.unzoom();
      await t.waitFor(byName("Zip ties"));
      await t.scrollTo(byName("Zip ties"));
      await t.caption("Added: marked Manual part");
      await t.zoom(byName("Zip ties"), { scale: 1.5 });
      await t.wait(2500);
    },
  },
  {
    id: "manual-parts/2",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. System page: click Merge parts, tap two '608 bearing' cards (bar shows total quantity 8), press Merge; one card with '⧉ Merged · 2' remains.",
    start: elevator,
    run: async (t) => {
      await t.click('main button:text-is("Merge parts")', "Press Merge parts");
      await t.click('[aria-label="Select 608 bearing"] >> nth=0', "Tap the rows that are the same part");
      // The first one is "Deselect 608 bearing" now.
      await t.click('[aria-label="Select 608 bearing"]');
      const bar = 'div:has(> span:has-text("total quantity"))';
      await t.waitFor(`${bar} :text("total quantity 8")`);
      await t.zoom(`${bar} span:has-text("total quantity")`, { scale: 1.6 });
      await t.caption("2 selected, 8 pieces in all");
      await t.wait(2000);
      await t.unzoom();
      await t.click(`${bar} button:text-is("Merge")`, "Merge");
      await t.waitFor('main :text("⧉ Merged · 2")');
      await t.scrollTo('main :text("⧉ Merged · 2")');
      await t.caption("One card: ⧉ Merged · 2");
      await t.zoom(byName("608 bearing"), { scale: 1.5 });
      await t.wait(2500);
    },
  },
  {
    id: "manual-parts/3",
    viewport: "pc",
    shot: "PC. Click the ⧉ Merged · 2 tag on a card; the popover explains it; click Unmerge; two cards are back.",
    start: elevator,
    run: async (t) => {
      const tag = 'main button[aria-haspopup="dialog"]:has-text("⧉ Merged · 2")';
      await t.scrollTo(tag);
      await t.click(tag, "Tap the ⧉ Merged · 2 tag");
      await t.waitFor('div[role="dialog"] button:text-is("Unmerge")');
      await t.zoom('div[role="dialog"]:has(button:text-is("Unmerge"))', { scale: 1.5 });
      await t.wait(2500);
      await t.unzoom();
      await t.click('div[role="dialog"] button:text-is("Unmerge")', "Unmerge");
      await t.waitFor(`${byName("608 bearing")} >> nth=1`);
      await t.caption("Two cards again");
      await t.wait(2500);
    },
  },
  {
    id: "manual-parts/4",
    viewport: "pc",
    shot: "PC as admin. Manual part card: open its ⋮ menu, click Delete part, confirm; the card goes.",
    start: elevator,
    run: async (t) => {
      const zip = byName("Zip ties");
      await t.scrollTo(zip);
      await t.zoom(zip, { scale: 1.4 });
      await t.click(`${zip} div.truncate + button[aria-haspopup="dialog"]`, "Its ⋮ menu");
      await t.click('div[role="dialog"] button:text-is("Delete part")', "Delete part");
      await t.unzoom();
      await t.waitFor(`${WINDOW} button:text-is("Delete")`);
      await t.wait(1200);
      await t.click(`${WINDOW} button:text-is("Delete")`, "Confirm: Recently deleted keeps it 30 days");
      await t.page.locator(zip).waitFor({ state: "detached" });
      await t.caption("The card is gone");
      await t.wait(2200);
    },
  },
]);
