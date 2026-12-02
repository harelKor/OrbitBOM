import { clips, DEMO_IDS } from "../api";
import { demoModel, endDemoModel } from "../demoModel";
import { demoId } from "../local";

const R = DEMO_IDS.robot;
const system = (key: "intake" | "elevator" | "climber") => `/robots/${R}/systems/${DEMO_IDS.system(key)}`;
const card = (sys: string, key: string) => `#part-${demoId(`part:${sys}:${key}`)}`;
const WINDOW = "dialog[open]";
const ROW = (label: string) => `${WINDOW} dt:text-is("${label}") + dd`;
const OPTION = (text: string) => `div[role="dialog"] li button:has-text("${text}")`;
// The part window's right half: its properties (the left half is the 3D part, which needs a built
// model and R2 locally: it shows "File storage isn't set up yet").
const PROPERTIES = { x: 960, y: 400 };
const TITLE_BAR = { x: 600, y: 170 };
type Tape = Parameters<Parameters<typeof clips>[0][number]["run"]>[0];

// Opens a card's part window, zooming at once to `at` (so the 3D side's error barely shows).
async function openWindow(t: Tape, selector: string, caption?: string, at: { x: number; y: number } | null = PROPERTIES) {
  await t.scrollTo(selector);
  await t.click(`${selector} >> text=/No thumbnail yet|Manual part/`, caption);
  if (at) await t.zoom(at, { scale: at === TITLE_BAR ? 1.5 : 1.6, ms: 400 });
  await t.waitFor(`${WINDOW} :text("Last edited")`);
}

