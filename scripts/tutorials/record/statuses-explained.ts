import { clips, DEMO_IDS } from "../api";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const system = (key: "drivetrain" | "intake" | "shooter") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, pn: string) => `#part-${demoId(`part:${sys}:${pn}`)}`;
const column = (name: string) => `main div.w-64 span.uppercase:text-is("${name}")`;

export default clips([
  {
    id: "statuses-explained/1",
    viewport: "pc",
    shot: "PC. A system page in Kanban view: pan slowly from the Not Started column to In Stock, pausing on each column header with a caption naming it.",
    start: `${system("drivetrain")}?view=kanban`,
    run: async (t) => {
      const steps: [string, string][] = [
        ["Not Started", "Not Started: still being designed"],
        ["Released", "Released: the design is final"],
        ["Gcoded", "Gcoded: its machine file is ready"],
        ["In Process 1", "In Process 1: being made"],
        ["Post Processing", "Post Processing: finishing touches"],
        ["Ready for QA", "Ready for QA: waits for a CAD check"],
        ["In Stock", "In Stock: ready for the robot"],
      ];
      // The board fills the screen's lower half (the page doesn't scroll): zoom on it.
      await t.zoom({ x: 616, y: 600 }, { scale: 1.35 });
      for (const [name, caption] of steps) {
        // Pan the board sideways (smoothly) until the column is in view.
        await t.page
          .locator(column(name))
          .first()
          .evaluate((el) => {
            const board = el.closest(".overflow-x-auto") as HTMLElement;
            const col = (el.closest(".w-64") as HTMLElement).getBoundingClientRect();
            const view = board.getBoundingClientRect();
            const right = Math.min(view.right, 1060);
            if (col.right > right - 10) board.scrollBy({ left: col.right - right + 40, behavior: "smooth" });
          });
        await t.wait(900);
        await t.hover(column(name), caption);
        await t.wait(1300);
      }
    },
  },
  {
    id: "statuses-explained/2",
    viewport: "pc",
    shot: "PC. Open a part window of a part with Laser then Bending: point at its processes, then at its status reading Released P2.",
    start: system("shooter"),
    run: async (t) => {
      const bracket = card("shooter", "1690-26-331-03");
      await t.scrollTo(bracket);
      await t.click(`${bracket} >> text=No thumbnail yet`, "Open the part's window");
      await t.waitFor('dialog[open] :text("Process 2")');
      // The right half: the 3D view on the left has no model locally.
      await t.zoom({ x: 905, y: 390 }, { scale: 1.6 });
      await t.hover('dialog[open] button:has-text("Laser")', "Process 1: Laser, both cut");
      await t.wait(1500);
      await t.hover('dialog[open] button:has-text("Bending")', "Process 2: Bending");
      await t.wait(1500);
      await t.hover('dialog[open] button:has-text("Released P2")', "Released P2: ready for its 2nd machine");
      await t.wait(2200);
    },
  },
  {
    id: "statuses-explained/3",
    viewport: "pc",
    as: "cad",
    shot: "PC. As a CAD member, open a part's status menu, pick Reproduction; the window asks why; type “Hole too small”, press Confirm; the card turns red.",
    start: system("intake"),
    captionAt: "top",
    prepare: async ({ page }) => page.evaluate(() => window.scrollTo(0, 260)),
    run: async (t) => {
      const shaft = card("intake", "1690-26-221-01");
      await t.click(`${shaft} button[aria-haspopup="dialog"]:has-text("Released")`, "Open the part's status menu");
      await t.click('div[role="dialog"] button:has-text("Reproduction")', "Pick Reproduction");
      await t.waitFor("dialog[open] textarea");
      await t.type("dialog[open] textarea", "Hole too small", "Say why it has to be made again");
      await t.click('dialog[open] button:text-is("Confirm")', "Confirm");
      await t.waitFor(`${shaft} :text("Reproduction")`);
      await t.caption("Red: Reproduction");
      await t.zoom(shaft, { scale: 1.6 });
      await t.wait(2500);
    },
  },
  {
    id: "statuses-explained/4",
    viewport: "phone",
    shot: "Phone. On Shop Fab, a Released card with quantity 4: tap + once (status becomes Cutting / In Process 1), then + three more times; the card asks Move to QA?, tap Yes (it moves on to Ready for QA).",
    start: `/robots/${R}/fab`,
    run: async (t) => {
      const gusset = card("intake", "1690-26-201-03");
      const plus = `${gusset} [aria-label="One more made"]`;
      await t.scrollTo(gusset);
      await t.caption("Released, 4 to cut");
      await t.wait(1200);
      await t.click(plus, "Tap + for one made");
      await t.waitFor(`${gusset} :text("Cutting")`);
      await t.scrollTo(gusset);
      await t.caption("Cutting: the laser's In Process 1");
      await t.wait(1600);
      await t.click(plus, "Three more");
      await t.click(plus);
      await t.click(plus);
      await t.waitFor(`${gusset} [role="dialog"][aria-label="Move to QA?"]`);
      await t.caption("All made: Move to QA?");
      await t.wait(1400);
      await t.click(`${gusset} [role="dialog"] button:text-is("Yes")`, "Yes");
      await t.waitFor(`${gusset} :text("Ready for QA")`);
      await t.scrollTo(gusset);
      await t.caption("On to Ready for QA");
      await t.wait(2000);
    },
  },
  {
    id: "statuses-explained/5",
    viewport: "pc",
    shot: "PC. Open Factory Fab, show a part card In Factory; then open 3D Printing and show a card Printing.",
    start: `/robots/${R}/factory`,
    warm: [`/robots/${R}/printing`],
    run: async (t) => {
      await t.click('main a:has-text("Zivudim")', "Factory Fab: open a factory");
      await t.waitFor('main :text-is("In Factory")');
      await t.caption("In Factory: at the partner factory");
      await t.zoom('main :text-is("In Factory") >> nth=0', { scale: 1.6 });
      await t.wait(2200);
      await t.unzoom();
      await t.click(`aside a[href="/robots/${R}/printing"]`, "3D Printing");
      await t.click('main a:has-text("Bambu")', "Open a printer");
      await t.waitFor('main :text-is("Printing")');
      await t.caption("Printing: on the printer now");
      await t.zoom('main :text-is("Printing") >> nth=0', { scale: 1.6 });
      await t.wait(2200);
    },
  },
  {
    id: "statuses-explained/6",
    viewport: "phone",
    shot: "Phone. On Orders → Order List, open a card's big status button to show To order, Seen, In Route, In Stock; close it without changing anything.",
    start: "/cots/order-list",
    run: async (t) => {
      const button = 'main button[aria-haspopup="dialog"]:has-text("To order")';
      await t.scrollTo(button);
      await t.click(button, "Tap the big status button");
      await t.waitFor('div[role="dialog"] button:has-text("Seen")');
      await t.caption("To order, Seen, In Route, In Stock");
      await t.zoom('div[role="dialog"]:has(button:has-text("Seen"))', { scale: 1.3 });
      await t.wait(2600);
      await t.unzoom();
      await t.click(button, "Tap it again: closed, nothing changed");
      await t.wait(1200);
    },
  },
]);