export default clips([
  {
    id: "part-window/1",
    viewport: "pc",
    shot: "PC. Open a part window: drag the 3D part, click Locate in robot (the robot shows with the part lit), Part only, then open the download menu to show STEP / DXF; close it.",
    start: system("elevator"),
    // The 3D part and the robot around it are the sandbox robot standing in (demoModel.ts: no
    // Onshape or R2 locally); the Carriage Plate is one of the parts it renames.
    prepare: async ({ page }) => {
      await demoModel(page);
      // Locate in robot's part list comes from the real route (demoModel.ts): compiled here, so
      // the robot doesn't wait for dev to build it (page.request skips the page's stand-ins).
      await page.request.get(`${new URL(page.url()).origin}/api/robots/${R}/model?parts=1&model=bom`);
    },
    run: async (t) => {
      try {
        await openWindow(t, card("elevator", "1690-26-501-01"), "Open a part's window", null);
        const stage = `${WINDOW} div.stage-frame`;
        await t.waitFor(`${stage} canvas`);
        // The 3D side and the download menu under it.
        await t.zoom({ x: 462, y: 470 }, { scale: 1.3 });
        await t.wait(800);
        const box = (await t.page.locator(stage).boundingBox())!;
        const mid = { x: box.x + box.width / 2 - 40, y: box.y + box.height / 2 };
        await t.drag(mid, { dx: 110, dy: 25 }, { button: "right", ms: 1500, caption: "Drag (right button): turn the part" });
        await t.wait(700);
        await t.click(`${WINDOW} button:has-text("Locate in robot")`, "Locate in robot: where it sits in the robot");
        // Dev serves the robot's file and part list slowly: that wait is cut.
        await t.offCamera(() => t.page.locator(`${stage} :text("Loading the robot")`).waitFor({ state: "hidden" }));
        await t.wait(2500);
        await t.click(`${WINDOW} button:has-text("Part only")`, "Part only: back to the part");
        await t.offCamera(() => t.page.locator(`${stage} :text("Loading the part")`).waitFor({ state: "hidden" }));
        await t.wait(1200);
        const download = `${WINDOW} button[aria-haspopup="dialog"]:has(span.sr-only:text-is("Download"))`;
        await t.click(download, "Download: STEP, a DXF for plates…");
        await t.waitFor('div[role="dialog"] :text("CAD from Onshape")');
        await t.wait(2200);
        await t.press("Escape", "Esc closes it");
        await t.wait(1000);
      } finally {
        await endDemoModel();
      }
    },
  },
  {
    id: "part-window/2",
    // Fresh demo data when recorded after other scripts in one run.
    reseed: true,
    viewport: "phone",
    shot: 'Phone. Part window: tap the yellow note, type "Deburr both faces", tap outside; the note stays.',
    // A bought part: its window has no 3D view to load.
    start: system("climber"),
    run: async (t) => {
      await openWindow(t, card("climber", "MaxPlanetary 25:1"), "Tap a part: its window", null);
      const note = `${WINDOW} textarea`;
      await t.scrollTo(note);
      await t.click(note, "Tap the yellow note");
      await t.type(note, "Deburr both faces", "Write what the shop should know");
      await t.click(`${WINDOW} dt:text-is("Quantity")`, "Tap outside: it's saved");
      await t.wait(1200);
      await t.caption("The note stays");
      await t.wait(2000);
    },
  },
  {
    id: "part-window/3",
    viewport: "pc",
    as: "build",
    shot: "PC as Build. Part window of a made part: open Material and pick 6 mm Aluminum, open Process 1 and pick Laser, click + Add process and pick Bending, tick QA after; point at Last edited.",
    start: system("elevator"),
    run: async (t) => {
      await openWindow(t, card("elevator", "1690-26-511-02"), "Open a part's window");
      await t.click(`${ROW("Material")} button[aria-haspopup="dialog"]`, "Tap Material");
      await t.type('div[role="dialog"] input[placeholder="Search material…"]', "6 mm");
      await t.click(OPTION("6 mm Aluminum 6061"), "Pick 6 mm Aluminum");
      await t.wait(900);
      await t.click(`${ROW("Process 1")} button[aria-haspopup="dialog"]`, "Process 1: the first machine");
      await t.click(OPTION("Laser"), "Laser");
      await t.wait(900);
      await t.click(`${WINDOW} button:has-text("+ Add process")`, "+ Add process: another step");
      await t.click(OPTION("Bending"), "Bending");
      await t.wait(900);
      await t.click(`${WINDOW} label:has-text("QA after")`, "QA after: checked before bending");
      await t.wait(1000);
      await t.hover(ROW("Last edited"), "Last edited: when and by whom");
      await t.wait(2200);
    },
  },
  {
    id: "part-window/4",
    viewport: "pc",
    shot: 'PC. Part window of a COTS bearing: in the inventory box type "608", pick the 608 bearing item; the linked item shows.',
    start: system("elevator"),
    run: async (t) => {
      await openWindow(t, card("elevator", "608-a"), "A bought bearing's window");
      const box = `${WINDOW} input[placeholder^="Link an inventory item"]`;
      await t.type(box, "608", "Search the inventory: 608");
      await t.click('button:has(:text-is("608 Bearing"))', "Pick the 608 Bearing");
      await t.waitFor(`${WINDOW} button:text-is("Unlink")`);
      await t.caption("Linked: the shelf's count covers it");
      await t.wait(2500);
    },
  },
  {
    id: "part-window/5",
    viewport: "pc",
    as: "cad",
    shot: "PC as CAD. Part window title bar: hover the arrow, click Versions (the Part versions window shows before / after), close; point at the Fab tag and Update fab version; hover Onshape and View drawing.",
    start: system("intake"),
    run: async (t) => {
      await openWindow(t, card("intake", "1690-26-221-01"), "Open a released part's window", null);
      // Its flat picture instead of the 3D part, which can't load locally (no R2).
      await t.click(`${WINDOW} button[aria-pressed]:has-text("Thumbnail")`, "Thumbnail: its flat picture");
      await t.zoom(TITLE_BAR, { scale: 1.5 });
      await t.hover(`${WINDOW} [aria-label="Go to this part in its system"]`, "The arrow: the part on its system page");
      await t.wait(1400);
      await t.click(`${WINDOW} button:has-text("Versions")`, "Versions: the versions that changed it");
      await t.waitFor(`${WINDOW} :text("Part versions")`);
      await t.wait(2500);
      await t.press("Escape", "Close it");
      await t.hover(`${WINDOW} :text("Fab: V2")`, "Fab: V2: the version Shop Fab makes");
      await t.wait(1800);
      await t.hover(`${WINDOW} button:has-text("Update fab version")`, "Update fab version: give it the newest");
      await t.wait(1600);
      await t.hover(`${WINDOW} a:has-text("Onshape")`, "Onshape: the part at the BOM's version");
      await t.wait(1400);
      await t.hover(`${WINDOW} button:has-text("View drawing")`, "View drawing");
      await t.wait(1600);
    },
  },
  {
    id: "part-window/6",
    viewport: "pc",
    shot: "PC as admin. Part window: hover the reset arrow on the Name row, click it so the Reset question shows, press Cancel. Open a manual part and point at Delete part.",
    start: system("climber"),
    run: async (t) => {
      await openWindow(t, card("climber", "1690-26-421-01"), "Open a part's window");
      const reset = `${WINDOW} [aria-label="Reset part configuration to defaults"]`;
      await t.hover(reset, "The round arrow on the Name row");
      await t.wait(1200);
      await t.click(reset, "It resets the part: it asks first");
      await t.waitFor(`${WINDOW} button:text-is("Cancel")`);
      await t.wait(1800);
      await t.click(`${WINDOW} button:text-is("Cancel")`, "Cancel");
      await t.press("Escape");
      await t.unzoom();
      await t.wait(600);
      await openWindow(t, card("climber", "Dyneema Rope 3mm"), "A manual part's window", null);
      await t.hover(`${WINDOW} button:text-is("Delete part")`, "Admins: Delete part, under the note");
      await t.zoom(`${WINDOW} button:text-is("Delete part")`, { scale: 1.5 });
      await t.wait(2200);
    },
  },
]);
